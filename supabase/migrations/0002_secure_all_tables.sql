-- ============================================================
-- Migracja 0002 — domknięcie dostępu do WSZYSTKICH tabel (RLS per użytkownik)
-- ============================================================
--
-- DLACZEGO:
--   * Tabela `transactions` nie była objęta ani schema.sql, ani migracją 0001,
--     a klucz anon jest publiczny (jest w repo i w bundlu strony) – bez RLS
--     każdy mógł odczytać historię transakcji.
--   * Ta migracja obejmuje: assets, portfolio_history, dividends,
--     realized_trades oraz transactions. Jest idempotentna (można uruchomić
--     ponownie) i zastępuje 0001, jeśli ta nie została jeszcze uruchomiona.
--
-- JAK URUCHOMIĆ (Supabase Dashboard → SQL Editor):
--   1. Authentication → Providers → Email → wyłącz "Allow new users to sign up"
--      oraz usuń obce konta z Authentication → Users (powinno zostać Twoje).
--   2. Wpisz poniżej swój e-mail (owner_email) – dane bez właściciela zostaną
--      do niego przypisane. Gdy w auth.users jest dokładnie 1 konto, można
--      zostawić pusty.
--   3. Uruchom cały plik. Na końcu wykonaj zapytanie weryfikujące (na dole).
--
-- SKRYPTY SERWEROWE (GitHub Actions, funkcje Edge) używają service_role, który
-- omija RLS – działają dalej. Nowe wiersze z owner_id = NULL byłyby
-- niewidoczne w aplikacji, więc skrypty muszą zapisywać owner_id
-- (update_portfolio.py i refresh-prices już to robią).
-- ============================================================

DO $$
DECLARE
  owner_email text := '';          -- <-- WPISZ SWÓJ E-MAIL (lub zostaw puste przy jednym koncie)
  v_owner     uuid;
  v_users     int;
  v_table     text;
  v_pol       record;
  v_orphans   bigint;
  v_tables    text[] := ARRAY['assets', 'portfolio_history', 'dividends', 'realized_trades', 'transactions'];
BEGIN
  SELECT count(*) INTO v_users FROM auth.users;

  IF owner_email <> '' THEN
    SELECT id INTO v_owner FROM auth.users WHERE lower(email) = lower(owner_email);
    IF v_owner IS NULL THEN
      RAISE EXCEPTION 'Nie znaleziono użytkownika o e-mailu %', owner_email;
    END IF;
  ELSIF v_users = 1 THEN
    SELECT id INTO v_owner FROM auth.users;
  END IF;

  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE NOTICE 'Pomijam % (tabela nie istnieje)', v_table;
      CONTINUE;
    END IF;

    -- 1. Kolumna właściciela + domyślna wartość = zalogowany użytkownik
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users (id) ON DELETE CASCADE', v_table);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN owner_id SET DEFAULT auth.uid()', v_table);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (owner_id)', 'idx_' || v_table || '_owner', v_table);

    -- 2. Przypisz istniejące wiersze bez właściciela (nic nie zostanie "ukryte")
    EXECUTE format('SELECT count(*) FROM public.%I WHERE owner_id IS NULL', v_table) INTO v_orphans;
    IF v_orphans > 0 THEN
      IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Tabela % ma % wierszy bez właściciela, a nie da się ustalić właściciela – ustaw owner_email.', v_table, v_orphans;
      END IF;
      EXECUTE format('UPDATE public.%I SET owner_id = $1 WHERE owner_id IS NULL', v_table) USING v_owner;
    END IF;

    -- 3. RLS włączone, wszystkie dotychczasowe polityki (m.in. USING (true)) usunięte
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', v_pol.policyname, v_table);
    END LOOP;

    -- 4. Jedyna polityka: zalogowany użytkownik widzi i zmienia tylko swoje wiersze
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid())',
      v_table || '_owner_all', v_table);

    -- 5. Rola anon nie ma żadnych uprawnień do tabeli (druga warstwa obrony)
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', v_table);
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- WERYFIKACJA (uruchom osobno po migracji):
--   SELECT tablename, rowsecurity FROM pg_tables
--    WHERE schemaname = 'public' ORDER BY 1;                 -- wszystkie: true
--   SELECT tablename, policyname, roles, cmd FROM pg_policies
--    WHERE schemaname = 'public' ORDER BY 1;                 -- tylko *_owner_all, roles = {authenticated}
-- Test z zewnątrz (bez logowania) powinien zwrócić 0 wierszy / 401:
--   curl -s -I "$SUPABASE_URL/rest/v1/transactions?select=id" \
--     -H "apikey: $ANON_KEY" -H "Prefer: count=exact"
-- ------------------------------------------------------------
