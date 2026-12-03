-- 2026-12-04 — AdminOS Hub: chat tools. Attachments, voice notes, replies,
-- editing (with history), pins, mentions, typing and search.
--
-- Builds on 20261203_hub_staff_chat.sql. Additive apart from one relaxed check:
-- a message may now have an empty body when it carries an attachment (enforced
-- by hub_post_message, the only way the app inserts messages).
-- Same access model: service role only. Soft delete only.

ALTER TABLE public.hub_messages
  ADD COLUMN IF NOT EXISTS reply_to  uuid,
  ADD COLUMN IF NOT EXISTS mentions  uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_by uuid;

ALTER TABLE public.hub_messages DROP CONSTRAINT IF EXISTS hub_messages_body_check;
ALTER TABLE public.hub_messages ADD CONSTRAINT hub_messages_body_check CHECK (length(body) <= 4000);

DO $$ BEGIN
  ALTER TABLE public.hub_messages ADD CONSTRAINT hub_messages_reply_fk
    FOREIGN KEY (reply_to, tenant_id) REFERENCES public.hub_messages (id, tenant_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS hub_messages_pinned_idx
  ON public.hub_messages (channel_id, pinned_at DESC) WHERE pinned_at IS NOT NULL AND deleted_at IS NULL;

-- Emoji made of several code points (flags, skin tones, families) need more room.
ALTER TABLE public.hub_reactions DROP CONSTRAINT IF EXISTS hub_reactions_emoji_check;
ALTER TABLE public.hub_reactions ADD CONSTRAINT hub_reactions_emoji_check CHECK (length(emoji) BETWEEN 1 AND 16);

ALTER TABLE public.hub_members ADD COLUMN IF NOT EXISTS typing_at timestamptz;

-- ─── Attachments ────────────────────────────────────────────────────────────
-- Uploaded first (message_id NULL, visible to the uploader only), then claimed
-- by the message that sends them.

CREATE TABLE IF NOT EXISTS public.hub_attachments (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL,
  channel_id   uuid        NOT NULL,
  message_id   uuid,
  uploaded_by  uuid        NOT NULL,
  path         text        NOT NULL UNIQUE,
  name         text        NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  mime         text        NOT NULL,
  kind         text        NOT NULL CHECK (kind IN ('image', 'audio', 'file')),
  size_bytes   integer     NOT NULL CHECK (size_bytes > 0),
  duration_s   integer     CHECK (duration_s BETWEEN 0 AND 3600),
  created_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz,
  CONSTRAINT hub_attachments_channel_fk FOREIGN KEY (channel_id, tenant_id)
    REFERENCES public.hub_channels (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT hub_attachments_message_fk FOREIGN KEY (message_id, tenant_id)
    REFERENCES public.hub_messages (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS hub_attachments_message_idx ON public.hub_attachments (message_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hub-attachments', 'hub-attachments', false, 10485760, ARRAY[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'
])
ON CONFLICT (id) DO NOTHING;

-- ─── Edit history ───────────────────────────────────────────────────────────
-- A business chat is a record: editing keeps what was said before.

CREATE TABLE IF NOT EXISTS public.hub_message_edits (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL,
  message_id  uuid        NOT NULL,
  old_body    text        NOT NULL,
  edited_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT hub_message_edits_message_fk FOREIGN KEY (message_id, tenant_id)
    REFERENCES public.hub_messages (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS hub_message_edits_message_idx ON public.hub_message_edits (message_id);

CREATE OR REPLACE FUNCTION public.hub_message_edited()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.body IS DISTINCT FROM OLD.body THEN
    INSERT INTO public.hub_message_edits (tenant_id, message_id, old_body)
    VALUES (OLD.tenant_id, OLD.id, OLD.body);
    NEW.edited_at := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hub_messages_edited ON public.hub_messages;
CREATE TRIGGER hub_messages_edited BEFORE UPDATE OF body ON public.hub_messages
  FOR EACH ROW EXECUTE FUNCTION public.hub_message_edited();

-- ─── Posting: message + its attachments, all or nothing ─────────────────────

CREATE OR REPLACE FUNCTION public.hub_post_message(
  p_tenant uuid, p_channel uuid, p_sender uuid, p_body text, p_client uuid,
  p_reply_to uuid, p_mentions uuid[], p_attachments uuid[]
) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_id      uuid;
  v_wanted  integer := coalesce(cardinality(p_attachments), 0);
  v_claimed integer;
BEGIN
  IF v_wanted = 0 AND length(p_body) = 0 THEN
    RAISE EXCEPTION 'empty message' USING ERRCODE = '23514';
  END IF;
  IF p_reply_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.hub_messages WHERE id = p_reply_to AND tenant_id = p_tenant AND channel_id = p_channel
  ) THEN
    RAISE EXCEPTION 'reply target is not in this chat' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.hub_messages (tenant_id, channel_id, sender_id, body, client_id, reply_to, mentions)
  VALUES (p_tenant, p_channel, p_sender, p_body, p_client, p_reply_to, coalesce(p_mentions, '{}'))
  RETURNING id INTO v_id;

  IF v_wanted > 0 THEN
    UPDATE public.hub_attachments SET message_id = v_id
     WHERE id = ANY (p_attachments) AND tenant_id = p_tenant AND channel_id = p_channel
       AND uploaded_by = p_sender AND message_id IS NULL AND deleted_at IS NULL;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
    IF v_claimed <> v_wanted THEN
      RAISE EXCEPTION 'attachment is not available' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN v_id;
END $$;

-- ─── Inbox: show a file name when a message has no words ────────────────────

CREATE OR REPLACE FUNCTION public.hub_inbox(p_tenant uuid, p_user uuid)
RETURNS TABLE (
  id               uuid,
  kind             text,
  name             text,
  direct_key       text,
  created_at       timestamptz,
  last_message_at  timestamptz,
  muted            boolean,
  my_role          text,
  last_body        text,
  last_sender_id   uuid,
  last_deleted     boolean,
  unread           integer
)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.id, c.kind, c.name, c.direct_key, c.created_at, c.last_message_at,
         m.muted, m.role,
         CASE WHEN latest.deleted_at IS NULL THEN
           coalesce(nullif(left(latest.body, 160), ''), (
             SELECT CASE a.kind WHEN 'image' THEN '📷 Photo' WHEN 'audio' THEN '🎤 Voice note' ELSE '📎 ' || a.name END
               FROM public.hub_attachments a WHERE a.message_id = latest.id ORDER BY a.created_at LIMIT 1))
         END,
         latest.sender_id,
         latest.deleted_at IS NOT NULL,
         (SELECT count(*)::integer FROM (
            SELECT 1 FROM public.hub_messages u
             WHERE u.channel_id = c.id
               AND u.tenant_id = c.tenant_id
               AND u.deleted_at IS NULL
               AND u.sender_id <> p_user
               AND u.created_at > coalesce(m.last_read_at, m.joined_at)
             LIMIT 100) capped)
    FROM public.hub_members m
    JOIN public.hub_channels c ON c.id = m.channel_id AND c.tenant_id = m.tenant_id
    LEFT JOIN LATERAL (
      SELECT x.id, x.body, x.sender_id, x.deleted_at
        FROM public.hub_messages x
       WHERE x.channel_id = c.id
         AND x.tenant_id = c.tenant_id
         AND (c.kind <> 'team' OR x.created_at >= m.joined_at)
       ORDER BY x.created_at DESC
       LIMIT 1
    ) latest ON true
   WHERE m.tenant_id = p_tenant
     AND m.user_id = p_user
     AND m.left_at IS NULL
     AND c.deleted_at IS NULL
     AND (c.kind <> 'direct' OR c.last_message_at IS NOT NULL OR c.created_by = p_user)
   ORDER BY (c.kind = 'announcement') DESC, coalesce(c.last_message_at, c.created_at) DESC
   LIMIT 200
$$;

-- ─── Search across the chats this user can read ─────────────────────────────

CREATE OR REPLACE FUNCTION public.hub_search(p_tenant uuid, p_user uuid, p_query text, p_channel uuid DEFAULT NULL)
RETURNS TABLE (id uuid, channel_id uuid, sender_id uuid, body text, created_at timestamptz)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT x.id, x.channel_id, x.sender_id, left(x.body, 300), x.created_at
    FROM public.hub_members m
    JOIN public.hub_channels c ON c.id = m.channel_id AND c.tenant_id = m.tenant_id AND c.deleted_at IS NULL
    JOIN public.hub_messages x ON x.channel_id = c.id AND x.tenant_id = c.tenant_id
   WHERE m.tenant_id = p_tenant
     AND m.user_id = p_user
     AND m.left_at IS NULL
     AND (p_channel IS NULL OR c.id = p_channel)
     AND (c.kind <> 'team' OR x.created_at >= m.joined_at)
     AND x.deleted_at IS NULL
     -- The query is literal text: % and _ typed by a person match themselves.
     AND x.body ILIKE '%' || replace(replace(replace(p_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
   ORDER BY x.created_at DESC
   LIMIT 40
$$;

-- ─── Service role only ──────────────────────────────────────────────────────

ALTER TABLE public.hub_attachments   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_message_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hub_attachments, public.hub_message_edits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hub_attachments TO service_role;
GRANT SELECT, INSERT ON public.hub_message_edits TO service_role;

REVOKE ALL ON FUNCTION public.hub_message_edited() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_post_message(uuid, uuid, uuid, text, uuid, uuid, uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_inbox(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_search(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_post_message(uuid, uuid, uuid, text, uuid, uuid, uuid[], uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_inbox(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_search(uuid, uuid, text, uuid) TO service_role;
