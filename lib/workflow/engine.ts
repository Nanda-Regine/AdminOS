import { supabaseAdmin } from '@/lib/supabase/admin'
import { callClaudeWithCache, classifyIntent, classifySentiment } from '@/lib/ai/callClaude'
import { checkFAQCache, setFAQCache, incrementTenantCounter } from '@/lib/cache/faqCache'
import { sendAsTenant } from '@/lib/whatsapp/tenantSender'
import { writeAuditLog } from '@/lib/security/audit'
import { upsertContact } from '@/lib/contacts/upsert'
import { notifyTenant } from '@/lib/notifications/notify'
import { Tenant, Message, WellnessScore } from '@/types/database'
import { sastDate } from '@/lib/time/sast'
import { getTenantAccess } from '@/lib/billing/access'
import { tenantHasAddon } from '@/lib/billing/addons'
import { replyLanguage } from '@/lib/billing/accessLogic'

interface WorkflowContext {
  tenant: Tenant
  from?: string
  text?: string
  mediaUrl?: string | null
  conversationHistory?: Message[]
  [key: string]: unknown
}

interface WorkflowResult {
  response?: string
  intent?: string
  escalated?: boolean
  error?: string
}

type WorkflowStep = (ctx: WorkflowContext, result: WorkflowResult) => Promise<void>

// Plan conversation limits (monthly). Canonical plan names (with legacy aliases),
// matching lib/billing/usage.ts and the landing page. Previously keyed only by
// legacy names, so real plans (solo/grow/operate/scale) hit the ?? default.
const PLAN_LIMITS: Record<string, number> = {
  trial:       50,
  solo:        100,      starter:     100,
  grow:        500,      growth:      500,
  operate:     2000,     business:    2000,
  scale:       Infinity, enterprise:  Infinity,
  partner:     Infinity, white_label: Infinity,
}

