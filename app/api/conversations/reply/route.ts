import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendAsTenant } from '@/lib/whatsapp/tenantSender'
import { withRoute, unwrap, RouteError } from '@/lib/api/withRoute'
import { messageCustomer } from '@/lib/messaging/customer'

const bodySchema = z.object({
  conversationId: z.string().uuid(),
  message: z.string().trim().min(1).max(4000),
  channel: z.enum(['whatsapp', 'email', 'dashboard', 'website']).optional(),
  /** Ignored — kept so older clients still validate. See below. */
  contactIdentifier: z.string().optional(),
})

// POST /api/conversations/reply — a person answers a customer conversation.
//
// Fixed 2026-10-05:
//  - no permission check: any login (incl. a staff-app cleaner) could message
//    the business's customers as the business. Now communications.reply.
//  - the recipient came from the request body (`contactIdentifier`), so any
//    member could WhatsApp any number on the business's account. The
//    recipient is now always the conversation's own contact.
//  - a WhatsApp failure threw a raw 500 *after* nothing was stored, and the
//    inbox cleared the reply box anyway. Now a clear 502 and nothing stored.
export const POST = withRoute({
  action: 'communications.reply',
  body: bodySchema,
  audit: 'conversation.manual_reply',
  resourceType: 'conversation',
  rateLimit: 'whatsapp',
}, async ({ ctx, body }) => {
  const conv = unwrap(await supabaseAdmin
    .from('conversations')
    .select('id, channel, contact_identifier')
    .eq('id', body.conversationId)
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle(), { required: true, what: 'Conversation not found' })

  const channel = (conv.channel as string | null) ?? body.channel ?? 'dashboard'
  if (channel === 'whatsapp') {
    if (!conv.contact_identifier) throw new RouteError(400, 'This conversation has no WhatsApp number to reply to.', 'no_recipient')
    try {
      await sendAsTenant(ctx.tenantId, conv.contact_identifier as string, body.message)
    } catch (e) {
      console.error('[conversations/reply] WhatsApp send failed', e)
      throw new RouteError(502, 'WhatsApp did not accept this message. If the customer last wrote more than 24 hours ago, WhatsApp only allows approved templates.', 'send_failed')
    }
  } else if (channel === 'website') {
    // Nothing to send: the visitor's chat widget polls this conversation's replies.
    // A person replying here also stops the AI from answering this chat again.
  } else if (channel === 'email') {
    // Dec 29 2026: replies go by email as the business (was a 501).
    const to = String(conv.contact_identifier ?? '').trim()
    if (!to.includes('@')) throw new RouteError(400, 'This conversation has no email address to reply to.', 'no_recipient')
    const { data: t } = await supabaseAdmin.from('tenants').select('name').eq('id', ctx.tenantId).maybeSingle()
    const sent = await messageCustomer({ tenantId: ctx.tenantId, email: to, subject: `Re: your message to ${t?.name ?? 'us'}`, body: body.message })
    if (!sent.sent) {
      console.error('[conversations/reply] email send failed', sent.reason)
      throw new RouteError(502, 'The email could not be sent. Please try again in a minute.', 'send_failed')
    }
  }

  const now = new Date().toISOString()
  const msg = unwrap(await supabaseAdmin.from('messages').insert({
    tenant_id: ctx.tenantId,
    conversation_id: conv.id,
    role: 'assistant',
    content: body.message,
    channel,
    from_cache: false,
    sent_by: 'person',
  }).select('id, role, content, channel, created_at').single(), { required: true })

  unwrap(await supabaseAdmin
    .from('conversations')
    .update({ updated_at: now })
    .eq('id', conv.id)
    .eq('tenant_id', ctx.tenantId))

  return { id: conv.id, message: msg }
})
