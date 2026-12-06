/**
 * OFX / QFX bank statement parser (the format most SA banks offer next to CSV).
 * Pure: no imports besides a type. Handles both OFX 1.x (SGML: tags that are
 * never closed) and OFX 2.x (XML) with one tolerant tag scanner, and returns the
 * same ParseResult as the CSV parser so the preview, de-duplication and
 * reconciliation flow is shared.
 *
 * As with the CSV reader, a line it cannot understand is counted in `skipped`
 * and shown to the owner; it is never guessed at. A statement that is not in
 * rands is refused, so a dollar account is never read as rands.
 */
import type { ParsedBankRow, ParseResult } from './parseStatement.ts'

export const looksLikeOfx = (text: string) => /<OFX[\s>]|OFXHEADER\s*:/i.test(text.slice(0, 4000))

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** First value of <TAG>value, in either flavour (stops at the next "<" or line end). */
function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}>([^<\r\n]*)`, 'i').exec(block)
  return m ? decode(m[1].trim()) : null
}

function ofxDate(raw: string | null): string | null {
  const m = raw ? /^(\d{4})(\d{2})(\d{2})/.exec(raw.trim()) : null
  if (!m) return null
  const [, y, mo, d] = m
  if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null
  return `${y}-${mo}-${d}`
}

function ofxAmount(raw: string | null): number | null {
  if (!raw) return null
  let s = raw.trim().replace(/\s/g, '')
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')   // 1,234.56
  else if (/^[+-]?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')           // 1234,56
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null
  return Math.round(Number(s) * 100) / 100
}

export function parseOfx(text: string): ParseResult {
  const warnings: string[] = []
  const body = text.replace(/^﻿/, '')

  const currency = tag(body, 'CURDEF')
  if (currency && currency.toUpperCase() !== 'ZAR') {
    return { rows: [], skipped: 0, warnings, error: `This statement is in ${currency.toUpperCase()}, not rands (ZAR), so it was not imported.` }
  }

  const blocks = body.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTTRNRS>|<\/STMTRS>/i)[0])
  if (blocks.length === 0) {
    return { rows: [], skipped: 0, warnings, error: 'No transactions were found in that file.' }
  }

  const rows: ParsedBankRow[] = []
  let skipped = 0
  for (const b of blocks) {
    const date = ofxDate(tag(b, 'DTPOSTED'))
    const amount = ofxAmount(tag(b, 'TRNAMT'))
    const name = tag(b, 'NAME') ?? ''
    const memo = tag(b, 'MEMO') ?? ''
    const description = (memo && memo !== name ? `${name} ${memo}` : name || memo).replace(/\s+/g, ' ').trim()
    if (!date || amount === null || amount === 0 || !description) { skipped++; continue }
    rows.push({ date, description, amount, balance: null })
  }

  if (rows.length === 0) return { rows, skipped, warnings, error: 'No transactions were found in that file.' }
  return { rows, skipped, warnings, error: null }
}
