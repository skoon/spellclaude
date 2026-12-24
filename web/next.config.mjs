import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A pure client-side game: no server, deployable as static files.
  output: 'export',
  basePath: "/spellclaude",
  images: { unoptimized: true },
  // The engine lives in ../src and is compiled as part of this app.
  experimental: { externalDir: true },
  // The app compiles code from the repository root, which has its own lockfile.
  outputFileTracingRoot: fileURLToPath(new URL('..', import.meta.url)),
  webpack: (config) => {
    config.resolve.alias['@engine'] = fileURLToPath(new URL('../src', import.meta.url));
    return config;
  },
};

export default nextConfig;
