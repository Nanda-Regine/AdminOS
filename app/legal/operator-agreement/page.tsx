import type { Metadata } from 'next'
import Link from 'next/link'

// POPIA operator agreement (data processing terms). POPIA s.21(1) requires the
// responsible party (the AdminOS customer) and its operator (us) to have a written
// contract that makes the operator keep the s.19 security measures; s.21(2) and
// s.22 require the operator to report a suspected breach straight away; s.20 says
// the operator processes only on the responsible party's mandate; s.72 governs
// transfers out of South Africa. Drafted Dec 29 2026 from the Act and the code as
// built. Needs sign-off by a South African data protection attorney before it is
// relied on; until then it is the honest statement of how AdminOS handles data.

export const metadata: Metadata = {
  title: 'Operator Agreement (POPIA) — AdminOS',
  description:
    'How Mirembe Muse (Pty) Ltd processes your business data as your operator under the Protection of Personal Information Act.',
  alternates: { canonical: 'https://adminos.co.za/legal/operator-agreement' },
}

const LAST_UPDATED = '29 December 2026'
const COMPANY = 'Mirembe Muse (Pty) Ltd'
const EMAIL = 'legal@mirembemuse.co.za'

const SUB_OPERATORS: { name: string; what: string; where: string }[] = [
  { name: 'Supabase', what: 'Database, sign-in and file storage', where: 'Region chosen for the AdminOS project; provider is US-based' },
  { name: 'Cloudflare', what: 'Hosting, network and security', where: 'Global network, nearest data centre to the user' },
  { name: 'Groq and Google (Gemini)', what: 'AI drafting and summaries', where: 'United States' },
  { name: 'Anthropic', what: 'AI features that use Claude', where: 'United States' },
  { name: 'Twilio', what: 'Ring voice agent calls and SMS (only if you turn Ring on)', where: 'United States' },
  { name: 'Resend', what: 'Sending email', where: 'United States' },
  { name: 'Upstash', what: 'Short-lived caching and rate limits', where: 'Region chosen for AdminOS' },
  { name: 'Cloudinary', what: 'Image storage', where: 'United States' },
  { name: 'Sentry', what: 'Error reports (personal data kept out where we can)', where: 'United States' },
  { name: 'Paystack', what: 'Your AdminOS subscription payments (our billing, not your customers’ data)', where: 'Nigeria and South Africa' },
]

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-2xl font-bold text-white mb-4">{title}</h2>
      <div className="text-sm leading-relaxed space-y-3">{children}</div>
    </section>
  )
}

