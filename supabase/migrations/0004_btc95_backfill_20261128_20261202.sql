-- BTC95: backfill daily history from CoinGecko (28 Nov 2026 - 2 Dec 2026)

DO $$
DECLARE
  v_owner uuid;
  v_users integer;
BEGIN
  SELECT count(*) INTO v_users FROM auth.users;
  IF v_users <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one investment owner, found % accounts. Set the owner explicitly before rerunning.', v_users;
  END IF;
  SELECT id INTO v_owner FROM auth.users;

  INSERT INTO public.btc95_history
    (owner_id, history_date, balance_sat, price_eur, price_pln, value_eur, value_pln,
     invested_eur, invested_pln, pnl_eur, pnl_pln, source)
  VALUES
    (v_owner, '2026-11-28', 91000, 54704.744065474915, 244631.08973512266, 49.78, 222.61, 50, 223, -0.22, -0.39, 'backfill'),
    (v_owner, '2026-11-29', 91000, 54202.00728548194, 242423.7886389142, 49.32, 220.61, 50, 223, -0.68, -2.39, 'backfill'),
    (v_owner, '2026-11-30', 91000, 54846.534968960426, 244907.99525568887, 49.91, 222.87, 50, 223, -0.09, -0.13, 'backfill'),
    (v_owner, '2026-12-01', 91000, 54720.355482705745, 244329.84033720547, 49.80, 222.34, 50, 223, -0.20, -0.66, 'backfill'),
    (v_owner, '2026-12-02', 91000, 54922.42719620706, 243881.97023904446, 49.98, 221.93, 50, 223, -0.02, -1.07, 'backfill')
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
END $$;