// Wrap any step in a timeout so a single slow step can't stall the whole flow
function withTimeout<T>(promise: Promise<T>, ms: number, stepName: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Step timeout: ${stepName} exceeded ${ms}ms`)), ms)
    ),
  ])
}

// Detect message language from common South African language markers
function detectLanguage(text: string): string {
  const lower = text.toLowerCase()
  const zuluMarkers    = ['sawubona', 'ngiyabonga', 'yebo', 'siyabonga', 'ngicela', 'ngiyaxolisa', 'hamba kahle', 'unjani']
  const xhosaMarkers   = ['molo', 'enkosi', 'ndiyavuya', 'uxolo', 'ndiyaxolisa', 'ewe hayi']
  const afrikaansWords = ['dankie', 'asseblief', 'totsiens', 'baie dankie', 'goeiedag', 'hoe gaan', 'goeiemôre', 'jammer', 'môre']

  if (zuluMarkers.some((w)    => lower.includes(w))) return 'Zulu'
  if (xhosaMarkers.some((w)   => lower.includes(w))) return 'Xhosa'
  if (afrikaansWords.some((w) => lower.includes(w))) return 'Afrikaans'
  return 'English'
}

// Extract a wellness score (1-5) from a WhatsApp reply
function extractWellnessScore(text: string): number | null {
  const trimmed = text.trim()
  // Most common case: bare digit "3" or "3/5" or "3 out of 5"
  const direct = trimmed.match(/^([1-5])(?:\/5| out of 5)?[.!]?$/)
  if (direct) return parseInt(direct[1])
  // Context pattern: "feeling 4", "score: 2", "i'd say 3", "I'm a 4"
  const ctx = trimmed.match(/(?:feeling|score|rate|i(?:'m| am| would say) (?:a |about )?)\s*:?\s*([1-5])/i)
  if (ctx) return parseInt(ctx[1])
  return null
}

const steps = {
  async loadTenantContext(ctx: WorkflowContext): Promise<void> {
    if (!ctx.tenant.system_prompt_cache || !ctx.tenant.prompt_cached_at) return
    const cachedAt  = new Date(ctx.tenant.prompt_cached_at)
    const ageHours  = (Date.now() - cachedAt.getTime()) / 1000 / 3600
    if (ageHours > 24) {
      const { buildCachedSystemPrompt } = await import('@/lib/ai/buildSystemPrompt')
      const prompt = await buildCachedSystemPrompt(ctx.tenant)
      await supabaseAdmin
        .from('tenants')
        .update({ system_prompt_cache: prompt, prompt_cached_at: new Date().toISOString() })
        .eq('id', ctx.tenant.id)
      ctx.tenant.system_prompt_cache = prompt
    }
  },

  async classifyIntent(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (!ctx.text) return
    // Detect language + intent + sentiment in parallel — no extra latency cost
    const [intent, sentiment, language] = await Promise.all([
      classifyIntent(ctx.text, ctx.tenant.system_prompt_cache || '', { tenantId: ctx.tenant.id, plan: ctx.tenant.plan ?? 'trial' }),
      classifySentiment(ctx.text, { tenantId: ctx.tenant.id, plan: ctx.tenant.plan ?? 'trial' }),
      Promise.resolve(detectLanguage(ctx.text)),
    ])
    result.intent = intent
    ;(ctx as Record<string, unknown>).sentiment = sentiment
    ;(ctx as Record<string, unknown>).language  = language
  },

  async checkFAQCache(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (!ctx.text) return
    const cached = await checkFAQCache(ctx.tenant.id, ctx.text)
    if (cached) {
      result.response = cached
      ;(ctx as Record<string, unknown>).fromCache = true
    }
  },

  // Gate the AI call behind plan quota — fail gracefully if over limit
  async checkPlanLimits(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (result.response) return // FAQ cache already answered — no AI call needed, don't count it

    // A business whose trial or plan has ended gets no AI replies (audit 2026-12-29:
    // lapsed tenants kept full AI use, at our cost). The customer gets a neutral
    // holding reply, the message still lands in the inbox, the owner is told once a day.
    const access = await getTenantAccess(ctx.tenant.id)
    if (access.lapsed) {
      result.response = `Thanks for your message! A member of our team will reply to you shortly.`
      ;(ctx as Record<string, unknown>).overLimit = true
      await notifyTenant(ctx.tenant.id, {
        type: 'billing.lapsed_ai_paused',
        title: 'AI replies are paused',
        body: 'Your AdminOS plan has ended, so customers get a holding reply instead of an AI answer. Their messages are in your Inbox. Choose a plan in Settings, Billing to switch AI replies back on.',
        actionUrl: '/dashboard/settings/billing',
        dedupeKey: `lapsed-ai-${ctx.tenant.id}-${sastDate()}`,
      }).catch(() => undefined)
      return
    }
    ;(ctx as Record<string, unknown>).hasLanguages = await tenantHasAddon(ctx.tenant.id, 'languages').catch(() => true)

    const plan  = access.plan
    const limit = PLAN_LIMITS[plan] ?? 500
    if (limit === Infinity) return

    const count = await incrementTenantCounter(ctx.tenant.id, 'conversations')
    if (count > limit) {
      result.response = `Thank you for your message! We're currently at capacity for this month. A team member will follow up with you directly as soon as possible.`
      ;(ctx as Record<string, unknown>).overLimit = true
    }
  },

  async generateResponse(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (result.response) return // already answered (cache or over-limit)
    if (!ctx.text) return

    // Prepend language instruction when the detected language isn't English.
    // isiZulu, isiXhosa and the rest are the Languages add-on (bundled from Grow);
    // without it the AI answers in English (or Afrikaans). Audit 2026-12-29: the
    // add-on was sold at R99 but every business got every language.
    const hasLanguages  = (ctx as Record<string, unknown>).hasLanguages !== false
    const language      = replyLanguage((ctx as Record<string, unknown>).language as string, hasLanguages)
    const textToProcess = language && language !== 'English'
      ? `[Please respond in ${language}]\n${ctx.text}`
      : ctx.text

    const aiResult = await callClaudeWithCache(
      ctx.tenant,
      textToProcess,
      ctx.conversationHistory || []
    )

    // Budget exhausted: the old code sent the CUSTOMER the owner-facing "your
    // daily AI usage limit… upgrade your plan" text, then cached it as the FAQ
    // answer so it kept being sent after the budget reset. The customer now
    // gets a neutral holding reply; the owner gets the alert.
    if (aiResult.budgetExceeded) {
      result.response = `Thanks for your message! A member of our team will reply to you shortly.`
      result.escalated = true
      await notifyTenant(ctx.tenant.id, {
        type: 'ai_budget_reached',
        title: 'AI replies paused for today',
        body: 'Your daily AI limit was reached, so customers are getting a holding reply and need a human answer. It resets at midnight — or upgrade your plan for a higher limit.',
        actionUrl: '/dashboard/inbox',
        dedupeKey: `ai-budget-${sastDate()}`,
        whatsapp: true,
      })
      return
    }

    result.response = aiResult.text
    ;(ctx as Record<string, unknown>).tokens         = aiResult.tokens
    ;(ctx as Record<string, unknown>).fromCache      = aiResult.fromCache
    ;(ctx as Record<string, unknown>).cacheReadTokens = aiResult.cacheReadTokens

    // Cache short FAQ-style responses for future identical questions
    if (aiResult.text && ctx.text.length < 150 && aiResult.text.length < 300) {
      await setFAQCache(ctx.tenant.id, ctx.text, aiResult.text)
    }
  },

  async sendWhatsApp(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (!result.response || !ctx.from) return
    // Reply from the number the customer wrote to (the business's own).
    await sendAsTenant(ctx.tenant.id, ctx.from, result.response, ctx.phoneNumberId as string | undefined)
  },

  async logToAudit(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    await writeAuditLog({
      tenantId: ctx.tenant.id,
      actor:    'ai_agent',
      action:   'whatsapp.inbound.processed',
      metadata: {
        from:           ctx.from,
        intent:         result.intent,
        language:       (ctx as Record<string, unknown>).language,
        fromCache:      (ctx as Record<string, unknown>).fromCache,
        tokens:         (ctx as Record<string, unknown>).tokens,
        cacheReadTokens:(ctx as Record<string, unknown>).cacheReadTokens,
        escalated:      result.escalated,
        overLimit:      (ctx as Record<string, unknown>).overLimit,
      },
    })
  },

  async updateDashboard(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (!ctx.from || !ctx.text) return

    let conversationId: string
    const { data: existingConv } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('tenant_id', ctx.tenant.id)
      .eq('contact_identifier', ctx.from)
      .eq('status', 'open')
      .maybeSingle()

    const sentiment = (ctx as Record<string, unknown>).sentiment as string | undefined

    // Upsert contact record from inbound message (phone = from, wa_id = from)
    let contactId: string | undefined
    try {
      contactId = await upsertContact({
        tenantId:    ctx.tenant.id,
        phone:       ctx.from,
        fullName:    (ctx as Record<string, unknown>).contactName as string | null ?? null,
        waId:        ctx.from,
        source:      'whatsapp',
        // Messaging a business doesn't make someone its customer — and under
        // POPIA s69(3) only a customer (details from a sale) may be marketed
        // to without consent. The owner reclassifies once they buy.
        contactType: 'unknown',
      })
    } catch {
      // Non-fatal — continue without contact link
    }

    if (existingConv) {
      conversationId = existingConv.id
      await supabaseAdmin
        .from('conversations')
        .update({
          updated_at: new Date().toISOString(),
          intent:     result.intent,
          sentiment:  sentiment || undefined,
          ...(contactId ? { contact_id: contactId } : {}),
        })
        .eq('id', conversationId)
    } else {
      const { data: newConv } = await supabaseAdmin
        .from('conversations')
        .insert({
          tenant_id:          ctx.tenant.id,
          channel:            'whatsapp',
          contact_identifier: ctx.from,
          contact_id:         contactId ?? null,
          contact_type:       'unknown',
          status:             'open',
          intent:             result.intent,
          sentiment:          sentiment || null,
        })
        .select('id')
        .single()
      conversationId = newConv!.id
    }

    // Store both sides of the exchange in one batch insert
    await supabaseAdmin.from('messages').insert([
      {
        tenant_id:       ctx.tenant.id,
        conversation_id: conversationId,
        role:            'user',
        content:         ctx.text,
        channel:         'whatsapp',
        tokens_used:     null,
        from_cache:      false,
      },
      {
        tenant_id:       ctx.tenant.id,
        conversation_id: conversationId,
        role:            'assistant',
        content:         result.response || '',
        channel:         'whatsapp',
        tokens_used:     (ctx as Record<string, unknown>).tokens as number | null,
        from_cache:      (ctx as Record<string, unknown>).fromCache as boolean || false,
      },
    ])
  },

  // Record wellness check-in scores and send a support message for low scores
  async recordWellness(ctx: WorkflowContext, result: WorkflowResult): Promise<void> {
    if (result.intent !== 'wellness_checkin' || !ctx.from || !ctx.text) return

    const score = extractWellnessScore(ctx.text)
    if (score === null) return

    const { data: staff } = await supabaseAdmin
      .from('staff')
      .select('id, full_name, wellness_scores').is('deleted_at', null)
      .eq('tenant_id', ctx.tenant.id)
      .eq('phone', ctx.from)
      .maybeSingle()

    if (!staff) return

    const newEntry: WellnessScore       = { score, date: sastDate() }
    const history: WellnessScore[]      = Array.isArray(staff.wellness_scores) ? staff.wellness_scores : []
    const updatedScores: WellnessScore[] = [...history.slice(-11), newEntry]

    const { error: saveErr } = await supabaseAdmin
      .from('staff')
      .update({ wellness_scores: updatedScores })
      .eq('id', staff.id)
      .eq('tenant_id', ctx.tenant.id)
    // Was unchecked — when the burnout trigger errored, check-ins silently stopped saving.
    if (saveErr) console.error('[wellness] failed to save check-in', { staffId: staff.id, code: saveErr.code })

    // If the score is critically low, send a warm follow-up immediately
    if (score <= 2) {
      const firstName = staff.full_name?.split(' ')[0] || 'there'
      await sendAsTenant(ctx.tenant.id, ctx.from,
        `Hi ${firstName}, thank you for being honest. Your wellbeing matters to us deeply. A manager will check in with you today. You don't have to face this alone. 💚`,
      )
    }
  },
}

