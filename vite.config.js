import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths: the same build runs from a web folder, inside the Tauri EXE and the Capacitor APK.
  base: './',
  build: {
    chunkSizeWarningLimit: 2000, // mathjs + nerdamer are large but load once and work offline
  },
  server: { strictPort: true },
});
