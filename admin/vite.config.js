import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, /api, /uploads and /socket.io are proxied to the backend on :4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
});
