-- Match newly added deposits to existing confirmed on-chain inflows and retain txids for mempool links.

ALTER TABLE public.btc95_transactions
  ADD COLUMN IF NOT EXISTS txid text;

CREATE INDEX IF NOT EXISTS idx_btc95_transactions_owner_txid
  ON public.btc95_transactions(owner_id, txid)
  WHERE txid IS NOT NULL;

CREATE OR REPLACE FUNCTION public.btc95_match_deposit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  matched_tx public.btc95_transactions%ROWTYPE;
  total_eur numeric(18,8);
  total_pln numeric(18,8);
  deposit_count integer;
BEGIN
  IF NEW.owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT t.* INTO matched_tx
  FROM public.btc95_transactions AS t
  WHERE t.owner_id = NEW.owner_id
    AND t.tx_type = 'in'
    AND t.confirmed
    AND t.tx_date BETWEEN NEW.deposit_date - 3 AND NEW.deposit_date + 31
  ORDER BY (t.tx_date = NEW.deposit_date) DESC,
           abs(t.tx_date - NEW.deposit_date),
           t.tx_date
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  UPDATE public.btc95_deposits
  SET status = 'matched', matched_tx_date = matched_tx.tx_date
  WHERE id = NEW.id AND owner_id = NEW.owner_id;

  SELECT COALESCE(sum(d.amount_eur), 0), COALESCE(sum(d.amount_pln), 0), count(*)
  INTO total_eur, total_pln, deposit_count
  FROM public.btc95_deposits AS d
  WHERE d.owner_id = NEW.owner_id
    AND d.status = 'matched'
    AND d.matched_tx_date = matched_tx.tx_date;

  UPDATE public.btc95_transactions AS t
  SET cost_eur = total_eur,
      cost_pln = total_pln,
      cost_source = 'deposits',
      deposits_matched = deposit_count
  WHERE t.id = matched_tx.id;

  UPDATE public.btc95_history AS h
  SET invested_eur = (
        SELECT COALESCE(sum(d.amount_eur), 0)
        FROM public.btc95_deposits AS d
        WHERE d.owner_id = h.owner_id AND d.deposit_date <= h.history_date
      ),
      invested_pln = (
        SELECT COALESCE(sum(d.amount_pln), 0)
        FROM public.btc95_deposits AS d
        WHERE d.owner_id = h.owner_id AND d.deposit_date <= h.history_date
      ),
      pnl_eur = h.value_eur - (
        SELECT COALESCE(sum(d.amount_eur), 0)
        FROM public.btc95_deposits AS d
        WHERE d.owner_id = h.owner_id AND d.deposit_date <= h.history_date
      ),
      pnl_pln = h.value_pln - (
        SELECT COALESCE(sum(d.amount_pln), 0)
        FROM public.btc95_deposits AS d
        WHERE d.owner_id = h.owner_id AND d.deposit_date <= h.history_date
      )
  WHERE h.owner_id = NEW.owner_id
    AND h.history_date >= NEW.deposit_date;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS btc95_match_deposit_after_write ON public.btc95_deposits;
CREATE TRIGGER btc95_match_deposit_after_write
AFTER INSERT OR UPDATE OF deposit_date, amount_eur, amount_pln, note
ON public.btc95_deposits
FOR EACH ROW
EXECUTE FUNCTION public.btc95_match_deposit();

-- Reprocess current pending rows once so deposits already in Supabase are matched too.
UPDATE public.btc95_deposits
SET note = note
WHERE status IS DISTINCT FROM 'matched';
