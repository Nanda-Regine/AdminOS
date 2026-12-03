-- 2026-12-03 — AdminOS Hub, phases 1 + 2: staff chat (direct, team, announcements).
--
-- Four NEW tables and one read function. Nothing existing is altered.
--   hub_channels    a chat: direct (two people), team (named group) or the
--                   business's one announcements channel
--   hub_members     who is in a chat, plus their read position and mute setting
--   hub_messages    what was said
--   hub_reactions   emoji reactions
--
-- Access model: SERVICE ROLE ONLY, like the bank tables. RLS is enabled with no
-- policies for anon/authenticated and every grant is revoked, so the public
-- anon key plus a member's JWT reaches nothing here. All reads and writes go
-- through app/api/hub/* (withRoute + lib/hub/server.ts), which enforces
-- "private chats are visible to their participants only" — including against
-- owners and admins of the same business.
--
-- The composite foreign keys carry tenant_id down every level, so a row cannot
-- point at another tenant's channel or message even if application code is wrong.
--
-- Soft delete only (deleted_at / left_at / removed_at). Timestamps are UTC.

CREATE TABLE IF NOT EXISTS public.hub_channels (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  kind            text        NOT NULL CHECK (kind IN ('direct', 'team', 'announcement')),
  name            text        CHECK (name IS NULL OR length(name) BETWEEN 1 AND 80),
  -- lib/hub/rules.ts directKey(): the two user ids, sorted. One chat per pair.
  direct_key      text,
  created_by      uuid        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  deleted_at      timestamptz,
  CONSTRAINT hub_channels_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT hub_channels_direct_shape CHECK ((kind = 'direct') = (direct_key IS NOT NULL)),
  CONSTRAINT hub_channels_team_named   CHECK (kind <> 'team' OR name IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS hub_channels_direct_uq
  ON public.hub_channels (tenant_id, direct_key) WHERE kind = 'direct' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hub_channels_announcement_uq
  ON public.hub_channels (tenant_id) WHERE kind = 'announcement' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.hub_members (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL,
  channel_id    uuid        NOT NULL,
  user_id       uuid        NOT NULL,
  role          text        NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  -- In a team chat a person sees messages from the moment they joined.
  joined_at     timestamptz NOT NULL DEFAULT now(),
  left_at       timestamptz,
  last_read_at  timestamptz,
  muted         boolean     NOT NULL DEFAULT false,
  CONSTRAINT hub_members_channel_fk FOREIGN KEY (channel_id, tenant_id)
    REFERENCES public.hub_channels (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT hub_members_once UNIQUE (channel_id, user_id)
);
CREATE INDEX IF NOT EXISTS hub_members_user_idx
  ON public.hub_members (tenant_id, user_id) WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS public.hub_messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL,
  channel_id  uuid        NOT NULL,
  sender_id   uuid        NOT NULL,
  body        text        NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  -- Chosen by the sending device, so a retry on a bad connection cannot post twice.
  client_id   uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Moves on delete and on reactions; clients poll "what changed since".
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at  timestamptz,
  deleted_by  uuid,
  CONSTRAINT hub_messages_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT hub_messages_channel_fk FOREIGN KEY (channel_id, tenant_id)
    REFERENCES public.hub_channels (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT hub_messages_retry_uq UNIQUE (channel_id, sender_id, client_id)
);
CREATE INDEX IF NOT EXISTS hub_messages_history_idx
  ON public.hub_messages (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hub_messages_changes_idx
  ON public.hub_messages (channel_id, updated_at);

CREATE TABLE IF NOT EXISTS public.hub_reactions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL,
  message_id  uuid        NOT NULL,
  user_id     uuid        NOT NULL,
  emoji       text        NOT NULL CHECK (length(emoji) BETWEEN 1 AND 8),
  created_at  timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz,
  CONSTRAINT hub_reactions_message_fk FOREIGN KEY (message_id, tenant_id)
    REFERENCES public.hub_messages (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT hub_reactions_once UNIQUE (message_id, user_id, emoji)
);

-- ─── Triggers ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.hub_message_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hub_messages_touch ON public.hub_messages;
CREATE TRIGGER hub_messages_touch BEFORE UPDATE ON public.hub_messages
  FOR EACH ROW EXECUTE FUNCTION public.hub_message_touch();

CREATE OR REPLACE FUNCTION public.hub_message_posted()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.hub_channels
     SET last_message_at = greatest(coalesce(last_message_at, NEW.created_at), NEW.created_at)
   WHERE id = NEW.channel_id AND tenant_id = NEW.tenant_id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS hub_messages_posted ON public.hub_messages;
CREATE TRIGGER hub_messages_posted AFTER INSERT ON public.hub_messages
  FOR EACH ROW EXECUTE FUNCTION public.hub_message_posted();

CREATE OR REPLACE FUNCTION public.hub_reaction_changed()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.hub_messages SET updated_at = clock_timestamp()
   WHERE id = NEW.message_id AND tenant_id = NEW.tenant_id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS hub_reactions_changed ON public.hub_reactions;
CREATE TRIGGER hub_reactions_changed AFTER INSERT OR UPDATE ON public.hub_reactions
  FOR EACH ROW EXECUTE FUNCTION public.hub_reaction_changed();

-- ─── Inbox: one query instead of three per chat ─────────────────────────────
-- Every chat this user may see, with its latest visible message and unread
-- count. The visibility rules here mirror lib/hub/rules.ts.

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
         CASE WHEN latest.deleted_at IS NULL THEN left(latest.body, 160) END,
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
      SELECT x.body, x.sender_id, x.deleted_at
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
     -- A direct chat someone opened but never wrote in stays off the other
     -- person's list.
     AND (c.kind <> 'direct' OR c.last_message_at IS NOT NULL OR c.created_by = p_user)
   ORDER BY (c.kind = 'announcement') DESC, coalesce(c.last_message_at, c.created_at) DESC
   LIMIT 200
$$;

-- ─── Service role only ──────────────────────────────────────────────────────

ALTER TABLE public.hub_channels  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_members   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_messages  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hub_channels, public.hub_members, public.hub_messages, public.hub_reactions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hub_channels, public.hub_members, public.hub_messages, public.hub_reactions
  TO service_role;

REVOKE ALL ON FUNCTION public.hub_inbox(uuid, uuid)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_message_touch()        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_message_posted()       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_reaction_changed()     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_inbox(uuid, uuid)   TO service_role;
