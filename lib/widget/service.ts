/**
 * Website chat → the AdminOS Inbox (Dec 29 2026).
 *
 * Before: visitor messages went into social_messages, which no screen read, so the
 * business never saw them. Now each visitor session is an Inbox conversation
 * (channel 'website', contact_identifier 'web:<session>'): the owner sees it in
 * Inbox, replies there, and the widget polls the replies back. An AI first reply
 * runs through the event queue (never inside the visitor's request).
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { emitEvents } from '@/lib/events/emit'
import { notifyTenant } from '@/lib/notifications/notify'
import { getTenantAccess } from '@/lib/billing/access'
import { callClaudeAgent } from '@/lib/ai/callClaude'
import { sanitizeForAI } from '@/lib/security/sanitize'
import { detectLanguage } from '@/lib/ai/language'
import {
  shouldAiReply, wantsPerson, handoverMessage, buildWidgetSystemPrompt, cleanAiReply,
} from '@/lib/widget/aiReply'

export const WEBSITE_CHANNEL = 'website'
const identifierFor = (sessionId: string) => `web:${sessionId}`

function must<T>(res: { data: unknown; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  if (res.data === null || res.data === undefined) throw new Error(`${what}: no row`)
  return res.data as T
}

/** Store a visitor message in the Inbox and queue the follow-up (notify + AI reply). */
export async function recordVisitorMessage(input: { tenantId: string; sessionId: string; visitorName: string; text: string }) {
  const { tenantId, sessionId, visitorName, text } = input
  const identifier = identifierFor(sessionId)

  const existing = await supabaseAdmin.from('conversations')
    .select('id').eq('tenant_id', tenantId).eq('channel', WEBSITE_CHANNEL).eq('contact_identifier', identifier)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (existing.error) throw new Error(`conversation read: ${existing.error.message}`)

  let conversationId = existing.data?.id as string | undefined
  if (!conversationId) {
    const created = must<{ id: string }>(await supabaseAdmin.from('conversations').insert({
      tenant_id: tenantId, channel: WEBSITE_CHANNEL, contact_identifier: identifier,
      contact_name: visitorName, contact_type: 'unknown', status: 'open',
    }).select('id').single(), 'conversation insert')
    conversationId = created.id as string
  }

  const msg = must<{ id: string; created_at: string }>(await supabaseAdmin.from('messages').insert({
    tenant_id: tenantId, conversation_id: conversationId, role: 'user', content: text,
    channel: WEBSITE_CHANNEL, from_cache: false,
  }).select('id, created_at').single(), 'message insert')

  await supabaseAdmin.from('conversations')
    .update({ updated_at: new Date().toISOString(), status: 'open' })
    .eq('id', conversationId).eq('tenant_id', tenantId)

  await emitEvents([{
    name: 'adminos/widget.message',
    data: { tenant_id: tenantId, conversation_id: conversationId, message_id: msg.id },
    dedupeKey: `widget:${msg.id}`,
  }])
  return { conversationId, messageId: msg.id as string }
}

/** Replies (from the AI or a person) in this visitor's chat after the given message. */
export async function repliesAfter(tenantId: string, sessionId: string, afterId: string | null) {
  const conv = await supabaseAdmin.from('conversations')
    .select('id').eq('tenant_id', tenantId).eq('channel', WEBSITE_CHANNEL).eq('contact_identifier', identifierFor(sessionId))
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!conv.data) return []
  let since = '1970-01-01T00:00:00Z'
  if (afterId && /^[0-9a-f-]{36}$/i.test(afterId)) {
    const ref = await supabaseAdmin.from('messages').select('created_at')
      .eq('id', afterId).eq('tenant_id', tenantId).eq('conversation_id', conv.data.id).maybeSingle()
    if (ref.data?.created_at) since = ref.data.created_at as string
  }
  const { data } = await supabaseAdmin.from('messages')
    .select('id, content, created_at')
    .eq('tenant_id', tenantId).eq('conversation_id', conv.data.id).eq('role', 'assistant')
    .gt('created_at', since).order('created_at', { ascending: true }).limit(20)
  return (data ?? []).map((m) => ({ id: m.id as string, content: m.content as string, created_at: m.created_at as string }))
}