export default function OperatorAgreementPage() {
  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <header className="border-b border-white/5">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 min-h-[44px]" aria-label="AdminOS home">
            <img src="/icons/icon.svg" alt="" width={28} height={28} />
            <span className="font-bold">AdminOS</span>
          </Link>
          <Link href="/terms" className="text-sm text-gray-400 hover:text-white transition-colors min-h-[44px] inline-flex items-center">
            Terms of Service
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-16">
        <div className="mb-12">
          <h1 className="text-4xl font-extrabold mb-4">Operator Agreement</h1>
          <p className="text-gray-400">Last updated: {LAST_UPDATED}</p>
          <p className="text-sm text-gray-400 mt-3">
            Under the Protection of Personal Information Act, 2013 (POPIA), your business is the{' '}
            <strong className="text-white">responsible party</strong> for the personal information of your
            staff, clients and contacts that you keep in AdminOS. {COMPANY} (&quot;we&quot;) processes it for
            you as your <strong className="text-white">operator</strong>. POPIA section 21 requires a written
            contract between us. This agreement is that contract. It forms part of the{' '}
            <Link href="/terms" className="text-emerald-400 hover:underline">Terms of Service</Link> and
            applies for as long as we hold your business data.
          </p>
        </div>

        <div className="space-y-10 text-gray-300">
          <Section id="mandate" title="1. We act only on your instructions">
            <p>
              We process your business data only to provide AdminOS to you, as you configure and use it, and
              for no other purpose (POPIA section 20). We do not sell it, use it to advertise, or use it to
              train AI models. We will tell you if we believe an instruction from you breaks the law.
            </p>
            <p>
              We may use account details (your name, email, plan and usage) to run your subscription and
              support you. For that limited purpose we are the responsible party, as set out in our{' '}
              <Link href="/privacy" className="text-emerald-400 hover:underline">Privacy Policy</Link>.
            </p>
          </Section>

          <Section id="your-duties" title="2. Your responsibilities">
            <ul className="list-disc pl-5 space-y-2">
              <li>You have a lawful basis (POPIA section 11) for the personal information you put in AdminOS, including staff payroll and leave records and your clients&apos; details.</li>
              <li>You tell your staff and clients how their information is used, and you handle their requests to see, correct or delete it. AdminOS gives you tools for this in Settings → Compliance.</li>
              <li>You decide who in your business gets a login and what role they have, and you remove people who leave.</li>
              <li>You do not store special personal information (health, religion, biometrics) or children&apos;s information in AdminOS unless the law allows you to and you need it.</li>
            </ul>
          </Section>

          <Section id="security" title="3. How we keep it secure (POPIA section 19)">
            <ul className="list-disc pl-5 space-y-2">
              <li>Every business&apos;s data is kept separate: each request is checked against the business and role of the signed-in person.</li>
              <li>Data is encrypted in transit (TLS) and at rest by our hosting providers.</li>
              <li>Staff chats are visible only to the people in them; no administrator role, including ours, opens a private chat in the product.</li>
              <li>Everyday deletions are recorded with a date so they can be traced and, if needed, recovered. A POPIA erasure request you run in Settings → Compliance removes that person&apos;s records for good, and the erasure is written to the audit trail.</li>
              <li>An audit trail records sensitive actions such as data erasure, role changes and payroll runs.</li>
              <li>Our own people may access your data only to fix a problem you report or to meet a legal duty, and are bound to keep it confidential.</li>
            </ul>
          </Section>

          <Section id="sub-operators" title="4. Providers who help us (sub-operators)">
            <p>
              We use the providers below to run AdminOS. Each is bound to protect the information they handle.
              We will give at least 30 days&apos; notice on this page and by email before adding a provider
              that will handle your business data, so you can object or leave.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs mt-2">
                <thead>
                  <tr className="text-left text-gray-400 border-b border-white/10">
                    <th className="py-2 pr-4 font-semibold">Provider</th>
                    <th className="py-2 pr-4 font-semibold">What it does</th>
                    <th className="py-2 font-semibold">Where</th>
                  </tr>
                </thead>
                <tbody>
                  {SUB_OPERATORS.map((s) => (
                    <tr key={s.name} className="border-b border-white/5 align-top">
                      <td className="py-2 pr-4 text-white">{s.name}</td>
                      <td className="py-2 pr-4">{s.what}</td>
                      <td className="py-2">{s.where}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="cross-border" title="5. Transfers outside South Africa (POPIA section 72)">
            <p>
              Some providers above process information outside South Africa. We use them only where they are
              bound by law or by contract to protect personal information to a standard substantially similar
              to POPIA. By using AdminOS you instruct us to transfer information to them for the purposes
              listed. You can ask us at any time which providers and countries hold your data.
            </p>
          </Section>

          <Section id="breach" title="6. If something goes wrong (POPIA section 22)">
            <p>
              If we have reasonable grounds to believe your business data has been accessed or acquired by
              someone without authority, we will tell your account owner by email immediately, and in any
              event within 72 hours, with what we know: what happened, what data is involved, what we have
              done and what you should do. We will help you notify the Information Regulator and the people
              affected, which POPIA makes your duty as the responsible party.
            </p>
          </Section>

          <Section id="end" title="7. When you leave">
            <p>
              If your subscription ends, your business stays readable (but not editable) so you can export
              everything: invoices, payroll records, staff files and documents. Tell us if you want your data
              removed sooner. We keep records only as long as you or the law need them; South African tax and
              employment law requires payroll and financial records to be kept for at least five years, and
              you remain responsible for keeping your own copies.
            </p>
          </Section>

          <Section id="audit" title="8. Checking our work">
            <p>
              On reasonable written request (at most once a year, or after a breach), we will answer your
              written questions about how we protect your data and share summaries of our security measures.
            </p>
          </Section>

          <Section id="contact" title="9. Contact">
            <p>
              Information Officer, {COMPANY}:{' '}
              <a href={`mailto:${EMAIL}`} className="text-emerald-400 hover:underline">{EMAIL}</a>. You can also
              complain to the Information Regulator (South Africa) at{' '}
              <a href="https://inforegulator.org.za" className="text-emerald-400 hover:underline" rel="noopener noreferrer" target="_blank">inforegulator.org.za</a>.
            </p>
          </Section>
        </div>
      </main>
    </div>
  )
}
