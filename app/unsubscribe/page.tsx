import type { Metadata } from 'next'
import { verifyUnsubscribe } from '@/lib/email/unsubscribe'
import { SUPPORT_EMAIL } from '@/lib/email/layout'

export const metadata: Metadata = { title: 'Unsubscribe — AdminOS', robots: { index: false } }

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string; done?: string }> }) {
  const { t, done } = await searchParams
  const target = done ? null : verifyUnsubscribe(t)

  return (
    <main className="min-h-screen flex items-center justify-center p-4" style={{ background: '#FFF7EF' }}>
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center" style={{ color: '#2A1633' }}>
        {done ? (
          <>
            <h1 className="text-2xl font-bold mb-3">You are unsubscribed</h1>
            <p>You will not get those emails again. You can close this page.</p>
          </>
        ) : target ? (
          <>
            <h1 className="text-2xl font-bold mb-3">Stop these emails?</h1>
            <p className="mb-6">
              {target.kind === 'owner'
                ? 'You will stop getting AdminOS tips and trial reminders. Account and security emails still arrive.'
                : `${target.email} will stop getting marketing from this business. Invoices and account messages still arrive.`}
            </p>
            <form method="post" action={`/api/unsubscribe?t=${encodeURIComponent(t!)}&from=page`}>
              <button type="submit" className="w-full min-h-[48px] rounded-xl font-semibold text-white" style={{ background: '#D6362B' }}>
                Yes, unsubscribe
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold mb-3">This link did not work</h1>
            <p>Open the unsubscribe link from your email again, or write to <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we will stop the emails for you.</p>
          </>
        )}
      </div>
    </main>
  )
}
