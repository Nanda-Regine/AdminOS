/** Which reminder a trial is due today: 7, 3 or 1 whole days before it ends. No imports — tests load this. */
export const TRIAL_NUDGE_DAYS = [7, 3, 1] as const

export function trialNudgeDay(trialEndsAt: string | null, now: number): number | null {
  if (!trialEndsAt) return null
  const days = Math.ceil((new Date(trialEndsAt).getTime() - now) / 86_400_000)
  return (TRIAL_NUDGE_DAYS as readonly number[]).includes(days) ? days : null
}
