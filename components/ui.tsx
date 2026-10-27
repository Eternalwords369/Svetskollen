import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { statusLabel } from '@/lib/labels'

export const inputCls =
  'block w-full min-h-12 rounded-lg border border-line bg-surface px-3 py-2.5 text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 aria-[invalid=true]:border-bad disabled:bg-canvas'

export function Field({
  label,
  name,
  error,
  hint,
  required,
  children,
}: {
  label: string
  name: string
  error?: string
  hint?: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={name} className="block text-sm font-medium">
        {label}
        {!required && <span className="font-normal text-muted"> (valfritt)</span>}
      </label>
      {children}
      {hint && !error && <p className="text-sm text-muted">{hint}</p>}
      {error && (
        <p id={`${name}-error`} className="text-sm font-medium text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

const buttonBase =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-5 font-semibold transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const buttonVariants = {
  primary: 'bg-accent text-white hover:bg-accent-dark',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  ghost: 'text-ink hover:bg-canvas',
  danger: 'text-bad hover:bg-bad/5',
  destructive: 'bg-bad text-white hover:bg-bad/90',
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof buttonVariants }) {
  return <button className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...props} />
}

export function LinkButton({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof buttonVariants }) {
  return <Link className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...props} />
}

export function Card({ className = '', ...props }: ComponentProps<'div'>) {
  return <div className={`rounded-xl border border-line bg-surface p-4 ${className}`} {...props} />
}

const badgeTone: Record<string, string> = {
  pending: 'bg-canvas text-muted',
  approved: 'bg-ok/10 text-ok',
  resolved: 'bg-ok/10 text-ok',
  closed: 'bg-ink/10 text-ink',
  rework: 'bg-warn/10 text-warn',
  in_progress: 'bg-warn/10 text-warn',
  deviation: 'bg-bad/10 text-bad',
  open: 'bg-bad/10 text-bad',
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${badgeTone[status] ?? ''}`}>
      {statusLabel[status as keyof typeof statusLabel] ?? status}
    </span>
  )
}

export function PageHeader({ title, back, children }: { title: string; back?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 space-y-3">
      {back && (
        <Link href={back} className="inline-flex min-h-11 items-center text-sm font-medium text-muted hover:text-ink">
          ← Tillbaka
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">{children}</p>
}

export function FormMessage({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-lg border border-bad/30 bg-bad/5 p-3 text-sm font-medium text-bad">
      {message}
    </p>
  )
}

export function Dl({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words">{v || '–'}</dd>
        </div>
      ))}
    </dl>
  )
}
