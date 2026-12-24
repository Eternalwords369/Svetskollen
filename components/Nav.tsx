'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { unstable_rethrow, usePathname } from 'next/navigation'
import { logout } from '@/app/actions/auth'
import { forgetFormDrafts } from '@/components/forms/use-draft'
import { resumeDraftWrites } from '@/lib/form-drafts'
import { forgetCachedSignature } from '@/components/SignaturePad'
import { roleLabel } from '@/lib/labels'
import { settingsHome } from './SettingsTabs'
import type { AppUser } from '@/lib/types'

const icons: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm9 16-4-4',
  users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  user: 'M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
}

export function Nav({ user }: { user: AppUser }) {
  const path = usePathname()
  // Ny inloggning får spara utkast igen efter att utloggningen fryst skrivningarna.
  useEffect(() => {
    resumeDraftWrites()
  }, [])
  const links = [
    { href: '/dashboard', label: 'Översikt', icon: 'home' },
    { href: '/projects', label: 'Projekt', icon: 'folder' },
    { href: '/archive', label: 'Arkiv', icon: 'search' },
    user.role === 'welder'
      ? { href: '/settings/account', label: 'Konto', icon: 'user' }
      : { href: settingsHome(user.role), label: 'Inställningar', icon: 'users' },
  ]
  const active = (href: string) =>
    path === href || path.startsWith(`${href}/`) || (href.startsWith('/settings') && path.startsWith('/settings'))

  async function submitLogout() {
    forgetCachedSignature()
    forgetFormDrafts()
    try {
      await logout()
    } catch (error) {
      // redirect() kastar; låt Next.js navigera. Vid riktigt fel stannar användaren
      // kvar och ska kunna spara utkast igen.
      unstable_rethrow(error)
      resumeDraftWrites()
      throw error
    }
  }

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4">
          <Link href="/dashboard" className="inline-flex min-h-11 items-center font-semibold tracking-tight">
            Svets<span className="text-accent">kollen</span>
          </Link>
          <nav className="hidden gap-1 sm:flex" aria-label="Huvudmeny">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active(l.href) ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${active(l.href) ? 'bg-canvas text-ink' : 'text-muted hover:text-ink'}`}
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <form action={submitLogout} className="flex items-center gap-3">
            <span className="hidden text-right text-xs leading-tight text-muted md:block">
              {user.full_name}
              <br />
              {roleLabel[user.role]}
            </span>
            <button
              onPointerDown={() => {
                forgetCachedSignature()
                forgetFormDrafts()
              }}
              className="min-h-11 rounded-lg px-3 text-sm font-medium text-muted hover:bg-canvas hover:text-ink"
            >
              Logga ut
            </button>
          </form>
        </div>
      </header>
      <nav
        aria-label="Huvudmeny"
        className="fixed inset-x-0 bottom-0 z-20 grid border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden"
        style={{ gridTemplateColumns: `repeat(${links.length}, 1fr)` }}
      >
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active(l.href) ? 'page' : undefined}
            className={`flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${active(l.href) ? 'text-accent' : 'text-muted'}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={icons[l.icon]} />
            </svg>
            {l.label}
          </Link>
        ))}
      </nav>
    </>
  )
}
