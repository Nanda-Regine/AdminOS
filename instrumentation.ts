export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnv } = await import('./lib/config/validate')
    validateEnv()
  }
}

/**
 * Next.js central server-error hook — fires for every uncaught error in a
 * Server Component, route handler, or server action. Records it in our own
 * app_errors table so production failures are visible instead of silent. Best-effort; guarded.
 */
export async function onRequestError(
  err: unknown,
  request: { path?: string; method?: string; headers?: Record<string, string> },
  context: { routerKind?: string; routePath?: string; routeType?: string; renderSource?: string },
): Promise<void> {
  try {
    const { captureError } = await import('./lib/observe/server')
    await captureError(err, { source: 'api', route: context?.routePath ?? request?.path })
  } catch {
    /* never let error reporting throw inside the error hook */
  }
}
