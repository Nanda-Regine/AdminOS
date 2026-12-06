-- Creative Assets move from Cloudinary to our own Cloudflare R2 bucket
-- (adminos-files). The table had 0 rows when this was written, so nothing is
-- migrated. Additive: the Cloudinary columns stay (nullable) for rollback.
ALTER TABLE public.creative_assets
  ADD COLUMN IF NOT EXISTS r2_key       text,
  ADD COLUMN IF NOT EXISTS content_type text;

ALTER TABLE public.creative_assets DROP CONSTRAINT IF EXISTS creative_assets_storage_shape;
ALTER TABLE public.creative_assets ADD CONSTRAINT creative_assets_storage_shape CHECK (
  (storage_mode = 'hosted' AND external_url IS NULL AND (cloudinary_url IS NOT NULL OR r2_key IS NOT NULL))
  OR
  (storage_mode = 'external' AND external_url IS NOT NULL AND cloudinary_url IS NULL AND r2_key IS NULL)
);
