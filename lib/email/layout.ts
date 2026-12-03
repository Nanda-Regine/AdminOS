/**
 * The one layout every AdminOS email uses. Takes plain text, returns HTML plus
 * the plain-text twin; all escaping happens here, so callers never pre-escape.
 *
 * Two senders: AdminOS itself (Nia on top) and a business writing to its own
 * customer (the business's name on top, "Sent with AdminOS" underneath, no
 * mascot — these are often formal documents).
 *
 * Tables and inline styles on purpose: that is what Gmail and Outlook render.
 * No imports — tests and scripts load this file directly.
 */

export const SITE_URL = 'https://www.adminos.co.za'
export const SUPPORT_EMAIL = 'support@adminos.co.za'
const COMPANY_LINE = 'Mirembe Muse (Pty) Ltd · East London, South Africa'

const PLUM = '#2A1633'
const ACTION = '#D6362B' // coral dark enough for white text
const CREAM = '#FFF7EF'
const MUTED = '#6B5A73'
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif"

export interface EmailContent {
  /** Hidden inbox preview line. */
  preheader: string
  heading?: string
  /** Paragraphs of plain text. Single newlines become line breaks. */
  paragraphs: string[]
  list?: string[]
  cta?: { label: string; url: string }
  /** Small print under the button. */
  note?: string
  /** Set on marketing mail only. */
  unsubscribeUrl?: string
  /** Business mail: who is writing. Omit for mail from AdminOS itself. */
  business?: { name: string; contactEmail?: string | null; address?: string | null }
  /** Where images load from. Only the in-app preview overrides it. */
  assetBase?: string
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

/** Only web and mail links, or a Supabase template variable, may become a href. */
function safeUrl(url: string): string {
  if (!/^(https:\/\/|mailto:|\{\{ \.)/.test(url)) throw new Error(`Unsafe email link: ${url}`)
  return escapeHtml(url)
}

const multiline = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>')

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const p = (inner: string, style = '') =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${PLUM};${style}">${inner}</p>`
  const small = (inner: string) =>
    `<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:${MUTED};">${inner}</p>`
  const link = (url: string, label: string) =>
    `<a href="${safeUrl(url)}" style="color:${MUTED};text-decoration:underline;">${escapeHtml(label)}</a>`

  const header = c.business
    ? `<p style="margin:0;font-size:20px;font-weight:700;color:${PLUM};">${escapeHtml(c.business.name)}</p>`
    : `<table role="presentation" cellpadding="0" cellspacing="0"><tr>` +
      `<td style="padding-right:12px;"><img src="${escapeHtml(c.assetBase ?? SITE_URL)}/icons/icon-192.png" width="48" height="48" alt="Nia" style="display:block;border:0;border-radius:12px;"></td>` +
      `<td style="font-size:22px;font-weight:700;color:${PLUM};">Admin<span style="color:${ACTION};">OS</span></td>` +
      `</tr></table>`

  const body = [
    c.heading ? `<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:${PLUM};">${escapeHtml(c.heading)}</h1>` : '',
    ...c.paragraphs.map((x) => p(multiline(x))),
    c.list?.length
      ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:16px;line-height:1.8;color:${PLUM};">${c.list.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
      : '',
    c.cta
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;"><tr><td style="background:${ACTION};border-radius:10px;">` +
        `<a href="${safeUrl(c.cta.url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(c.cta.label)}</a>` +
        `</td></tr></table>`
      : '',
    c.note ? p(multiline(c.note), `font-size:13px;color:${MUTED};`) : '',
  ].join('')

  const footer = c.business
    ? [
        small([c.business.name, c.business.address, c.business.contactEmail].filter(Boolean).map((x) => escapeHtml(x!)).join(' · ')),
        c.unsubscribeUrl ? small(link(c.unsubscribeUrl, `Stop these emails from ${c.business.name}`)) : '',
        small(`Sent with ${link(SITE_URL, 'AdminOS')}`),
      ].join('')
    : [
        small(`${escapeHtml(COMPANY_LINE)} · ${link(`mailto:${SUPPORT_EMAIL}`, SUPPORT_EMAIL)}`),
        c.unsubscribeUrl ? small(link(c.unsubscribeUrl, 'Unsubscribe from tips and reminders')) : '',
        small(`${link(`${SITE_URL}/privacy`, 'Privacy')} · ${link(`${SITE_URL}/terms`, 'Terms')}`),
      ].join('')

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${CREAM};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${FONT};">
<tr><td style="padding:0 4px 16px;">${header}</td></tr>
<tr><td style="background:#ffffff;border-radius:16px;border-top:4px solid ${ACTION};padding:28px 24px 12px;word-break:break-word;">${body}</td></tr>
<tr><td style="padding:16px 4px 0;">${footer}</td></tr>
</table>
</td></tr></table>
</body>
</html>
`

  const text = [
    c.business?.name ?? 'AdminOS',
    c.heading,
    ...c.paragraphs,
    c.list?.map((x) => `- ${x}`).join('\n'),
    c.cta ? `${c.cta.label}: ${c.cta.url}` : '',
    c.note,
    '--',
    c.business
      ? [c.business.name, c.business.address, c.business.contactEmail].filter(Boolean).join(' · ')
      : `${COMPANY_LINE} · ${SUPPORT_EMAIL}`,
    c.unsubscribeUrl ? `Unsubscribe: ${c.unsubscribeUrl}` : '',
    c.business ? `Sent with AdminOS: ${SITE_URL}` : '',
  ].filter(Boolean).join('\n\n')

  return { html, text }
}

/**
 * The From header for a business writing through AdminOS: their name, our
 * verified address. Quotes, brackets and line breaks are stripped so a business
 * name cannot forge a second address or header.
 */
export function businessFrom(businessName: string, configuredFrom: string): string {
  const address = /<([^<>]+)>/.exec(configuredFrom)?.[1] ?? configuredFrom.trim()
  const name = businessName.replace(/[\u0000-\u001f\u007f"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return name ? `"${name} via AdminOS" <${address}>` : configuredFrom
}
