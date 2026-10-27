import Link from 'next/link'
import type { Role } from '@/lib/types'

const tabs: { href: string; label: string; roles: Role[] }[] = [
  { href: '/settings/users', label: 'Användare och företag', roles: ['admin'] },
  { href: '/settings/forms', label: 'Formulär', roles: ['admin'] },
  { href: '/settings/wps', label: 'WPS-register', roles: ['admin', 'supervisor'] },
  { href: '/settings/account', label: 'Mitt konto', roles: ['admin', 'supervisor', 'welder'] },
]

// Startsida för Inställningar per roll.
export const settingsHome = (role: Role) => tabs.find((t) => t.roles.includes(role))!.href

export function SettingsTabs({ active, role }: { active: string; role: Role }) {
  return (
    <nav aria-label="Inställningar" className="-mt-2 mb-6 flex gap-1 border-b border-line">
      {tabs.filter((t) => t.roles.includes(role)).map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === active ? 'page' : undefined}
          className={`-mb-px min-h-11 border-b-2 px-3 py-2.5 text-sm font-medium ${
            t.href === active ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
