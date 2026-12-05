'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (res.ok) setSent(true)
      else setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.')
    } catch {
      setError('You appear to be offline. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen auth-shell flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-sm p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Forgot your password?</h1>
        {sent ? (
          <p className="text-sm text-gray-600" role="status">
            If an AdminOS account uses <strong>{email}</strong>, a reset link is on its way. Check your spam folder too.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-gray-600">Enter your email and we will send you a link to choose a new one. Staff who sign in without an email: ask your employer for a new app code.</p>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input
                id="email" type="email" required autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D6362B]"
              />
            </div>
            {error && <p role="alert" className="on-light bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">{error}</p>}
            <Button type="submit" loading={loading} className="w-full">Send reset link</Button>
          </form>
        )}
        <p className="text-center text-sm mt-6">
          <Link href="/login" className="inline-flex min-h-[44px] items-center text-gray-700 underline">Back to sign in</Link>
        </p>
      </div>
    </div>
  )
}
