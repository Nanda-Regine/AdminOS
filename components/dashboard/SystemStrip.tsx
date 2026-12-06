import { getSystemStatus } from '@/lib/observe/status'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'

/** Owner-facing health strip: quiet when fine, specific when something failed. */
export async function SystemStrip({ tenantId }: { tenantId: string }) {
  const s = await getSystemStatus(tenantId)
  if (s.healthy) {
    return (
      <p className="flex items-center gap-2 text-xs text-emerald-400" role="status">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Automatic work is running normally.
      </p>
    )
  }
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200" role="alert">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4" aria-hidden /> Something automatic needs attention
      </p>
      <ul className="mt-1 list-disc pl-6 text-xs">
        {s.failedJobs.map((j) => (
          <li key={j.job}>{j.job.replace(/-/g, ' ')} failed {j.count}× today{j.error ? `: ${j.error}` : ''}</li>
        ))}
        {s.openErrors.map((e) => (
          <li key={`${e.route}-${e.message}`}>{e.message}{e.route ? ` (${e.route})` : ''}, seen {e.occurrences}×</li>
        ))}
        {s.retrying > 0 && <li>{s.retrying} job{s.retrying === 1 ? ' is' : 's are'} retrying.</li>}
      </ul>
    </div>
  )
}
