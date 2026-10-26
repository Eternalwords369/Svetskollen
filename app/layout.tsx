import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://app.svetskollen.se'),
  title: { default: 'Svetskollen', template: '%s – Svetskollen' },
  description: 'Digital egenkontroll för svets- och legoverkstäder',
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#17191c' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="sv">
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  )
}
