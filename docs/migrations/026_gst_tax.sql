-- Add 18% GST tax support to payment_orders and demo_orders
-- Preserves existing tax-free rows and installment links (tax_bps = 0, tax_paise = 0)

ALTER TABLE payment_orders
  ADD COLUMN IF NOT EXISTS tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0);

ALTER TABLE demo_orders
  ADD COLUMN IF NOT EXISTS tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0);

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname, conrelid::regclass AS tbl
    FROM pg_constraint
    WHERE conrelid IN ('payment_orders'::regclass, 'demo_orders'::regclass)
      AND contype = 'c'
      AND replace(pg_get_constraintdef(oid), ' ', '') LIKE '%marked_price_paise-discount_paise%'
      AND pg_get_constraintdef(oid) NOT LIKE '%tax_paise%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'payment_orders'::regclass
      AND conname = 'payment_orders_total_check'
  ) THEN
    ALTER TABLE payment_orders
      ADD CONSTRAINT payment_orders_total_check
      CHECK (total_paise = marked_price_paise - discount_paise + tax_paise);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'demo_orders'::regclass
      AND conname = 'demo_orders_total_check'
  ) THEN
    ALTER TABLE demo_orders
      ADD CONSTRAINT demo_orders_total_check
      CHECK (total_paise = marked_price_paise - discount_paise + tax_paise);
  END IF;
END $$;
