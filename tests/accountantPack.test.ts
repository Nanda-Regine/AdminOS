import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPayrollJournal, buildBankCsv, monthWindow, csvCell } from '../lib/money/accountantPack.ts'

test('payroll journal balances and books employer UIF + SDL', () => {
  const pj = buildPayrollJournal([
    { gross_salary: 20000, paye: 2500, uif_employee: 177.12, uif_employer: 177.12, sdl: 200, net_pay: 17322.88 },
    { gross_salary: 8000, paye: 0, uif_employee: 80, uif_employer: 80, sdl: 80, net_pay: 7920 },
  ], 'January 2027')
  assert.equal(pj.balanced, true)
  assert.match(pj.csv, /Salaries and wages,28000\.00,/)
  assert.match(pj.csv, /UIF payable \(SARS\),,514\.24/)
  assert.match(pj.csv, /Net salaries payable,,25242\.88/)
  assert.doesNotMatch(pj.csv, /Other payroll deductions/)
})

test('other deductions keep the journal balanced', () => {
  const pj = buildPayrollJournal([{ gross_salary: 10000, paye: 1000, uif_employee: 100, uif_employer: 100, sdl: 100, net_pay: 8400 }], 'x')
  assert.equal(pj.balanced, true)
  assert.match(pj.csv, /Other payroll deductions payable,,500\.00/)
})

test('bank lines split in and out; formula text is defused', () => {
  const csv = buildBankCsv([
    { occurred_on: '2027-01-03', description: '=HYPERLINK("x")', amount: 1500, balance: 9000, category: null, match_status: 'matched', invoice_number: 'INV-1' },
    { occurred_on: '2027-01-04', description: 'Eskom', amount: -300.5, balance: 8699.5, category: 'utilities', match_status: 'unmatched' },
  ])
  assert.match(csv, /"'=HYPERLINK\(""x""\)",1500\.00,,9000\.00,Uncategorised,INV-1,matched/)
  assert.match(csv, /Eskom,,300\.50,8699\.50,utilities,,unmatched/)
  assert.equal(csvCell('+27 82'), "'+27 82")
})

test('month window covers the whole month', () => {
  assert.deepEqual([monthWindow('2027-02').from, monthWindow('2027-02').to], ['2027-02-01', '2027-02-28'])
  assert.equal(monthWindow('2028-02').to, '2028-02-29')
})
