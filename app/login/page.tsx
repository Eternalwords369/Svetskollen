import type { Metadata } from 'next'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Logga in' }

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-accent">Svetskollen</p>
          <h1 className="mt-1 text-2xl font-bold">Logga in</h1>
          <p className="mt-1 text-muted">Egenkontroll för material, svets och avvikelser.</p>
        </div>
        <LoginForm />
      </div>
    </main>
  )
}