/** Event handler: tell the owner, and let the AI answer first when it may. */
export async function handleWidgetMessage(input: { tenantId: string; conversationId: string; messageId: string }) {
  const { tenantId, conversationId, messageId } = input
  const [tenantRes, msgRes, historyRes, access] = await Promise.all([
    supabaseAdmin.from('tenants').select('name, plan, settings').eq('id', tenantId).maybeSingle(),
    supabaseAdmin.from('messages').select('content').eq('id', messageId).eq('tenant_id', tenantId).maybeSingle(),
    supabaseAdmin.from('messages').select('role, content, sent_by, created_at')
      .eq('tenant_id', tenantId).eq('conversation_id', conversationId)
      .order('created_at', { ascending: false }).limit(20),
    getTenantAccess(tenantId),
  ])
  if (!tenantRes.data || !msgRes.data) return { status: 'gone' }
  if (historyRes.error) throw new Error(`history read: ${historyRes.error.message}`)

  const tenant = tenantRes.data
  const settings = (tenant.settings ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const text = String(msgRes.data.content ?? '')
  const history = (historyRes.data ?? []).slice().reverse()
  const replies = history.filter((m) => m.role === 'assistant')
  const state = {
    enabled: settings.widget_ai_reply !== false,
    lapsed: access.lapsed,
    personReplied: replies.some((m) => m.sent_by !== 'ai'),
    aiReplies: replies.filter((m) => m.sent_by === 'ai').length,
  }
  const language = detectLanguage(text)

  let reply: string | null = null
  let outcome: 'ai_replied' | 'handover' | 'waiting_for_person' = 'waiting_for_person'
  if (shouldAiReply(state)) {
    if (wantsPerson(text)) {
      reply = handoverMessage(language); outcome = 'handover'
    } else {
      const system = buildWidgetSystemPrompt({
        name: String(tenant.name ?? 'the business'),
        services: str(settings.services), hours: str(settings.business_hours), location: str(settings.location),
        faqs: str(settings.faqs), policies: str(settings.policies), tone: str(settings.tone),
      }, language)
      const transcript = history.slice(-10)
        .map((m) => `${m.role === 'user' ? 'Visitor' : 'Business'}: ${sanitizeForAI(String(m.content ?? '')).slice(0, 500)}`).join('\n')
      const raw = await callClaudeAgent(system, `Chat so far:\n${transcript}\n\nReply to the visitor's last message.`, 300,
        { tenantId, plan: access.plan, feature: 'widget_reply' })
      const clean = cleanAiReply(raw || '')
      if (clean) { reply = clean; outcome = 'ai_replied' }
    }
  }

  if (reply) {
    const ins = await supabaseAdmin.from('messages').insert({
      tenant_id: tenantId, conversation_id: conversationId, role: 'assistant', content: reply,
      channel: WEBSITE_CHANNEL, from_cache: false, sent_by: 'ai',
    })
    if (ins.error) throw new Error(`ai reply insert: ${ins.error.message}`)
  }

  const preview = text.length > 120 ? `${text.slice(0, 117)}...` : text
  await notifyTenant(tenantId, {
    type: 'inbox.website_chat',
    title: outcome === 'ai_replied' ? 'Website chat: AI answered a visitor' : 'Website chat: a visitor is waiting for you',
    body: outcome === 'ai_replied'
      ? `"${preview}" Check the answer or take over in Inbox.`
      : `"${preview}" Reply in Inbox; they see it on your website.`,
    actionUrl: `/dashboard/inbox?c=${conversationId}`,
    dedupeKey: `website-chat:${conversationId}:${outcome}`,
    dedupeHours: 1,
  }).catch((e: Error) => console.error('[widget] notify', e.message))

  return { status: outcome }
}