// Meta's webhook identifies the receiving line by its phone-number ID
// (metadata.phone_number_id, a long numeric id). That is stored in
// tenants.meta_phone_number_id — the same id outbound sends use. This matched
// tenants.whatsapp_number, the business's display phone ("+27…"), which can
// never equal a Meta id: no inbound message ever reached a tenant.
async function getTenantByWhatsAppNumber(phoneNumberId: string): Promise<Tenant | null> {
  if (!phoneNumberId) return null
  const { data } = await supabaseAdmin
    .from('tenants')
    .select('*')
    .eq('meta_phone_number_id', phoneNumberId)
    .eq('active', true)
    .maybeSingle()
  return data
}

async function getConversationHistory(tenantId: string, from: string): Promise<Message[]> {
  const { data: conv } = await supabaseAdmin
    .from('conversations')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('contact_identifier', from)
    .eq('status', 'open')
    .maybeSingle()

  if (!conv) return []

  const { data } = await supabaseAdmin
    .from('messages')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('conversation_id', conv.id)
    .order('created_at', { ascending: false })
    .limit(10)
  return (data || []).reverse()
}

const STEP_TIMEOUTS: Record<string, number> = {
  loadTenantContext: 5_000,
  classifyIntent:    8_000,
  checkFAQCache:     2_000,
  checkPlanLimits:   3_000,
  generateResponse: 20_000, // Claude call — longest allowed
  sendWhatsApp:      5_000,
  logToAudit:        3_000,
  updateDashboard:   5_000,
  recordWellness:    6_000, // DB write + possible WhatsApp follow-up
}

