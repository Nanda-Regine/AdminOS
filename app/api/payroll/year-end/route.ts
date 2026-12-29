import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetchAll'
import { withRoute } from '@/lib/api/withRoute'
import { buildEmp501Recon, buildIrp5Data, taxYearMonths, type YeRun, type YeSlip, type YeStaff } from '@/lib/payroll/yearEnd'

// GET /api/payroll/year-end?year=2027 — EMP501 working papers for the tax year
// ending February `year`: reconciliation + IRP5/IT3(a) data, as a ZIP.
const query = z.object({ year: z.coerce.number().int().min(2020).max(2100) })

export const GET = withRoute({
  action: 'payroll.read',
  query,
  audit: 'payroll.year_end_exported',
  resourceType: 'export',
}, async ({ ctx, query: q }) => {
  const { tenantId } = ctx
  const months = taxYearMonths(q.year)
  const years = Array.from(new Set(months.map((m) => m.year)))

  const runs = await fetchAll<YeRun>((a, b) => supabaseAdmin.from('payroll_runs')
    .select('id, period_month, period_year, status, total_gross, total_paye, total_uif_employee, total_uif_employer, total_sdl')
    .eq('tenant_id', tenantId).in('period_year', years).is('deleted_at', null).order('id').range(a, b))
  const runIds = runs.map((r) => r.id)
  const slips: YeSlip[] = []
  for (let i = 0; i < runIds.length; i += 50) {
    const chunk = runIds.slice(i, i + 50)
    slips.push(...await fetchAll<YeSlip>((a, b) => supabaseAdmin.from('payslips')
      .select('payroll_run_id, staff_id, gross_salary, paye, uif_employee, uif_employer, sdl, pension_deduction')
      .eq('tenant_id', tenantId).in('payroll_run_id', chunk).is('deleted_at', null).order('id').range(a, b)))
  }
  const staffIds = Array.from(new Set(slips.map((s) => s.staff_id)))
  const staff: YeStaff[] = []
  for (let i = 0; i < staffIds.length; i += 200) {
    const { data } = await supabaseAdmin.from('staff').select('id, full_name, employee_number, id_number, start_date')
      .eq('tenant_id', tenantId).in('id', staffIds.slice(i, i + 200))
    staff.push(...((data ?? []) as YeStaff[]))
  }

  const recon = buildEmp501Recon(runs, slips, q.year)
  const irp5 = buildIrp5Data(runs, slips, staff, q.year)
  const { data: tenant } = await supabaseAdmin.from('tenants').select('name, settings').eq('id', tenantId).maybeSingle()
  const s = (tenant?.settings ?? {}) as Record<string, unknown>
  const readme = [
    `${tenant?.name ?? 'Your business'}: payroll year end, 1 March ${q.year - 1} to end February ${q.year}`,
    '',
    'emp501-reconciliation.csv  Each month: what the payroll run says against the sum of its payslips.',
    'irp5-data.csv              Each employee\'s year by SARS source code.',
    '',
    `PAYE reference: ${s.paye_reference ?? 'not set (Settings, Business Details)'}`,
    `SDL reference:  ${s.sdl_reference ?? 'not set'}`,
    `UIF reference:  ${s.uif_number ?? 'not set'}`,
    '',
    recon.balanced ? 'Every finalised month adds up.' : `${recon.differences} month(s) do not add up: check those runs before filing.`,
    recon.monthsMissing.length ? `No finalised run for: ${recon.monthsMissing.join(', ')}.` : 'Every month has a finalised run.',
    '',
    'These are working papers, not a filed return and not an e@syFile import file.',
    'Check them against your EMP201 payments and file the EMP501 and certificates through e@syFile or your accountant.',
  ].join('\r\n')

  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  zip.file('README.txt', readme)
  zip.file('emp501-reconciliation.csv', '\uFEFF' + recon.csv)
  zip.file('irp5-data.csv', '\uFEFF' + irp5.csv)
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return new NextResponse(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="adminos-payroll-year-end-${q.year}.zip"`,
      'Cache-Control': 'private, no-store',
    },
  })
})
