import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'presentation-route',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/presentation' || req.url === '/presentation/') {
            req.url = '/presentation/index.html';
          }
          next();
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        // Chart, formula and 3D code splits by itself with the pages that import it lazily.
        manualChunks(id) {
          if (/node_modules\/leaflet\//.test(id)) return 'leaflet';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
