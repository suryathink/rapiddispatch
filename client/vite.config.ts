import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Vite modes: `vite` (dev server) loads .env.development, `vite build` loads .env.production.
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') {
    // A production build without an API URL would silently call localhost from users' browsers.
    const { VITE_API_URL } = loadEnv(mode, process.cwd(), 'VITE_');
    if (!VITE_API_URL) {
      throw new Error('VITE_API_URL is missing. Set it in client/.env.production (or in the Vercel project settings).');
    }
  }

  return {
    plugins: [react()],
    resolve: {
      // '@/lib/api' → src/lib/api. Must match "paths" in tsconfig.app.json.
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  };
});
