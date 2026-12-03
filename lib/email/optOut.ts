/**
 * Where an email objection is kept. Both live in tenants.settings (no migration):
 *  - email_opt_out_at  — the owner stopped AdminOS tips and trial reminders
 *  - email_opt_outs    — addresses that stopped this business's marketing email.
 * The list is the record even when no contact has that address; matching
 * contacts are also flagged, which stops Reach and sequences for that person.
 */

import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Unsubscribe } from '@/lib/email/unsubscribe'

type Settings = Record<string, unknown>

async function loadSettings(tenantId: string): Promise<Settings> {
  const { data, error } = await supabaseAdmin.from('tenants').select('settings').eq('id', tenantId).single()
  if (error) throw error
  return (data.settings ?? {}) as Settings
}

const list = (s: Settings) => (Array.isArray(s.email_opt_outs) ? (s.email_opt_outs as string[]) : [])
/** `_` and `%` are wildcards to ilike, and both are legal in an address. */
const exact = (email: string) => email.replace(/[\\%_]/g, '\\$&')

export async function recordEmailOptOut(u: Unsubscribe): Promise<void> {
  const settings = await loadSettings(u.tenantId)
  const now = new Date().toISOString()
  const next: Settings = u.kind === 'owner'
    ? { ...settings, email_opt_out_at: settings.email_opt_out_at ?? now }
    : { ...settings, email_opt_outs: [...new Set([...list(settings), u.email])] }
  const { error } = await supabaseAdmin.from('tenants').update({ settings: next }).eq('id', u.tenantId)
  if (error) throw error

  if (u.kind === 'contact') {
    const { error: contactError } = await supabaseAdmin.from('contacts')
      .update({ marketing_opt_out_at: now })
      .eq('tenant_id', u.tenantId)
      .ilike('email', exact(u.email))
      .is('marketing_opt_out_at', null)
      .is('deleted_at', null)
    if (contactError) throw contactError
  }
}

/** May this business send marketing email to this address? Fails closed. */
export async function emailOptedOut(tenantId: string, email: string): Promise<boolean> {
  const address = email.trim().toLowerCase()
  if (list(await loadSettings(tenantId)).includes(address)) return true
  const { data, error } = await supabaseAdmin.from('contacts')
    .select('id')
    .eq('tenant_id', tenantId)
    .ilike('email', exact(address))
    .not('marketing_opt_out_at', 'is', null)
    .is('deleted_at', null)
    .limit(1)
  if (error) throw error
  return Boolean(data?.length)
}
