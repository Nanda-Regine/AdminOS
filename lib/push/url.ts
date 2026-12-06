/** No imports: loaded directly by tests. */
/** Web equivalents of the mobile app's in-app routes. */
export function webUrlFor(route?: string): string {
  if (!route) return '/dashboard'
  if (route.startsWith('/hub')) return '/dashboard/hub'
  if (route.startsWith('/notifications')) return '/dashboard'
  if (route.startsWith('/dashboard/')) return route
  return '/dashboard'
}

/**
 * The server POSTs to a subscription's endpoint, so it must only ever be a real
 * browser push service. Anything else (an internal address, a lookalike host)
 * is refused, or a user could aim our server at other systems.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^push\.apple\.com$/,
]

export function isAllowedPushEndpoint(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((re) => re.test(u.hostname))
  } catch { return false }
}
