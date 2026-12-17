/** @type {import('next').NextConfig} */
const { loadEnvConfig } = require('@next/env');

loadEnvConfig(process.cwd());

const buildVersion = process.env.VER || '1.0.0';

const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_VER: buildVersion,
  },
  // Ensure proper static file serving
  trailingSlash: false,
  // Ensure proper asset handling
  assetPrefix: '',
  basePath: '',
  // Enable standalone output for Docker
  output: 'standalone',
  // Turbo Pack configuration (replaces webpack)
  turbopack: {
    // Turbo Pack specific configuration can be added here if needed
  },
  experimental: {
    optimizeCss: false, // Disable CSS optimization to fix loading issues
  },
  reactCompiler: true,
}

module.exports = nextConfig



