-- Fix tags settings schema drift.
-- Older environments created tags_crmecoup without the description column,
-- but the settings UI and hook now read/write description.

ALTER TABLE public.tags_crmecoup
ADD COLUMN IF NOT EXISTS description TEXT;
