import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { checkPermission } from '@/lib/auth/permissions'

// ⚠️⚠️ PAYMENTS — DO NOT REVERT TO PAYFAST ⚠️⚠️
// BOTH plans AND add-ons go through PAYSTACK via the Mirembe hub (reliable recurring
// billing; PayFast's recurring kept failing). Paystack → JarvisOS hub → /api/paystack/webhook
// here. Prices live in Paystack + plan_catalogue/addon_catalogue (edited in /operator/billing),
// never in this file.
//
// Dec 29 2026: the dead PayFast form fallback and its hardcoded price tables were removed
// (audit docs/audits/2026-12-29-PAID-FEATURES-AUDIT.md, F6). The PayFast ITN receivers
// (/api/billing/payfast-itn, /api/billing/webhook) stay for any legacy PayFast subscriber.
//
// A plan change also goes through here. Paystack then starts a NEW subscription; the
// webhook's 'adminos/billing.plan_activated' job cancels the old plan so the business is
// never billed for both.

const PLAN_MAP: Record<string, string> = {
  solo: 'adminos_solo', grow: 'adminos_grow', operate: 'adminos_operate', scale: 'adminos_scale', partner: 'adminos_partner',
}
// On sale (Dec 29 2026): Ring, Client Portal (standalone below Grow) and staff packs.
// Reach and Languages are off sale: their checkout keys are gone so no new purchase starts.
const ADDON_MAP: Record<string, string> = {
  ring: 'adminos_ring', client_portal: 'adminos_client_portal', staff_pack: 'adminos_staff_pack',
}
// Yearly = pay 10 months, get 12. Partner is not self-serve.
const ANNUAL_PLANS = new Set(['solo', 'grow', 'operate', 'scale'])
const HUB_URL = (process.env.PAYSTACK_HUB_URL || 'https://jarvis.mirembemuse.co.za').replace(/\/$/, '')

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })

  // Same manage_billing boundary as every other write path in this router
  // (cancel, addons/cancel, plan).
  if (!(await checkPermission('manage_billing'))) return new NextResponse('Forbidden', { status: 403 })

  const { searchParams } = new URL(request.url)
  const plan  = searchParams.get('plan')
  const addon = searchParams.get('addon')
  const annual = searchParams.get('interval') === 'annual'
  if (plan && annual && !ANNUAL_PLANS.has(plan)) return new NextResponse('No yearly option for this plan', { status: 400 })
  const planKey = plan ? (PLAN_MAP[plan] && (annual ? `${PLAN_MAP[plan]}_annual` : PLAN_MAP[plan])) : addon ? ADDON_MAP[addon] : undefined
  if (!planKey) return new NextResponse('Invalid plan or addon', { status: 400 })

  const tid = (user.app_metadata?.tenant_id as string) || ''
  if (!tid) return new NextResponse('No tenant', { status: 400 })
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://adminos.co.za').replace(/\/$/, '')
  const url =
    `${HUB_URL}/api/paystack/checkout?plan=${planKey}` +
    `&email=${encodeURIComponent(user.email || '')}` +
    `&ref=${encodeURIComponent(tid)}` +
    `&callback=${encodeURIComponent(base + '/dashboard/settings/billing?success=1')}`
  return NextResponse.redirect(url, 302)
}
