import { planFeatureDenied } from '@/lib/billing/access'
import { NextResponse } from 'next/server'
import { writeAuditLog, getClientIp } from '@/lib/security/audit'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { z } from 'zod'
import { checkPermission } from '@/lib/auth/permissions'
import { guard, dbError } from '@/lib/api/guard'

const createSchema = z.object({
  name:           z.string().min(1).max(300),
  address:        z.string().max(500).optional(),
  whatsappNumber: z.string().max(20).optional(),
  managerUserId:  z.string().uuid().optional(),
  timezone:       z.string().default('Africa/Johannesburg'),
})

export async function GET(request: Request) {
  const gate = await guard('settings.read'); if (gate.denied) return gate.denied
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })

  const tenantId = user.app_metadata?.tenant_id as string
  if (!tenantId) return new NextResponse('No tenant', { status: 400 })

  const url    = new URL(request.url)
  const active = url.searchParams.get('active')

  let query = supabaseAdmin
    .from('branches')
    .select('*').is('deleted_at', null)
    .eq('tenant_id', tenantId)
    .order('name')

  if (active !== null) query = query.eq('active', active === 'true')

  const { data, error } = await query
  if (error) return dbError(error)
  return NextResponse.json(data)
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })

  const tenantId = user.app_metadata?.tenant_id as string
  if (!tenantId) return new NextResponse('No tenant', { status: 400 })

  // Branch management requires admin-level permission
  if (!(await checkPermission('manage_settings'))) return new NextResponse('Forbidden', { status: 403 })
  const planDenied = await planFeatureDenied(tenantId, 'branches'); if (planDenied) return planDenied

  let body: z.infer<typeof createSchema>
  try { body = createSchema.parse(await request.json()) } catch (e) {
    return NextResponse.json({ error: 'Invalid request', detail: e }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('branches')
    .insert({
      tenant_id:       tenantId,
      name:            body.name,
      address:         body.address        ?? null,
      whatsapp_number: body.whatsappNumber ?? null,
      manager_user_id: body.managerUserId  ?? null,
      timezone:        body.timezone,
    })
    .select()
    .single()

  if (error) return dbError(error)
  await writeAuditLog({ tenantId, actor: user.id, action: 'branch.created', resourceType: 'branch', resourceId: data.id, ipAddress: getClientIp(request) })
  return NextResponse.json(data, { status: 201 })
}
