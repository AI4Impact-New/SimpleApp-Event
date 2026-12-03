-- Migration: add address and postal_code columns to users (for PayIntelli checkout)
-- Run once on existing DB. Safe to re-run (idempotent).

BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS address TEXT;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20);

COMMIT;
