# Migracje Supabase

Pliki w tym katalogu uruchamiasz **ręcznie** w Supabase Dashboard → SQL Editor.
Nie są wpięte w automatyczny deploy (CI nie ma dostępu do bazy).

## Model bezpieczeństwa

Klucz `anon` jest **publiczny z założenia** (jest w bundlu strony i w repo). Dane chroni wyłącznie
**RLS** – polityki `owner_id = auth.uid()`. Frontend loguje się przez Supabase Auth
(e-mail + hasło); dawna bramka hasłem (`VITE_AUTH_PASSWORD`) została usunięta, bo hasło
trafiało do bundla JS i niczego nie chroniło. Sekret `VITE_AUTH_PASSWORD` w GitHub Actions
możesz skasować.

## 0002_secure_all_tables.sql — **uruchom to** (zastępuje 0001)

Obejmuje wszystkie tabele: `assets`, `portfolio_history`, `dividends`, `realized_trades`
oraz `transactions`. Ta ostatnia **nie była objęta ani `schema.sql`, ani 0001** – przy
publicznym kluczu anon dało się odczytać całą historię transakcji bez logowania.

Kroki:

1. Authentication → Providers → Email → wyłącz **Allow new users to sign up**
   i usuń obce konta z Authentication → Users.
2. Wpisz swój e-mail w `owner_email` na początku pliku (przy jednym koncie można zostawić puste).
3. Uruchom cały plik (jest idempotentny) i wykonaj zapytania weryfikujące z jego końca.
4. Sprawdź jako niezalogowany (np. `curl` z kluczem anon na `/rest/v1/transactions`) – ma zwrócić `[]`
   albo błąd uprawnień, nie dane.

Skrypty serwerowe (`scripts/`, Edge Functions) używają `service_role`, który omija RLS,
i zapisują `owner_id`, więc działają dalej.

## 0001_auth_and_rls.sql — historyczna

Wcześniejsza wersja obejmująca cztery tabele (bez `transactions`). Zostawiona dla historii;
nie uruchamiaj jej razem z 0002.

## Edge Functions

`refresh-prices`, `fetch-price-history`, `fetch-fundamentals` wymagają teraz **ważnego JWT
zalogowanego użytkownika** (albo sekretu `CRON_SECRET` dla wywołań z crona) i sprawdzają
nagłówek `Origin` (`_shared/guard.ts`). Opcjonalne sekrety funkcji:

- `ALLOWED_ORIGINS` – lista dozwolonych origin po przecinku (domyślnie `https://susiemay.github.io` i localhost),
- `CRON_SECRET` – sekret dla wywołań maszynowych (nagłówek `x-cron-secret`).

Po zmianach wdróż je ponownie (workflow `deploy.yml` robi to przy pushu do `main`,
jeśli ustawiony jest sekret `SUPABASE_ACCESS_TOKEN`).
