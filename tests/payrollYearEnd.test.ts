import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxYearMonths, currentTaxYearEnding, maskId, buildEmp501Recon, buildIrp5Data } from '../lib/payroll/yearEnd.ts'

test('tax year runs March to February', () => {
  const m = taxYearMonths(2027)
  assert.equal(m.length, 12)
  assert.deepEqual(m[0], { month: 3, year: 2026 })
  assert.deepEqual(m[11], { month: 2, year: 2027 })
  assert.equal(currentTaxYearEnding(new Date('2026-12-29T00:00:00Z')), 2027)
  assert.equal(currentTaxYearEnding(new Date('2027-02-10T00:00:00Z')), 2027)
  assert.equal(currentTaxYearEnding(new Date('2027-03-01T00:00:00Z')), 2028)
})

test('ID numbers are masked to the last four', () => {
  assert.equal(maskId('9001015009087'), '*********9087')
  assert.equal(maskId(null), '')
})

const runs = [
  { id: 'r1', period_month: 3, period_year: 2026, status: 'paid', total_gross: 20000, total_paye: 1500, total_uif_employee: 177.12, total_uif_employer: 177.12, total_sdl: 200 },
  { id: 'r2', period_month: 4, period_year: 2026, status: 'paid', total_gross: 20000, total_paye: 1500, total_uif_employee: 177.12, total_uif_employer: 177.12, total_sdl: 200 },
  { id: 'rx', period_month: 5, period_year: 2026, status: 'draft', total_gross: 1, total_paye: 1, total_uif_employee: 0, total_uif_employer: 0, total_sdl: 0 },
]
const slip = (run: string, staff: string, gross: number, paye: number) => ({ payroll_run_id: run, staff_id: staff, gross_salary: gross, paye, uif_employee: 88.56, uif_employer: 88.56, sdl: gross / 100, pension_deduction: 0 })
const slips = [slip('r1', 'a', 12000, 1500), slip('r1', 'b', 8000, 0), slip('r2', 'a', 12000, 1500), slip('r2', 'b', 7000, 0), slip('rx', 'a', 1, 1)]

test('EMP501 reconciliation flags a month where payslips do not add up', () => {
  const r = buildEmp501Recon(runs, slips, 2027)
  assert.equal(r.differences, 1) // April payslips total 19000, the run says 20000
  assert.equal(r.balanced, false)
  assert.equal(r.monthsMissing.length, 10) // May is a draft, so it counts as missing
  assert.match(r.csv, /no finalised run/)
})

test('IRP5 data: year totals per employee, draft runs ignored, IT3(a) when no PAYE', () => {
  const staff = [{ id: 'a', full_name: 'Ayanda M', employee_number: 'E1', id_number: '9001015009087', start_date: null }, { id: 'b', full_name: 'Bongi K', employee_number: 'E2', id_number: null, start_date: null }]
  const r = buildIrp5Data(runs, slips, staff, 2027)
  assert.equal(r.employees, 2)
  assert.match(r.csv, /Ayanda M,E1,\*{9}9087,2,24000\.00,0\.00,3000\.00,354\.24,240\.00,3594\.24,IRP5/)
  assert.match(r.csv, /Bongi K,E2,,2,15000\.00.*IT3\(a\)/)
  assert.doesNotMatch(r.csv, /9001015009087/)
})
