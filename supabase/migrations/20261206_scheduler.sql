-- Our own job scheduler (replaces Inngest cron, in phases). One row per job;
-- the code registry (lib/scheduler/registry.ts) is the source of truth for the
-- schedule and is synced into this table on every tick. A job is claimed with a
-- lease, so two overlapping ticks can never run the same job twice.
-- Service role only.

CREATE TABLE IF NOT EXISTS public.scheduled_jobs (
  id           text PRIMARY KEY,
  cron         text NOT NULL,
  enabled      boolean NOT NULL DEFAULT true,
  next_run_at  timestamptz NOT NULL,
  last_run_at  timestamptz,
  last_status  text,
  lease_until  timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scheduled_jobs_due_idx ON public.scheduled_jobs (next_run_at) WHERE enabled;

ALTER TABLE public.scheduled_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_jobs FROM anon, authenticated;

-- Atomically take every due, un-leased job. SKIP LOCKED makes concurrent ticks safe.
CREATE OR REPLACE FUNCTION public.scheduler_claim(p_now timestamptz, p_lease interval)
RETURNS SETOF public.scheduled_jobs
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  UPDATE public.scheduled_jobs j
     SET lease_until = p_now + p_lease, updated_at = now()
   WHERE j.id IN (
     SELECT id FROM public.scheduled_jobs
      WHERE enabled AND next_run_at <= p_now AND (lease_until IS NULL OR lease_until < p_now)
      FOR UPDATE SKIP LOCKED)
  RETURNING j.*;
$$;
REVOKE ALL ON FUNCTION public.scheduler_claim(timestamptz, interval) FROM PUBLIC, anon, authenticated;
