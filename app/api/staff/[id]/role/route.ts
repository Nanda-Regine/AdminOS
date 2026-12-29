import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap, RouteError, notFound } from '@/lib/api/withRoute'
import { ASSIGNABLE_ROLES } from '@/lib/auth/roleMatrix'
import { seedDefaultRoles } from '@/lib/auth/permissions'
import { requireStaffSeat } from '@/lib/billing/access'

// PATCH /api/staff/[id]/role  { role } — change what someone can do in AdminOS.
// Updates the staff record and, when they already have a login, their tenant
// role (user_roles) and token claim. Never grants owner; only the owner grants
// admin; nobody changes their own role.
const body = z.object({ role: z.enum(ASSIGNABLE_ROLES) })

export const PATCH = withRoute({
  action: 'staff.write',
  body,
  audit: 'staff.role_changed',
  resourceType: 'staff',
}, async ({ ctx, params, body: b }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw notFound('Staff member not found')
  const staff = unwrap(await supabaseAdmin.from('staff').select('id, role, user_id')
    .eq('id', params.id).eq('tenant_id', ctx.tenantId).is('deleted_at', null).maybeSingle(), { required: true, what: 'Staff member not found' })

  if (staff.user_id && staff.user_id === ctx.userId) throw new RouteError(403, 'You cannot change your own access.', 'forbidden')
  if (staff.role === 'owner') throw new RouteError(403, "The owner's access cannot be changed here.", 'forbidden')
  if ((b.role === 'admin' || staff.role === 'admin') && ctx.role !== 'owner') throw new RouteError(403, 'Only the owner can give or remove admin access.', 'forbidden')
  if (staff.role === b.role) return { role: b.role }
  // Moving an accountant onto the team takes a seat.
  if (staff.role === 'accountant') await requireStaffSeat(ctx.tenantId)

  unwrap(await supabaseAdmin.from('staff').update({ role: b.role }).eq('id', staff.id).eq('tenant_id', ctx.tenantId))

  if (staff.user_id) {
    let { data: roleRow } = await supabaseAdmin.from('roles').select('id').eq('tenant_id', ctx.tenantId).eq('name', b.role).maybeSingle()
    if (!roleRow) {
      await seedDefaultRoles(ctx.tenantId)
      ;({ data: roleRow } = await supabaseAdmin.from('roles').select('id').eq('tenant_id', ctx.tenantId).eq('name', b.role).maybeSingle())
    }
    if (!roleRow) throw new RouteError(500, 'Could not find that role. Please try again.', 'internal')
    unwrap(await supabaseAdmin.from('user_roles').upsert({
      user_id: staff.user_id, tenant_id: ctx.tenantId, role_id: roleRow.id, assigned_by: ctx.userId,
    }, { onConflict: 'user_id, tenant_id' }))
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(staff.user_id as string)
    if (u?.user) {
      await supabaseAdmin.auth.admin.updateUserById(staff.user_id as string, {
        app_metadata: { ...(u.user.app_metadata ?? {}), role: b.role },
      })
    }
  }
  return { role: b.role }
})
