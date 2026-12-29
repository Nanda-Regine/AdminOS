import { csvRow } from '../money/accountantPack.ts'

/**
 * Payroll year end (EMP501) working papers. Pure functions, tested in
 * tests/payrollYearEnd.test.ts.
 *
 * What this is: the reconciliation an accountant does before the EMP501 is
 * filed (the monthly EMP201 totals against the sum of every employee's year),
 * plus each employee's year totals laid out by IRP5 source code. What it is
 * NOT: an e@syFile import file or a filed return. Codes and totals must be
 * checked by the employer or their accountant against the current SARS BRS.
 */

export interface YeRun { id: string; period_month: number; period_year: number; status: string; total_gross: number | null; total_paye: number | null; total_uif_employee: number | null; total_uif_employer: number | null; total_sdl: number | null }
export interface YeSlip { payroll_run_id: string; staff_id: string; gross_salary: number | null; paye: number | null; uif_employee: number | null; uif_employer: number | null; sdl: number | null; pension_deduction: number | null }
export interface YeStaff { id: string; full_name: string; employee_number: string | null; id_number: string | null; start_date: string | null }

const n = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100
const money = (v: number) => n(v).toFixed(2)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** SA tax year ending February `yearEnding`: March (yearEnding - 1) to February yearEnding. */
export function taxYearMonths(yearEnding: number): { month: number; year: number }[] {
  const out: { month: number; year: number }[] = []
  for (let i = 0; i < 12; i++) {
    const m = ((2 + i) % 12) + 1 // 3..12, 1, 2
    out.push({ month: m, year: m >= 3 ? yearEnding - 1 : yearEnding })
  }
  return out
}

/** The tax year that ends in the February on or after `date`. */
export function currentTaxYearEnding(date: Date): number {
  const y = date.getUTCFullYear()
  return date.getUTCMonth() >= 2 ? y + 1 : y
}

/** Last 4 characters only: the full ID number stays in the staff record. */
export function maskId(id: string | null): string {
  const s = String(id ?? '').replace(/\s/g, '')
  return s.length >= 4 ? `*********${s.slice(-4)}` : ''
}

const COUNTED = new Set(['finalised', 'paid'])

export interface Emp501Result { csv: string; balanced: boolean; monthsMissing: string[]; differences: number }

/** EMP201 (run totals) per month against the sum of that month's payslips. */
export function buildEmp501Recon(runs: YeRun[], slips: YeSlip[], yearEnding: number): Emp501Result {
  const lines = [
    csvRow([`EMP501 reconciliation working paper, tax year 1 March ${yearEnding - 1} to end February ${yearEnding}`]),
    csvRow(['Compare with what was declared and paid on each EMP201. Not a filed return.']),
    '',
    csvRow(['Month', 'Run status', 'Gross (run)', 'Gross (payslips)', 'PAYE (run)', 'PAYE (payslips)', 'UIF (run)', 'UIF (payslips)', 'SDL (run)', 'SDL (payslips)', 'Difference']),
  ]
  const tot = { g: 0, gs: 0, p: 0, ps: 0, u: 0, us: 0, s: 0, ss: 0 }
  const missing: string[] = []
  let differences = 0
  for (const { month, year } of taxYearMonths(yearEnding)) {
    const label = `${MONTHS[month - 1]} ${year}`
    const run = runs.find((r) => r.period_month === month && r.period_year === year && COUNTED.has(r.status))
    if (!run) { missing.push(label); lines.push(csvRow([label, 'no finalised run', '', '', '', '', '', '', '', '', ''])); continue }
    const rs = slips.filter((s) => s.payroll_run_id === run.id)
    const sum = (k: keyof YeSlip) => n(rs.reduce((a, s) => a + n(s[k]), 0))
    const row = {
      g: n(run.total_gross), gs: sum('gross_salary'),
      p: n(run.total_paye), ps: sum('paye'),
      u: n(n(run.total_uif_employee) + n(run.total_uif_employer)), us: n(sum('uif_employee') + sum('uif_employer')),
      s: n(run.total_sdl), ss: sum('sdl'),
    }
    const diff = n(Math.abs(row.g - row.gs) + Math.abs(row.p - row.ps) + Math.abs(row.u - row.us) + Math.abs(row.s - row.ss))
    if (diff > 0.01) differences++
    for (const k of Object.keys(tot) as (keyof typeof tot)[]) tot[k] = n(tot[k] + row[k])
    lines.push(csvRow([label, run.status, money(row.g), money(row.gs), money(row.p), money(row.ps), money(row.u), money(row.us), money(row.s), money(row.ss), diff > 0.01 ? money(diff) : '']))
  }
  lines.push(csvRow(['Year total', '', money(tot.g), money(tot.gs), money(tot.p), money(tot.ps), money(tot.u), money(tot.us), money(tot.s), money(tot.ss), '']))
  return { csv: lines.join('\r\n'), balanced: differences === 0, monthsMissing: missing, differences }
}

/** Each employee's year by IRP5 source code (check codes against the current SARS BRS). */
export function buildIrp5Data(runs: YeRun[], slips: YeSlip[], staff: YeStaff[], yearEnding: number): { csv: string; employees: number } {
  const counted = new Set(runs.filter((r) => COUNTED.has(r.status) && taxYearMonths(yearEnding).some((m) => m.month === r.period_month && m.year === r.period_year)).map((r) => r.id))
  const per = new Map<string, { gross: number; paye: number; uif: number; sdl: number; pension: number; months: number }>()
  for (const s of slips) {
    if (!counted.has(s.payroll_run_id)) continue
    const t = per.get(s.staff_id) ?? { gross: 0, paye: 0, uif: 0, sdl: 0, pension: 0, months: 0 }
    t.gross = n(t.gross + n(s.gross_salary)); t.paye = n(t.paye + n(s.paye))
    t.uif = n(t.uif + n(s.uif_employee) + n(s.uif_employer)); t.sdl = n(t.sdl + n(s.sdl))
    t.pension = n(t.pension + n(s.pension_deduction)); t.months++
    per.set(s.staff_id, t)
  }
  const lines = [
    csvRow([`IRP5 / IT3(a) working data, tax year ending February ${yearEnding}`]),
    csvRow(['Totals by SARS source code for your accountant or payroll filing. Not an e@syFile import file. ID numbers are masked; the full number is in each staff record.']),
    '',
    csvRow(['Employee', 'Employee number', 'ID number (masked)', 'Months paid', '3601 Taxable income', '4001 Pension contributions', '4102 PAYE', '4141 UIF (employee + employer)', '4142 SDL', '4149 Total PAYE + SDL + UIF', 'Certificate']),
  ]
  const byId = new Map(staff.map((s) => [s.id, s]))
  const rows = Array.from(per.entries()).map(([id, t]) => ({ s: byId.get(id), t })).sort((a, b) => String(a.s?.full_name ?? '').localeCompare(String(b.s?.full_name ?? '')))
  for (const { s, t } of rows) {
    lines.push(csvRow([
      s?.full_name ?? 'Unknown staff member', s?.employee_number ?? '', maskId(s?.id_number ?? null), t.months,
      money(t.gross), money(t.pension), money(t.paye), money(t.uif), money(t.sdl), money(t.paye + t.sdl + t.uif),
      t.paye > 0 ? 'IRP5' : 'IT3(a)',
    ]))
  }
  return { csv: lines.join('\r\n'), employees: rows.length }
}
