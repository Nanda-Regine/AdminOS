import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetchAll'
import { withRoute } from '@/lib/api/withRoute'
import {
  buildVat201WorkingPaper, buildJournalCsv, buildIncomeStatement, buildArAging,
  type ExportInvoice, type ExportExpense,
} from '@/lib/money/exports'
import { buildBankCsv, buildPayrollJournal, monthWindow, packReadme, type PackBankLine, type PackPayslip } from '@/lib/money/accountantPack'

// GET /api/money/accountant-pack?month=YYYY-MM
// One ZIP for the accountant: everything they need to post the month in Sage or Xero.
const query = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })

export const GET = withRoute({
  action: 'money.read',
  query,
  audit: 'money.exported',
  resourceType: 'export',
}, async ({ ctx, query: q }) => {
  const { tenantId } = ctx
  const w = monthWindow(q.month)

  const [invoices, expenses, bank, tenant, run] = await Promise.all([
    fetchAll<ExportInvoice>((a, b) => supabaseAdmin.from('invoices')
      .select('contact_name, amount, amount_paid, vat_amount, status, created_at, due_date, category')
      .eq('tenant_id', tenantId).is('deleted_at', null).order('id').range(a, b)),
    fetchAll<ExportExpense>((a, b) => supabaseAdmin.from('expenses')
      .select('category, description, amount, created_at, status')
      .eq('tenant_id', tenantId).is('deleted_at', null).order('id').range(a, b)),
    fetchAll<PackBankLine & { matched_invoice_id: string | null }>((a, b) => supabaseAdmin.from('bank_transactions')
      .select('occurred_on, description, amount, balance, category, match_status, matched_invoice_id')
      .eq('tenant_id', tenantId).is('deleted_at', null).gte('occurred_on', w.from).lte('occurred_on', w.to)
      .order('occurred_on').order('id').range(a, b)),
    supabaseAdmin.from('tenants').select('name').eq('id', tenantId).maybeSingle(),
    supabaseAdmin.from('payroll_runs').select('id, status')
      .eq('tenant_id', tenantId).eq('period_month', w.m).eq('period_year', w.year)
      .in('status', ['finalised', 'paid']).is('deleted_at', null).maybeSingle(),
  ])

  // Invoice numbers for matched bank lines.
  const ids = Array.from(new Set(bank.map((l) => l.matched_invoice_id).filter((x): x is string => !!x)))
  const numbers = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabaseAdmin.from('invoices').select('id, invoice_number').eq('tenant_id', tenantId).in('id', ids.slice(i, i + 200))
    for (const r of data ?? []) numbers.set(r.id as string, (r.invoice_number as string) ?? '')
  }
  const bankLines = bank.map((l) => ({ ...l, invoice_number: l.matched_invoice_id ? numbers.get(l.matched_invoice_id) ?? '' : '' }))

  const range = { from: w.from, to: w.to }
  const files: Record<string, string> = {
    'vat201-working-paper.csv': buildVat201WorkingPaper(invoices, expenses, { ...range, label: w.label }).csv,
    'sales-and-expenses-journal.csv': buildJournalCsv(invoices, expenses, range),
    'income-statement.csv': buildIncomeStatement(invoices, expenses, { ...range, label: w.label }),
    'debtors-ageing.csv': buildArAging(invoices, new Date(`${w.to}T21:59:59Z`)),
    'bank-lines.csv': buildBankCsv(bankLines),
  }
  const notes: string[] = []
  if (!bankLines.length) notes.push('No bank statement imported for this month. Import it in AdminOS, Bank, so payments are matched.')
  const unmatched = bankLines.filter((l) => l.match_status === 'unmatched').length
  if (unmatched) notes.push(`${unmatched} bank line(s) are not yet matched or categorised.`)

  if (run.data) {
    const payslips = await fetchAll<PackPayslip>((a, b) => supabaseAdmin.from('payslips')
      .select('gross_salary, paye, uif_employee, uif_employer, sdl, net_pay')
      .eq('tenant_id', tenantId).eq('payroll_run_id', run.data!.id).is('deleted_at', null).order('id').range(a, b))
    const pj = buildPayrollJournal(payslips, w.label)
    files['payroll-journal.csv'] = pj.csv
    if (!pj.balanced) notes.push('The payroll journal does not balance: check the payroll run before posting.')
  } else {
    notes.push('No finalised payroll run for this month.')
  }

  const business = tenant.data?.name ?? 'Your business'
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  zip.file('README.txt', packReadme({ business, label: w.label, files: Object.keys(files), notes }))
  for (const [name, csv] of Object.entries(files)) zip.file(name, '﻿' + csv)
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })

  const slug = business.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business'
  return new NextResponse(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="adminos-accountant-pack-${slug}-${q.month}.zip"`,
      'Cache-Control': 'private, no-store',
    },
  })
})
