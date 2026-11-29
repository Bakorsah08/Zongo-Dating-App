import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
  return {
    // Served from a subpath on GitHub Pages previews (e.g. /Zongo-Dating-App/); '/' everywhere else.
    base: process.env.VITE_BASE_PATH || '/',
    server: {
      port: 3000,
      host: '0.0.0.0',
      // Allow public tunnel URLs (localtunnel, Cloudflare, ngrok, etc.)
      allowedHosts: true as const,
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
