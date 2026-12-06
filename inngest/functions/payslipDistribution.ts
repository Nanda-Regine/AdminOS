import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/send'
import { renderEmail } from '@/lib/email/layout'
import { notifyTenant } from '@/lib/notifications/notify'

type Outcome = { staff: string; result: 'sent' | 'no_email' | 'failed'; reason?: string }

// Triggered when the owner distributes a finalised payroll run
// (app/api/payroll/[id]/distribute). Emails each employee a link to their
// own payslip, then tells the owner exactly who did and didn't get one.
//
// Fixed 2026-10-05:
// - The link pointed at a login-only route (0 of 12 live staff have a login)
//   that also 404'd on non-existent columns. It is now the payslip's
//   expiring view token (app/api/payslips/view/[token]).
// - `distributed++` ran inside step.run, whose body is skipped on Inngest
//   replays — so the count was wrong. Each step now returns its outcome.
// - Failures were swallowed by an empty catch. They are now returned and
//   reported to the owner, so nobody silently goes without a payslip.
// - 5 Dec 2026: WhatsApp dropped. Payslips go by email; staff with no email
//   address show up in the owner's "not delivered" list.
export const payslipDistributionFunction = inngest.createFunction(
  { id: 'payslip-distribution', retries: 2, triggers: [{ event: 'adminos/payroll.run.approved' }] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ({ event, step }: any) => {
    const { tenant_id, payroll_run_id } = event.data as { tenant_id: string; payroll_run_id: string }

    const ctx = await step.run('load', async () => {
      const [{ data: payslips }, { data: tenant }, { data: run }] = await Promise.all([
        supabaseAdmin
          .from('payslips')
          .select('id, net_pay, view_token, staff:staff(full_name, email)')
          .eq('payroll_run_id', payroll_run_id)
          .eq('tenant_id', tenant_id)
          .is('deleted_at', null),
        supabaseAdmin.from('tenants').select('name, settings').eq('id', tenant_id).single(),
        supabaseAdmin.from('payroll_runs').select('period_month, period_year').is('deleted_at', null).eq('id', payroll_run_id).eq('tenant_id', tenant_id).single(),
      ])
      return {
        payslips: (payslips ?? []).map((p) => {
          const staff = p.staff as unknown as { full_name?: string; email?: string } | null
          return { id: p.id, net_pay: Number(p.net_pay ?? 0), token: p.view_token as string | null, name: staff?.full_name ?? 'Employee', email: staff?.email ?? null }
        }),
        tenantName: ((tenant?.settings as Record<string, string | undefined> | null)?.trading_name) || tenant?.name || 'your employer',
        contactEmail: ((tenant?.settings as Record<string, string | undefined> | null)?.contact_email) || ((tenant?.settings as Record<string, string | undefined> | null)?.owner_email),
        period: run ? new Date(run.period_year, run.period_month - 1, 1).toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'long', year: 'numeric' }) : '',
      }
    })

    if (!ctx.payslips.length) return { sent: 0, total: 0 }

    const outcomes: Outcome[] = []
    for (const p of ctx.payslips) {
      const outcome: Outcome = await step.run(`send-payslip-${p.id}`, async () => {
        if (!p.email) return { staff: p.name, result: 'no_email' as const }
        if (!p.token) return { staff: p.name, result: 'failed' as const, reason: 'no view link — recalculate payroll' }
        const url = `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://adminos.co.za'}/api/payslips/view/${p.token}`
        const netPay = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(p.net_pay)
        try {
          const subject = `Your ${ctx.period} payslip from ${ctx.tenantName}`
          const mail = renderEmail({
            preheader: `Net pay ${netPay}`,
            heading: `Your ${ctx.period} payslip`,
            paragraphs: [`Hi ${p.name}, your payslip is ready.`, `Net pay: ${netPay}`],
            cta: { label: 'View my payslip', url },
            note: 'This link is private to you and works for 60 days.',
            business: { name: ctx.tenantName, contactEmail: ctx.contactEmail },
          })
          await sendEmail({ to: p.email, subject, ...mail, fromName: ctx.tenantName, replyTo: ctx.contactEmail })
        } catch (e) {
          return { staff: p.name, result: 'failed' as const, reason: e instanceof Error ? e.message.slice(0, 120) : 'send failed' }
        }
        await supabaseAdmin
          .from('payslips')
          .update({ sent_at: new Date().toISOString(), delivered_at: new Date().toISOString(), delivery_method: 'email' })
          .eq('id', p.id)
          .eq('tenant_id', tenant_id)
        return { staff: p.name, result: 'sent' as const }
      })
      outcomes.push(outcome)
    }

    const sent = outcomes.filter((o) => o.result === 'sent').length
    const missed = outcomes.filter((o) => o.result !== 'sent')

    await step.run('notify-owner', async () => {
      const names = missed.slice(0, 8).map((o) => o.staff).join(', ') + (missed.length > 8 ? ` and ${missed.length - 8} more` : '')
      await notifyTenant(tenant_id, {
        type: missed.length ? 'payroll.distribution_incomplete' : 'payroll.distributed',
        title: missed.length ? `Payslips: ${sent} sent, ${missed.length} not delivered` : `All ${sent} payslips sent`,
        body: missed.length
          ? `Not delivered to ${names}. Open Payroll to download their payslips and share them directly.`
          : `Every employee has their ${ctx.period} payslip by email.`,
        actionUrl: '/dashboard/payroll',
        dedupeKey: `payslips-${payroll_run_id}`,
      })
    })

    return { sent, total: ctx.payslips.length, missed }
  }
)
