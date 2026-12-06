-- Our own event queue (replaces Inngest events, one event at a time).
-- emitEvents() writes here for events we handle; everything else still goes to
-- Inngest. The dispatcher (a scheduler job) claims rows with a lease, runs the
-- handler, retries with backoff, and records the outcome in job_runs.
-- UNIQUE (name, dedupe_key) makes "send this once" safe: NULL keys never clash.
-- Service role only.

CREATE TABLE IF NOT EXISTS public.event_queue (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  tenant_id       uuid,
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key      text,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts        integer NOT NULL DEFAULT 0,
  max_attempts    integer NOT NULL DEFAULT 3,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until     timestamptz,
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  UNIQUE (name, dedupe_key)
);
CREATE INDEX IF NOT EXISTS event_queue_due_idx ON public.event_queue (next_attempt_at) WHERE status IN ('pending', 'processing');

ALTER TABLE public.event_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_queue FROM anon, authenticated;

-- Take up to p_limit due events (or ones whose lease expired after a crash).
CREATE OR REPLACE FUNCTION public.event_claim(p_now timestamptz, p_limit integer, p_lease interval)
RETURNS SETOF public.event_queue
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  UPDATE public.event_queue e
     SET status = 'processing', attempts = e.attempts + 1, lease_until = p_now + p_lease
   WHERE e.id IN (
     SELECT id FROM public.event_queue
      WHERE (status = 'pending' AND next_attempt_at <= p_now)
         OR (status = 'processing' AND lease_until < p_now)
      ORDER BY next_attempt_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED)
  RETURNING e.*;
$$;
REVOKE ALL ON FUNCTION public.event_claim(timestamptz, integer, interval) FROM PUBLIC, anon, authenticated;
