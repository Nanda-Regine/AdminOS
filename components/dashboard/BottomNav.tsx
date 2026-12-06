'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu } from 'lucide-react'
import {
  FEATURES, isFeatureVisible, canOpenFeature, type BusinessType,
} from '@/lib/nav/features'

/** Sidebar listens for this to open its drawer (the "More" slot). */
export const OPEN_MENU_EVENT = 'adminos:open-menu'

// Daily-driver destinations, in priority order. The first four the caller can
// actually open become the bottom bar; everything else lives behind "More".
const PRIORITY = [
  '/dashboard',
  '/dashboard/money',
  '/dashboard/inbox',
  '/dashboard/tasks',
  '/dashboard/hub',
  '/dashboard/invoices',
]

/**
 * Thumb-zone navigation for phones (< md). Scoped by the same industry and
 * permission rules as the sidebar, so nobody taps into a page they cannot open.
 */
export function BottomNav({ businessType, permissions }: {
  businessType?: BusinessType | null
  permissions?: readonly string[] | null
}) {
  const pathname = usePathname()

  const items = PRIORITY
    .map(href => FEATURES.find(f => f.href === href))
    .filter((f): f is NonNullable<typeof f> => !!f && !f.retired && isFeatureVisible(f, businessType) && canOpenFeature(f, permissions))
    .slice(0, 4)

  return (
    <nav
      aria-label="Primary"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t flex items-stretch"
      style={{
        background: 'var(--navy)',
        borderColor: 'var(--border-hover)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {items.map(item => {
        const Icon = item.icon
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + '/')
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className="flex-1 min-w-0 min-h-14 flex flex-col items-center justify-center gap-0.5 text-[11px]"
            style={{ color: active ? 'var(--indigo-light)' : 'var(--text-muted)', fontWeight: active ? 600 : 400 }}
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full px-1">{item.label.split(' ')[0]}</span>
          </Link>
        )
      })}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_MENU_EVENT))}
        className="flex-1 min-w-0 min-h-14 flex flex-col items-center justify-center gap-0.5 text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <Menu className="w-5 h-5 shrink-0" />
        <span>More</span>
      </button>
    </nav>
  )
}
