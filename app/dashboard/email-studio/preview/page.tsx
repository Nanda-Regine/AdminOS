import Link from 'next/link'
import { TopBar } from '@/components/dashboard/TopBar'
import { sampleEmails } from '@/lib/email/samples'

// Gated by ../layout.tsx. Sample data only: nothing here reads the database.
export default function EmailPreviewPage() {
  // '' = load images from this deployment, so a new logo shows before it is live.
  const samples = sampleEmails('')

  return (
    <div>
      <TopBar title="Email preview" subtitle="How AdminOS emails look, with made-up details" />
      <div className="p-4 md:p-6 space-y-3 max-w-3xl">
        <Link href="/dashboard/email-studio" className="inline-flex min-h-[44px] items-center text-sm text-[var(--indigo-light)]">
          ← Back to Email Studio
        </Link>
        {samples.map((s, i) => (
          <div key={s.name}>
            {s.group !== samples[i - 1]?.group && (
              <h2 className="text-lg font-semibold text-[var(--text-primary)] mt-4 mb-2">{s.group}</h2>
            )}
            <details className="glass rounded-2xl overflow-hidden" open={i === 0}>
              <summary className="cursor-pointer px-4 py-3 min-h-[44px]">
                <span className="text-sm font-medium text-[var(--text-primary)] capitalize">{s.name.replace(/_/g, ' ')}</span>
                <span className="block text-xs text-[var(--text-muted)]">Subject: {s.email.subject}</span>
              </summary>
              <iframe title={s.name} srcDoc={s.email.html} sandbox="" loading="lazy" className="w-full h-[640px] bg-white" />
            </details>
          </div>
        ))}
      </div>
    </div>
  )
}
