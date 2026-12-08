import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    cssCodeSplit: true,
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('node_modules/react/') ||
            normalized.includes('node_modules/react-dom/') ||
            normalized.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('node_modules/framer-motion/')) {
            return 'vendor-motion';
          }
          if (
            normalized.includes('node_modules/recharts/') ||
            normalized.includes('node_modules/victory-vendor/') ||
            normalized.includes('node_modules/d3-')
          ) {
            return 'vendor-charts';
          }
          if (normalized.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
          if (
            normalized.includes('node_modules/firebase/') ||
            normalized.includes('node_modules/@firebase/')
          ) {
            return 'vendor-firebase';
          }
        },
      },
    },
  },
});
