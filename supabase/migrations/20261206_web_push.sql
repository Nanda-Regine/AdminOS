-- Web push (browser notifications), our own: no third-party push library.
-- The push message itself carries NO content. We store what to show here, the
-- browser's service worker collects it from us when the push arrives, so the
-- text of a notification never passes through Google's or Mozilla's push service.
-- Service role only (RLS on, no policies); read and written by server routes.

CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  endpoint    text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS web_push_subs_user_idx ON public.web_push_subscriptions (tenant_id, user_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.web_push_pending (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  url         text NOT NULL DEFAULT '/dashboard',
  created_at  timestamptz NOT NULL DEFAULT now(),
  shown_at    timestamptz
);
CREATE INDEX IF NOT EXISTS web_push_pending_user_idx ON public.web_push_pending (user_id, created_at DESC) WHERE shown_at IS NULL;

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_pending       ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_push_subscriptions, public.web_push_pending FROM anon, authenticated;
