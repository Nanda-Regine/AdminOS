import { supabaseAdmin } from '@/lib/supabase/admin'
import { pushToUsers } from '@/lib/notifications/push'
import { notifyTenant } from '@/lib/notifications/notify'
import { writeAuditLog } from '@/lib/security/audit'

async function getActiveStaff(tenantId: string) {
  const { data } = await supabaseAdmin
    .from('staff')
    .select('*').is('deleted_at', null)
    .eq('tenant_id', tenantId)
  return data || []
}

async function getRecentWellnessScores(staffId: string, days: number) {
  const { data } = await supabaseAdmin
    .from('staff')
    .select('wellness_scores').is('deleted_at', null)
    .eq('id', staffId)
    .single()

  const scores = (data?.wellness_scores || []) as Array<{ score: number; date: string }>
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - days)

  return scores.filter((s) => new Date(s.date) >= cutoff)
}

async function alertManager(tenantId: string, staffId: string, type: string, value: number): Promise<void> {
  // Tell the owner, gently and without the scores (the trend is the signal).
  if (type === 'burnout_risk') {
    const { data: st } = await supabaseAdmin.from('staff').select('full_name').eq('id', staffId).eq('tenant_id', tenantId).maybeSingle()
    const first = String(st?.full_name ?? 'Someone').split(' ')[0]
    await notifyTenant(tenantId, {
      type: 'wellness.support',
      title: `${first} may be having a hard few weeks`,
      body: `Their recent check-ins have been low. A quiet, private conversation can help. Answers are not shown, only the trend.`,
      actionUrl: `/dashboard/staff/${staffId}`,
      dedupeKey: `wellness-support:${staffId}`,
      dedupeHours: 24 * 14,
    }).catch((e: Error) => console.error('[wellness] notify', e.message))
  }
  await supabaseAdmin.from('audit_log').insert({
    tenant_id: tenantId,
    actor: 'system',
    action: 'wellness.alert',
    resource_type: 'staff',
    resource_id: staffId,
    metadata: { type, value },
  })
}

/**
 * Weekly staff check-in (Dec 29 2026): a notification on the staff app (and web),
 * answered with one tap on /wellness (POST /api/me/wellness). Was a WhatsApp
 * message, which stopped when WhatsApp was switched off. Only staff with a login.
 */
export async function sendWellnessCheckIn(tenantId: string): Promise<{ staffCount: number; sent: number }> {
  const staff = await getActiveStaff(tenantId)
  const userIds = staff.map((m: { user_id?: string | null }) => m.user_id).filter((u): u is string => !!u)
  const res = userIds.length
    ? await pushToUsers(tenantId, userIds, { title: 'Quick check-in', body: 'How are you feeling this week? One tap to answer.', route: '/wellness' })
    : { sent: 0 }

  await writeAuditLog({
    tenantId,
    actor: 'system',
    action: 'wellness.checkin_sent',
    metadata: { staffCount: userIds.length, sent: res.sent },
  })
  return { staffCount: userIds.length, sent: res.sent }
}

/** Monday job: check-ins for businesses that switched them on (Settings). */
export async function runWellnessCheckIns(): Promise<{ tenants: number }> {
  const { data, error } = await supabaseAdmin.from('tenants').select('id, settings').eq('active', true).limit(5000)
  if (error) throw new Error(`tenants read: ${error.message}`)
  const on = (data ?? []).filter((t) => ((t.settings ?? {}) as Record<string, unknown>).wellness_checkins === true)
  for (const t of on) await sendWellnessCheckIn(t.id as string).catch((e: Error) => console.error('[wellness]', t.id, e.message))
  return { tenants: on.length }
}

export async function recordWellnessScore(
  tenantId: string,
  staffId: string,
  score: number
): Promise<void> {
  // Append new score to the JSONB array
  const { data: staffData } = await supabaseAdmin
    .from('staff')
    .select('wellness_scores, tenant_id').is('deleted_at', null)
    .eq('id', staffId)
    .single()

  const existing = (staffData?.wellness_scores || []) as Array<{ score: number; date: string }>
  // Capped: the array grew forever (the engine keeps 12; 60 ≈ a quarter of daily check-ins).
  const updated = [...existing, { score, date: new Date().toISOString() }].slice(-60)

  const { error: saveErr } = await supabaseAdmin
    .from('staff')
    .update({ wellness_scores: updated })
    .eq('id', staffId)
  // Was unchecked — when the burnout trigger errored, check-ins silently stopped saving.
  if (saveErr) console.error('[wellness] failed to save check-in', { staffId, code: saveErr.code })

  // Check burnout risk
  // Weekly check-ins: the last 3 answers within 4 weeks.
  const recentScores = (await getRecentWellnessScores(staffId, 28)).slice(-3)
  if (recentScores.length >= 3) {
    const avg = recentScores.reduce((a, b) => a + b.score, 0) / recentScores.length
    if (avg < 2.5) {
      await alertManager(tenantId, staffId, 'burnout_risk', avg)
    }
  }

  // Detect after-hours
  const hour = new Date().getHours()
  if (hour > 19 || hour < 7) {
    await supabaseAdmin
      .from('staff')
      .update({ after_hours_flag: true })
      .eq('id', staffId)
  }

  await writeAuditLog({
    tenantId,
    actor: staffId,
    action: 'wellness.score_recorded',
    resourceType: 'staff',
    resourceId: staffId,
    metadata: { score },
  })
}