class AdminWorkflowEngine {
  private flows: Record<string, WorkflowStep[]> = {
    'whatsapp.inbound': [
      steps.loadTenantContext,
      steps.classifyIntent,
      steps.checkFAQCache,
      steps.checkPlanLimits,   // enforce quota before AI call
      steps.generateResponse,
      steps.sendWhatsApp,
      steps.logToAudit,
      steps.updateDashboard,
      steps.recordWellness,    // close the wellness loop last
    ],
  }

  async run(flowName: string, ctx: WorkflowContext): Promise<WorkflowResult> {
    const flow = this.flows[flowName]
    if (!flow) throw new Error(`Unknown flow: ${flowName}`)

    const result: WorkflowResult = {}

    for (const step of flow) {
      const stepName  = step.name
      const timeoutMs = STEP_TIMEOUTS[stepName] || 10_000

      try {
        await withTimeout(step(ctx, result), timeoutMs, stepName)
      } catch (err) {
        console.error(`[WorkflowEngine] Step "${stepName}" failed in ${flowName}:`, err)
        if (!result.response) {
          result.escalated = true
          result.response  = "I'm unable to help right now. A team member will be in touch shortly."
        }
        if (stepName === 'generateResponse' || stepName === 'classifyIntent') {
          await steps.logToAudit(ctx, { ...result, error: String(err) }).catch(() => {})
          break
        }
      }
    }

    return result
  }
}

export const workflowEngine = new AdminWorkflowEngine()
export { getTenantByWhatsAppNumber, getConversationHistory }
