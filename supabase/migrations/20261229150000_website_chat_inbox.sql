-- Website chat → Inbox (Dec 29 2026, lib/widget/service).
-- 1. 'website' as a conversation/message channel. The channel columns may be an
--    enum or text; add the value only when they are an enum.
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT DISTINCT c.udt_name FROM information_schema.columns c
    JOIN pg_type ty ON ty.typname = c.udt_name AND ty.typtype = 'e'
    WHERE c.table_schema = 'public' AND c.table_name IN ('conversations', 'messages') AND c.column_name = 'channel'
  LOOP
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', t, 'website');
  END LOOP;
END $$;

-- 2. Who wrote an assistant message: 'ai' (website first reply) or 'person'
--    (someone from the business, via Inbox). A person's reply stops the AI in
--    that chat. Older rows stay null (treated as a person).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_by TEXT CHECK (sent_by IN ('ai', 'person'));

-- 3. Fast lookup of a visitor's chat.
CREATE INDEX IF NOT EXISTS conversations_website_identifier_idx
  ON conversations (tenant_id, channel, contact_identifier);
