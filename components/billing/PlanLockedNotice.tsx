import Link from 'next/link'
import { Lock } from 'lucide-react'
import { featureBlockedMessage, type AccessState, type PlanFeature } from '@/lib/billing/accessLogic'

/**
 * Shown at the top of a paid page the business's plan does not include. Past records
 * stay visible below it (they are the business's own); the actions are blocked
 * server-side (lib/billing/access requirePlanFeature). Server component.
 */
export function PlanLockedNotice({ feature, state }: { feature: PlanFeature; state: AccessState }) {
  return (
    <div
      role="status"
      className="rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
      style={{ background: 'var(--indigo-muted)', border: '1px solid var(--border-hover)' }}
    >
      <div className="flex items-start gap-3 flex-1">
        <Lock className="w-5 h-5 mt-0.5 shrink-0" style={{ color: 'var(--indigo-light)' }} aria-hidden="true" />
        <p className="text-sm" style={{ color: 'var(--text-primary)' }}>{featureBlockedMessage(feature, state)}</p>
      </div>
      <Link
        href="/dashboard/settings/billing"
        className="min-h-[44px] inline-flex items-center justify-center px-4 rounded-lg text-sm font-semibold"
        style={{ background: 'var(--indigo)', color: '#fff' }}
      >
        See plans
      </Link>
    </div>
  )
}
