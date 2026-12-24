import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'

function supabaseOrigins(): { http: string[]; ws: string[] } {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  if (!raw) return { http: [], ws: [] }
  try {
    const url = new URL(raw)
    const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    return { http: [url.origin], ws: [`${wsProtocol}//${url.host}`] }
  } catch {
    return { http: [], ws: [] }
  }
}

// Report-Only: webbläsaren loggar överträdelser utan att blockera. Innan policyn
// görs tvingande: gå igenom inloggning, foto, signatur, PDF och Supabase-anrop
// och kontrollera att konsolen saknar CSP-rapporter.
function contentSecurityPolicyReportOnly(): string {
  const supabase = supabaseOrigins()
  const connect = ["'self'", 'data:', 'blob:', ...supabase.http, ...supabase.ws]
  const img = ["'self'", 'data:', 'blob:', ...supabase.http]
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img.join(' ')}`,
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
  ].join('; ')
}

const nextConfig: NextConfig = {
  // react-pdf använder Node-API:er och ska inte buntas.
  serverExternalPackages: ['@react-pdf/renderer'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Kameran används för foton av märkning och svetsar.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicyReportOnly() },
        ],
      },
    ]
  },
}

export default nextConfig
