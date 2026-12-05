'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { passwordHint } from '@/lib/auth/passwordHint'

function ResetForm() {
  const router = useRouter()
  const tokenHash = useSearchParams().get('token_hash')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenHash, password }),
      })
      if (res.ok) {
        router.push('/dashboard')
        router.refresh()
        return
      }
      setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.')
    } catch {
      setError('You appear to be offline. Check your connection and try again.')
    }
    setLoading(false)
  }

  if (!tokenHash) return <p className="text-sm text-gray-600">This page needs the link from your reset email.</p>

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">New password</label>
        <input
          id="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#D6362B]"
        />
        <p className="text-xs text-gray-500 mt-1">{passwordHint}</p>
      </div>
      {error && <p role="alert" className="on-light bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">{error}</p>}
      <Button type="submit" loading={loading} className="w-full">Save new password</Button>
    </form>
  )
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen auth-shell flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-sm p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-4">Choose a new password</h1>
        <Suspense><ResetForm /></Suspense>
        <p className="text-center text-sm mt-6">
          <Link href="/forgot-password" className="inline-flex min-h-[44px] items-center text-gray-700 underline">Send me a new link</Link>
        </p>
      </div>
    </div>
  )
}
