import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativo: la app se sirve desde dentro del APK (https://localhost/).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false },
});
