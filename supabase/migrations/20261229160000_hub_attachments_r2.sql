-- Staff chat attachments on Cloudflare R2 (Dec 29 2026). New uploads go to the
-- adminos-files bucket under <tenant>/hub/...; existing files stay in Supabase
-- Storage and keep working ('supabase'). Needs Worker secret FILE_LINK_SECRET
-- (32+ random characters) for the 5-minute signed links.
ALTER TABLE hub_attachments ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT 'supabase'
  CHECK (storage IN ('supabase', 'r2'));
