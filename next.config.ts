import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // react-pdf använder Node-API:er och ska inte buntas.
  serverExternalPackages: ['@react-pdf/renderer'],
}

export default nextConfig
