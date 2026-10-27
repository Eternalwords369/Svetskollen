import type { Metadata } from 'next'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Logga in' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ inaktiv?: string }> }) {
  const { inaktiv } = await searchParams
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-accent">Svetskollen</p>
          <h1 className="mt-1 text-2xl font-semibold">Logga in</h1>
          <p className="mt-1 text-muted">Egenkontroll för material, svets och avvikelser.</p>
        </div>
        {inaktiv !== undefined && (
          <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm font-medium text-bad">
            Kontot är avaktiverat. Kontakta din administratör.
          </p>
        )}
        <LoginForm />
      </div>
    </main>
  )
}
