'use client'

/** Browser-side reporters. Fire-and-forget; they must never throw or block. */

export function reportClientError(error: Error & { digest?: string }, where: string): void {
  try {
    void fetch('/api/observe/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        message: error.message || 'Unknown error',
        stack: error.stack?.split('\n').slice(0, 8).join('\n'),
        path: `${where}:${window.location.pathname}`,
      }),
    }).catch(() => {})
  } catch { /* ignore */ }
}
