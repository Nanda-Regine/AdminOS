/**
 * Monthly accountant pack (Dec 29 2026). Pure, no imports: tests load it.
 *
 * Most SME accountants keep the books in Sage or Xero, so AdminOS hands over one
 * ZIP a month they can import or post from: VAT201 working paper, sales/expense
 * journal, income statement, AR ageing, payroll journal, EMP201 totals and the
 * bank lines with their categories and invoice matches. Every CSV guards against
 * formula injection (a cell starting = + - @ is quoted with a leading ').
 */

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(',')
const r2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

export interface PackPayslip {
  gross_salary: number | string
  paye: number | string | null
  uif_employee: number | string | null
  uif_employer: number | string | null
  sdl: number | string | null
  net_pay: number | string
}

/**
 * The payroll journal for one month, balanced (debits = credits):
 *   Dr Salaries and wages (gross)        Cr PAYE payable (SARS)
 *   Dr UIF employer contribution         Cr UIF payable (employee + employer)
 *   Dr SDL expense                       Cr SDL payable
 *                                        Cr Net salaries payable
 * Anything else withheld (gross − PAYE − UIF employee − net) goes to
 * "Other payroll deductions payable" so the journal still balances.
 */
export function buildPayrollJournal(payslips: readonly PackPayslip[], periodLabel: string): { csv: string; balanced: boolean; totals: Record<string, number> } {
  const t = { gross: 0, paye: 0, uifEe: 0, uifEr: 0, sdl: 0, net: 0 }
  for (const p of payslips) {
    t.gross += num(p.gross_salary); t.paye += num(p.paye); t.uifEe += num(p.uif_employee)
    t.uifEr += num(p.uif_employer); t.sdl += num(p.sdl); t.net += num(p.net_pay)
  }
  const other = Math.round((t.gross - t.paye - t.uifEe - t.net) * 100) / 100
  const lines: [string, number, number][] = [
    ['Salaries and wages', t.gross, 0],
    ['UIF employer contribution', t.uifEr, 0],
    ['SDL expense', t.sdl, 0],
    ['PAYE payable (SARS)', 0, t.paye],
    ['UIF payable (SARS)', 0, t.uifEe + t.uifEr],
    ['SDL payable (SARS)', 0, t.sdl],
    ['Net salaries payable', 0, t.net],
  ]
  if (other > 0) lines.push(['Other payroll deductions payable', 0, other])
  if (other < 0) lines.push(['Payroll difference to review', -other, 0])
  const dr = lines.reduce((s, l) => s + l[1], 0)
  const cr = lines.reduce((s, l) => s + l[2], 0)
  const csv = [
    csvRow(['Payroll journal', periodLabel]),
    csvRow(['Employees paid', payslips.length]),
    '',
    csvRow(['Account', 'Debit (ZAR)', 'Credit (ZAR)']),
    ...lines.filter((l) => l[1] || l[2]).map((l) => csvRow([l[0], l[1] ? r2(l[1]) : '', l[2] ? r2(l[2]) : ''])),
    csvRow(['Total', r2(dr), r2(cr)]),
  ].join('\r\n')
  return { csv, balanced: Math.round(dr * 100) === Math.round(cr * 100), totals: { ...t, other } }
}

export interface PackBankLine {
  occurred_on: string
  description: string
  amount: number | string
  balance: number | string | null
  category: string | null
  match_status: string
  invoice_number?: string | null
}

export function buildBankCsv(lines: readonly PackBankLine[]): string {
  return [
    csvRow(['Date', 'Description', 'Money in (ZAR)', 'Money out (ZAR)', 'Balance (ZAR)', 'Category', 'Matched invoice', 'Status']),
    ...lines.map((l) => {
      const a = num(l.amount)
      return csvRow([l.occurred_on, l.description, a > 0 ? r2(a) : '', a < 0 ? r2(-a) : '',
        l.balance === null || l.balance === undefined ? '' : r2(num(l.balance)),
        l.category ?? 'Uncategorised', l.invoice_number ?? '', l.match_status])
    }),
  ].join('\r\n')
}

/** The month's first and last SAST calendar dates, inclusive. */
export function monthWindow(month: string): { from: string; to: string; label: string; year: number; m: number } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg', month: 'long', year: 'numeric' })
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, label, year: y, m }
}

export function packReadme(input: { business: string; label: string; files: string[]; notes: string[] }): string {
  return [
    `AdminOS accountant pack: ${input.business}, ${input.label}`,
    '',
    'Files:',
    ...input.files.map((f) => `- ${f}`),
    '',
    ...(input.notes.length ? ['Notes:', ...input.notes.map((n) => `- ${n}`), ''] : []),
    'Amounts are in South African rand. Dates are South African time.',
    'These are working papers produced from the records in AdminOS. Your accountant reviews them before filing with SARS.',
  ].join('\r\n')
}
