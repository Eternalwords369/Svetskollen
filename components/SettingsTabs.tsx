import Link from 'next/link'

const tabs = [
  { href: '/settings/users', label: 'Användare och företag' },
  { href: '/settings/forms', label: 'Formulär' },
  { href: '/settings/account', label: 'Mitt konto' },
]

export function SettingsTabs({ active }: { active: string }) {
  return (
    <nav aria-label="Inställningar" className="-mt-2 mb-6 flex gap-1 border-b border-line">
      {tabs.map((t) => (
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
