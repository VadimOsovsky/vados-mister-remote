import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: process.env.VITE_PAGES_BASE || '/',
  server: {
    proxy: {
      '/api/playroom/nes-video': `http://${loadEnv(mode, '.', 'VITE_').VITE_WIZZO_ADDRESS || '192.168.0.118'}:8183`,
      '/api/playroom/artwork': `http://${loadEnv(mode, '.', 'VITE_').VITE_WIZZO_ADDRESS || '192.168.0.118'}:8183`,
      '/api/playroom/cheats': {
        target: `http://${loadEnv(mode, '.', 'VITE_').VITE_WIZZO_ADDRESS || '192.168.0.118'}:8183`,
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: 'assets/index-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      // Pages runs over HTTPS. Keep retiring stale workers on the local HTTP build.
      selfDestroying: !process.env.VITE_PAGES_BASE,
      registerType: 'autoUpdate',
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ['index.html', 'assets/**/*.{js,css,webp,png}', 'pwa-*.png', 'apple-touch-icon.png', 'favicon.png'],
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.destination === 'image' && (
              url.hash === '#collection-cover' ||
              (url.searchParams.get('collection-cover') === '1' &&
                /^\/api\/playroom\/artwork\/[a-f0-9]{64}\.webp$/.test(url.pathname))
            ),
            handler: 'NetworkFirst',
            options: {
              fetchOptions: { cache: 'no-cache' },
              cacheName: 'collection-cover-previews',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 50 },
            },
          },
        ],
      },
      manifest: {
        name: 'Mister Playroom',
        short_name: 'Playroom',
        description: 'Remote control for MiSTer FPGA',
        theme_color: '#e7e8e4',
        background_color: '#e7e8e4',
        display: 'standalone',
        id: './',
        start_url: './',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
}))
