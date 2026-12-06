'use client'

import { Modal, FormField } from '@/components/ui/modal'
import { ThemeToggle } from '@/components/dashboard/ThemeToggle'
import { ACCENTS, TEXT_SIZES, WALLPAPERS } from '@/lib/hub/themes'
import type { Appearance } from './usePrefs'

export function AppearanceModal({ look, onClose }: { look: Appearance; onClose: () => void }) {
  const { prefs, save } = look
  const ring = (on: boolean) => ({ boxShadow: on ? '0 0 0 2px var(--text-primary)' : 'none' })

  return (
    <Modal open onClose={onClose} title="Chat appearance" size="sm">
      <div className="space-y-4">
        <div className="rounded-xl p-3 space-y-2 border" style={{ borderColor: 'var(--border)', backgroundImage: look.wallpaper.css, backgroundSize: look.wallpaper.size, fontSize: look.fontSize }} aria-label="Preview">
          <p className="w-fit rounded-2xl px-3 py-1.5" style={{ background: 'var(--surface-2)', color: 'var(--text-primary)' }}>Sharp, see you at 8 👍</p>
          <p className="w-fit ml-auto rounded-2xl px-3 py-1.5 text-white" style={{ background: look.accent }}>Great, thank you!</p>
        </div>

        <FormField label="Colour" group>
          <div className="flex flex-wrap gap-2">
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" aria-label={a.label} aria-pressed={prefs.accent === a.id} onClick={() => save({ ...prefs, accent: a.id })}
                className="w-11 h-11 rounded-full" style={{ background: a.color, ...ring(prefs.accent === a.id) }} />
            ))}
          </div>
        </FormField>

        <FormField label="Background" group>
          <div className="flex flex-wrap gap-2">
            {WALLPAPERS.map((w) => (
              <button key={w.id} type="button" aria-pressed={prefs.wallpaper === w.id} onClick={() => save({ ...prefs, wallpaper: w.id })}
                className="w-16 h-14 rounded-lg border text-[11px] flex items-end justify-center pb-1"
                style={{ borderColor: 'var(--border-hover)', backgroundImage: w.css, backgroundSize: w.size, color: 'var(--text-primary)', ...ring(prefs.wallpaper === w.id) }}>
                {w.label}
              </button>
            ))}
          </div>
        </FormField>

        <FormField label="Text size" group>
          <div className="flex gap-2">
            {TEXT_SIZES.map((t) => (
              <button key={t.id} type="button" aria-pressed={prefs.textSize === t.id} onClick={() => save({ ...prefs, textSize: t.id })}
                className="flex-1 min-h-11 rounded-lg border" style={{ borderColor: 'var(--border-hover)', color: 'var(--text-primary)', fontSize: t.px, ...ring(prefs.textSize === t.id) }}>
                {t.label}
              </button>
            ))}
          </div>
        </FormField>

        <label className="flex items-center justify-between gap-3 min-h-11">
          <span className="text-sm" style={{ color: 'var(--text-primary)' }}>Sound for new messages</span>
          <input type="checkbox" className="w-5 h-5" checked={prefs.sounds} onChange={(e) => save({ ...prefs, sounds: e.target.checked })} />
        </label>

        <FormField label="Light or dark" group><ThemeToggle /></FormField>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Saved on this device only.</p>
      </div>
    </Modal>
  )
}
