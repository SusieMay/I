-- BTC Portfolio tables for the shared investment Supabase project

DO $$
DECLARE
  v_owner uuid;
  v_users integer;
  v_pol record;
BEGIN
  SELECT count(*) INTO v_users FROM auth.users;
  IF v_users = 1 THEN
    SELECT id INTO v_owner FROM auth.users;
  END IF;

  CREATE TABLE IF NOT EXISTS public.btc95_deposits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    deposit_date date NOT NULL,
    amount_eur numeric(18,8) NOT NULL,
    amount_pln numeric(18,8) NOT NULL,
    note text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'pending',
    matched_tx_date date,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, deposit_date, amount_eur, amount_pln, note)
  );

  CREATE TABLE IF NOT EXISTS public.btc95_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    tx_date date NOT NULL,
    tx_type text NOT NULL,
    amount_sat bigint NOT NULL,
    amount_btc numeric(18,8) NOT NULL,
    confirmed boolean NOT NULL DEFAULT true,
    price_eur numeric(18,8),
    price_pln numeric(18,8),
    value_eur numeric(18,8),
    value_pln numeric(18,8),
    cost_eur numeric(18,8),
    cost_pln numeric(18,8),
    cost_source text,
    deposits_matched integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, tx_date, tx_type, amount_sat)
  );

  CREATE TABLE IF NOT EXISTS public.btc95_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    history_date date NOT NULL,
    balance_sat bigint NOT NULL,
    price_eur numeric(18,8) NOT NULL,
    price_pln numeric(18,8) NOT NULL,
    value_eur numeric(18,8) NOT NULL,
    value_pln numeric(18,8) NOT NULL,
    invested_eur numeric(18,8) NOT NULL DEFAULT 0,
    invested_pln numeric(18,8) NOT NULL DEFAULT 0,
    pnl_eur numeric(18,8) NOT NULL DEFAULT 0,
    pnl_pln numeric(18,8) NOT NULL DEFAULT 0,
    source text NOT NULL DEFAULT 'daily',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, history_date)
  );

  ALTER TABLE public.btc95_deposits ALTER COLUMN owner_id SET DEFAULT auth.uid();
  ALTER TABLE public.btc95_transactions ALTER COLUMN owner_id SET DEFAULT auth.uid();
  ALTER TABLE public.btc95_history ALTER COLUMN owner_id SET DEFAULT auth.uid();

  CREATE INDEX IF NOT EXISTS idx_btc95_deposits_owner_date ON public.btc95_deposits(owner_id, deposit_date);
  CREATE INDEX IF NOT EXISTS idx_btc95_transactions_owner_date ON public.btc95_transactions(owner_id, tx_date);
  CREATE INDEX IF NOT EXISTS idx_btc95_history_owner_date ON public.btc95_history(owner_id, history_date);

  IF v_owner IS NOT NULL THEN
    UPDATE public.btc95_deposits SET owner_id = v_owner WHERE owner_id IS NULL;
    UPDATE public.btc95_transactions SET owner_id = v_owner WHERE owner_id IS NULL;
    UPDATE public.btc95_history SET owner_id = v_owner WHERE owner_id IS NULL;
  END IF;

  FOR v_pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('btc95_deposits', 'btc95_transactions', 'btc95_history')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', v_pol.policyname, v_pol.tablename);
  END LOOP;

  ALTER TABLE public.btc95_deposits ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.btc95_transactions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.btc95_history ENABLE ROW LEVEL SECURITY;

  CREATE POLICY btc95_deposits_owner_all ON public.btc95_deposits
    FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
  CREATE POLICY btc95_transactions_owner_all ON public.btc95_transactions
    FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
  CREATE POLICY btc95_history_owner_all ON public.btc95_history
    FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

  REVOKE ALL ON public.btc95_deposits FROM anon;
  REVOKE ALL ON public.btc95_transactions FROM anon;
  REVOKE ALL ON public.btc95_history FROM anon;

  IF v_owner IS NOT NULL THEN
    INSERT INTO public.btc95_deposits
      (owner_id, deposit_date, amount_eur, amount_pln, note, status, matched_tx_date)
    VALUES
      (v_owner, '2026-11-28', 50, 223, 'Pierwszy zakup DCA', 'matched', '2026-11-28')
    ON CONFLICT (owner_id, deposit_date, amount_eur, amount_pln, note) DO NOTHING;

    INSERT INTO public.btc95_transactions
      (owner_id, tx_date, tx_type, amount_sat, amount_btc, confirmed, price_eur, price_pln,
       value_eur, value_pln, cost_eur, cost_pln, cost_source, deposits_matched)
    VALUES
      (v_owner, '2026-11-28', 'in', 91000, 0.00091000, true,
       54704.744065474915, 244631.08973512266, 49.78, 222.61, 50, 223, 'deposits', 1)
    ON CONFLICT (owner_id, tx_date, tx_type, amount_sat) DO NOTHING;

    INSERT INTO public.btc95_history
      (owner_id, history_date, balance_sat, price_eur, price_pln, value_eur, value_pln,
       invested_eur, invested_pln, pnl_eur, pnl_pln, source)
    VALUES
      (v_owner, '2026-11-28', 91000, 54704.744065474915, 244631.08973512266, 49.78, 222.61, 50, 223, -0.22, -0.39, 'backfill'),
      (v_owner, '2026-11-29', 91000, 54202.00728548194, 242423.7886389142, 49.32, 220.61, 50, 223, -0.68, -2.39, 'backfill'),
      (v_owner, '2026-11-30', 91000, 54846.534968960426, 244907.99525568887, 49.91, 222.87, 50, 223, -0.09, -0.13, 'backfill'),
      (v_owner, '2026-12-01', 91000, 54720.355482705745, 244329.84033720547, 49.78, 222.34, 50, 223, -0.22, -0.66, 'backfill'),
      (v_owner, '2026-12-02', 91000, 54922.42719620706, 243881.97023904446, 49.96, 221.93, 50, 223, -0.04, -1.07, 'backfill')
    ON CONFLICT (owner_id, history_date) DO UPDATE SET
      balance_sat = EXCLUDED.balance_sat,
      price_eur = EXCLUDED.price_eur,
      price_pln = EXCLUDED.price_pln,
      value_eur = EXCLUDED.value_eur,
      value_pln = EXCLUDED.value_pln,
      invested_eur = EXCLUDED.invested_eur,
      invested_pln = EXCLUDED.invested_pln,
      pnl_eur = EXCLUDED.pnl_eur,
      pnl_pln = EXCLUDED.pnl_pln,
      source = EXCLUDED.source;
  END IF;
END $$;
