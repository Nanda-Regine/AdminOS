import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { resolveAccess, isLapsed, type SubRow } from '@/lib/billing/accessLogic'

const PUBLIC_PATHS = [
  '/',
  '/login',
  '/signup',
  '/privacy',
  '/terms',
  '/legal/operator-agreement',  // POPIA s.21 operator contract, linked from the terms
  '/contact',
  '/demo',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.json',
  '/account/delete',   // Play Store requires a public account-deletion page
  '/app',              // store links, opened from staff invite WhatsApps
  '/forgot-password',
  '/reset-password',   // the one-time token in the emailed link is the credential
  // Inngest calls this with no session; its SDK verifies the request signature
  // with INNGEST_SIGNING_KEY.
  '/api/inngest',
  '/api/internal/scheduler',   // self-authenticating: CRON_SECRET bearer, see the route
  '/unsubscribe',      // email footer link; the signed token is the credential
  '/api/unsubscribe',  // same token, also the mail apps' one-click POST
]

// Routes reachable without a session. Everything here MUST authenticate itself —
// webhooks by signature, public forms by rate limit, signing links by token.
const PUBLIC_PREFIXES = [
  '/api/webhook/',
  '/api/webhooks/',
  '/api/onboarding/',
  '/api/auth/',
  '/api/health',
  // Payment gateways. `/api/billing/payfast-webhook` was listed here but no such
  // route exists — the real PayFast receiver is `/api/billing/webhook` (MD5 +
  // IP allowlist) and Paystack posts to `/api/paystack/webhook` (hub secret).
  // Neither was exempt, so both were 401'd at the edge before their handler ran.
  '/api/billing/webhook',
  '/api/billing/payfast-itn',
  '/api/paystack/webhook',
  // Public-by-design surfaces, each with its own gate:
  '/api/book/',        // public booking form — rate limited
  '/api/widget/',      // embeddable widget — rate limited per tenant+IP
  '/api/voice/',
  '/portal/',
  '/_next/',
  '/icons/',
  '/public/',
]

// Narrower than a prefix, because the sibling routes must stay private: a
// `/api/contracts/` prefix would also expose list, update and delete.
// Only the per-signer signing endpoint is public, and it validates its own
// token and expiry.
const PUBLIC_PATTERNS = [
  /^\/api\/contracts\/[^/]+\/sign\/?$/,
  /^\/api\/portal\/[a-f0-9]{64}\/paid\/?$/,
  /^\/api\/files\/hub\/[0-9a-f-]{36}\/?$/,      // chat files: the 5-minute signed link is the credential   // client portal "I've paid": the token is the credential
  // An employee's own payslip by its expiring view token (staff have no login).
  /^\/api\/payslips\/view\/[a-f0-9]{64}\/?$/,
  // A customer answering an NPS survey by its token (customers have no login).
  /^\/api\/survey\/[a-f0-9-]{36}\/?$/,
  // n8n hooks — each checks x-n8n-secret (timing-safe) itself. They were
  // 401'd here, so the n8n integration never reached its handlers.
  /^\/api\/workflow\/(trigger|file-received)\/?$/,
  // The feedback widget runs on the public site too; rate limited per IP.
  /^\/api\/engineering\/feedback\/?$/,
]

const BILLING_EXEMPT = [
  '/dashboard/settings/billing',
  '/dashboard/settings/referrals',
  '/dashboard/onboarding',
  '/api/billing/',
  '/api/compliance/',
  '/api/auth/',
  '/api/onboarding/',
  '/api/account/',   // POPIA: a lapsed business can still export or delete its data
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p)) ||
    PUBLIC_PATTERNS.some((re) => re.test(pathname))
  ) {
    return addSecurityHeaders(NextResponse.next())
  }

  const response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set(name, value)
            response.cookies.set(name, value, options)
          })
        },
      },
    }
  )

  // The mobile app authenticates API calls with its Supabase access token
  // (it shares no cookies with the web app). getUser(jwt) verifies it with
  // Supabase Auth — signature and revocation — exactly like a cookie session.
  const bearer = pathname.startsWith('/api/')
    ? request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
    : undefined
  const {
    data: { user },
  } = await supabase.auth.getUser(bearer)

  if (!user) {
    if (pathname.startsWith('/dashboard')) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('redirect', pathname)
      return NextResponse.redirect(loginUrl)
    }
    if (pathname.startsWith('/api/')) {
      return new NextResponse(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    }
    return addSecurityHeaders(response)
  }

  // Redirect authenticated users away from auth pages
  if (pathname === '/login' || pathname === '/signup') {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  // Security claims come from app_metadata (service-role writable only), never
  // user_metadata — the user owns user_metadata and can rewrite it via
  // supabase.auth.updateUser(). Reading tenant_id, role, suspended, plan or
  // trial_expired_at from there lets the caller pick their own answers to every
  // check below. See migrations/20260717_phase0_tenant_isolation.sql.
  const tenantId = user.app_metadata?.tenant_id as string | undefined
  const role     = user.app_metadata?.role as string | undefined

  if (tenantId) response.headers.set('x-tenant-id', tenantId)
  if (role)     response.headers.set('x-user-role', role)
  response.headers.set('x-user-id', user.id)

  const isSuspended = user.app_metadata?.suspended === true
  if (isSuspended) {
    if (pathname.startsWith('/dashboard')) {
      return NextResponse.redirect(new URL('/login?error=suspended', request.url))
    }
    if (pathname.startsWith('/api/')) {
      return new NextResponse(
        JSON.stringify({ error: 'Account suspended' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )
    }
  }

  if (pathname.startsWith('/api/admin/') && role !== 'super_admin') {
    return new NextResponse(
      JSON.stringify({ error: 'Forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const onboardingCompleted = user.user_metadata?.onboarding_completed
  if (
    onboardingCompleted === false &&
    pathname.startsWith('/dashboard') &&
    !pathname.startsWith('/dashboard/onboarding')
  ) {
    return NextResponse.redirect(new URL('/dashboard/onboarding', request.url))
  }

  // Billing lock: a business whose trial ended, or whose plan ended or went unpaid,
  // keeps READ access to everything (their records are theirs: POPIA, SARS) but
  // cannot change anything until they choose a plan. The rule is
  // lib/billing/accessLogic.resolveAccess, read fresh from the subscription row,
  // and only on writes, so page loads cost nothing extra.
  // (Replaces a check on app_metadata.plan === 'trial', a value no tenant ever
  // had, so expired trials were never locked. Audit 2026-12-29.)
  const isExempt = BILLING_EXEMPT.some((p) => pathname.startsWith(p))
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
  if (!isExempt && isWrite && tenantId && pathname.startsWith('/api/')) {
    if (await tenantIsLapsed(tenantId)) {
      return new NextResponse(
        JSON.stringify({
          error: 'Your AdminOS plan has ended, so changes are paused. Your records are safe. Choose a plan in Settings, Billing to carry on.',
          code: 'billing_lapsed',
          upgradeUrl: '/dashboard/settings/billing',
        }),
        { status: 402, headers: { 'Content-Type': 'application/json' } }
      )
    }
  }

  return addSecurityHeaders(response)
}

/** Fails open: a read error must never lock a paying business out. */
async function tenantIsLapsed(tenantId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin
      .from('subscriptions')
      .select('status, trial_ends_at, current_period_end')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) return false
    return isLapsed(resolveAccess(data as SubRow | null, Date.now()))
  } catch {
    return false
  }
}

function addSecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icons|manifest.json).*)',
  ],
}
