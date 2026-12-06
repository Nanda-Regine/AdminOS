'use client'

import Link from 'next/link'
import { useState, useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ThemeToggle } from './ThemeToggle'
import { LogOut, Menu, X } from 'lucide-react'
import { featuresByCategory, type BusinessType } from '@/lib/nav/features'
import { useHubUnread } from './useHubUnread'



export function Sidebar({ businessType, permissions }: {
  businessType?: BusinessType | null
  /** The caller's permissions in this tenant; null = unscoped (super-admin). */
  permissions?: readonly string[] | null
}) {
  // Computed per render, not at module scope: the sidebar is scoped to the
  // tenant's industry and the caller's role, so it cannot be a shared constant.
  const NAV_GROUPS = featuresByCategory(businessType, permissions)
  const pathname = usePathname()
  const hubUnread = useHubUnread()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  // Below md the drawer is off-canvas when closed: take it out of the tab order
  // and the accessibility tree (inert) so keyboard / screen-reader users don't
  // walk through links they cannot see.
  const [isDesktop, setIsDesktop] = useState(true)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const sync = () => setIsDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // The bottom bar's "More" slot opens this drawer.
  useEffect(() => {
    const openMenu = () => setOpen(true)
    window.addEventListener('adminos:open-menu', openMenu)
    return () => window.removeEventListener('adminos:open-menu', openMenu)
  }, [])

  // Close the mobile drawer whenever the route changes.
  useEffect(() => { setOpen(false) }, [pathname])

  async function handleSignOut() {
    const supabase = createClient()
    // Wipe saved offline pages so the next person on this phone never sees this account's data.
    try { navigator.serviceWorker?.controller?.postMessage('clear-pages') } catch { /* no SW */ }
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  return (
    <>
      {/* Mobile hamburger — only < md; floats over the TopBar's cleared left padding */}
      <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}
        className="md:hidden fixed top-2 left-3 z-40 w-11 h-11 rounded-lg flex items-center justify-center"
        style={{ background: 'var(--surface-1)', border: '1px solid var(--border)', color: 'var(--text-secondary)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
        <Menu className="w-5 h-5" />
      </button>

      {/* Backdrop while the drawer is open (mobile) */}
      {open && (
        <div onClick={() => setOpen(false)} aria-hidden
          className="md:hidden fixed inset-0 z-40" style={{ background: 'rgba(3,6,18,0.6)' }} />
      )}

    <aside inert={!isDesktop && !open} className={`w-60 flex flex-col h-screen fixed left-0 top-0 border-r transition-transform duration-300 ease-out ${open ? 'translate-x-0 z-50' : '-translate-x-full z-30'} md:translate-x-0 md:z-30`}
      style={{
        backgroundColor: 'var(--navy)',
        backgroundImage: 'var(--nav-scrim), var(--nav-image)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        borderColor: 'var(--border-hover)',
      }}>

      {/* Close (mobile only) */}
      <button type="button" onClick={() => setOpen(false)} aria-label="Close menu"
        className="md:hidden absolute top-2 right-2 w-11 h-11 rounded-lg flex items-center justify-center"
        style={{ color: 'var(--text-muted)' }}>
        <X className="w-4 h-4" />
      </button>

      {/* Logo */}
      <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center gradient-gold shrink-0">
            <span className="font-bold text-[#0A0F2C] text-sm tracking-tight">AO</span>
          </div>
          <div>
            <span className="font-bold text-sm tracking-tight" style={{ color: 'var(--text-primary)' }}>
              AdminOS
            </span>
            <p className="text-[10px] leading-none" style={{ color: 'var(--text-muted)' }}>AI Business OS</p>
          </div>
        </div>
      </div>

      {/* Nav — grouped by the value chain (one OS, not an alphabet of pages) */}
      <nav className="flex-1 px-3 py-3 space-y-3 overflow-y-auto scrollbar-hide">
        {NAV_GROUPS.map((group) => (
          <div key={group.key}>
            <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-dim)' }}>
              {group.key}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon
                const isActive = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(item.href + '/')
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center gap-3 px-3 py-2 max-md:min-h-11 pointer-coarse:min-h-11 rounded-lg text-sm transition-all"
                    style={isActive ? {
                      background: 'var(--indigo-muted)',
                      color: 'var(--indigo-light)',
                      fontWeight: 500,
                    } : {
                      color: 'var(--text-muted)',
                    }}
                    onMouseEnter={e => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)'
                        ;(e.currentTarget as HTMLElement).style.background = 'var(--surface-hover)'
                      }
                    }}
                    onMouseLeave={e => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.color = 'var(--text-muted)'
                        ;(e.currentTarget as HTMLElement).style.background = 'transparent'
                      }
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                    {item.href === '/dashboard/hub' && hubUnread > 0 && (
                      <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold text-white flex items-center justify-center" style={{ background: 'var(--indigo)' }}>
                        {hubUnread > 99 ? '99+' : hubUnread}<span className="sr-only"> unread messages</span>
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Agent status */}
      <div className="px-4 py-3 border-t" style={{ borderColor: 'var(--border)' }}>
        <p className="text-[10px] uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
          Active Agents
        </p>
        <div className="flex flex-wrap gap-1">
          {/* Only agents that do real work today: Langa (mentor), Pen (Email Studio),
              Chase (debt-recovery job), Doc (document pipeline). Alex and Care
              exist only as orchestrator personas with no surface, so are not listed. */}
          {['Langa', 'Pen', 'Chase', 'Doc'].map((a) => (
            <span
              key={a}
              className="text-[10px] px-1.5 py-0.5 rounded"
              style={{ background: 'var(--indigo-muted)', color: 'var(--indigo-light)' }}
            >
              {a}
            </span>
          ))}
        </div>
      </div>

      {/* Theme toggle */}
      <div className="px-4 py-3 border-t" style={{ borderColor: 'var(--border)' }}>
        <ThemeToggle />
      </div>

      {/* Sign out */}
      <div className="px-4 py-4 border-t" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex items-center gap-2 text-sm transition-colors w-full max-md:min-h-11"
          style={{ color: 'var(--text-muted)' }}
          onMouseEnter={e => ((e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)')}
          onMouseLeave={e => ((e.currentTarget as HTMLElement).style.color = 'var(--text-muted)')}
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </aside>
    </>
  )
}
