import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { defineConfig } from 'vite';

/** The app version, set in one place: tauri.conf.json. */
const version: string = JSON.parse(fs.readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  server: { watch: { ignored: ['**/src-tauri/**', '**/skill/**'] } },
  build: { chunkSizeWarningLimit: 1500 },
});
