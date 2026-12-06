/**
 * Group the same error together: strip the parts that change on every
 * occurrence (ids, numbers, quoted values) so "invoice 8f3… not found" and
 * "invoice a91… not found" are one problem, not a thousand. No imports.
 */

export type ErrorSource = 'web' | 'api' | 'job' | 'mobile'

export function normaliseMessage(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b[0-9a-f]{24,}\b/gi, '<id>')
    .replace(/\d+/g, '<n>')
    .replace(/(['"`]).{0,80}?\1/g, '<v>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

/** Strip query strings and ids from a path so /invoices/123?x=1 and /invoices/456 group. */
export function normaliseRoute(route: string | undefined | null): string {
  if (!route) return ''
  return route
    .split('?')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .slice(0, 200)
}

export async function fingerprintOf(source: ErrorSource, message: string, route?: string | null): Promise<string> {
  const text = `${source}|${normaliseRoute(route)}|${normaliseMessage(message)}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** What is safe to store: the first lines of a stack, never request bodies. */
export function trimStack(stack: string | undefined | null): string | null {
  if (!stack) return null
  return stack.split('\n').slice(0, 8).join('\n').slice(0, 2000)
}
