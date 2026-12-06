-- First-party observability: errors, product events and background-job runs.
-- Replaces PostHog + the Sentry CDN script, and gives owners a job-health strip.
-- Service role only (RLS on, no policies): everything is read through server
-- routes that check the caller's role. Telemetry rows carry no message bodies,
-- no personal data, and are pruned by the scheduler (90 days).

CREATE TABLE IF NOT EXISTS public.app_errors (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint  text NOT NULL UNIQUE,
  source       text NOT NULL CHECK (source IN ('web', 'api', 'job', 'mobile')),
  message      text NOT NULL,
  detail       text,
  route        text,
  tenant_id    uuid,
  occurrences  integer NOT NULL DEFAULT 1,
  first_seen   timestamptz NOT NULL DEFAULT now(),
  last_seen    timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);
CREATE INDEX IF NOT EXISTS app_errors_open_idx ON public.app_errors (last_seen DESC) WHERE resolved_at IS NULL;

CREATE TABLE IF NOT EXISTS public.app_events (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid,
  user_id     uuid,
  name        text NOT NULL,
  path        text,
  props       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_events_name_idx ON public.app_events (name, created_at DESC);
CREATE INDEX IF NOT EXISTS app_events_tenant_idx ON public.app_events (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.job_runs (
  id          bigserial PRIMARY KEY,
  job_id      text NOT NULL,
  tenant_id   uuid,
  status      text NOT NULL CHECK (status IN ('ok', 'retrying', 'failed')),
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_runs_recent_idx ON public.job_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS job_runs_job_idx ON public.job_runs (job_id, created_at DESC);

ALTER TABLE public.app_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_runs   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_errors, public.app_events, public.job_runs FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.app_events_id_seq, public.job_runs_id_seq FROM anon, authenticated;

-- One row per distinct error; repeats bump the counter and reopen it.
CREATE OR REPLACE FUNCTION public.app_error_record(
  p_fingerprint text, p_source text, p_message text, p_detail text, p_route text, p_tenant uuid
) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  INSERT INTO public.app_errors (fingerprint, source, message, detail, route, tenant_id)
  VALUES (p_fingerprint, p_source, left(p_message, 500), left(p_detail, 4000), left(p_route, 300), p_tenant)
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = public.app_errors.occurrences + 1,
    last_seen   = now(),
    tenant_id   = COALESCE(EXCLUDED.tenant_id, public.app_errors.tenant_id),
    resolved_at = NULL;
$$;
REVOKE ALL ON FUNCTION public.app_error_record(text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
