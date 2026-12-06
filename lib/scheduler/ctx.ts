/**
 * What an Inngest-style handler needs to run on our own scheduler: a `step`
 * whose `run` just executes (there is no per-step memoization, so a handler
 * must be safe to run twice; the lease prevents overlap) and an empty event.
 * Handlers that use step.sleep / waitForEvent are NOT eligible: they stay on
 * Inngest until rewritten.
 */
export const jobCtx = {
  step: { run: async <T,>(_id: string, fn: () => Promise<T> | T): Promise<T> => fn() },
  event: { data: {} as Record<string, unknown> },
}
