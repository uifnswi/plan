import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // 한글 PDF의 글꼴 정보와 스캔한 책의 이미지 해독기. pdf.js가 필요할 때 받는다.
    viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((dir) => ({
        src: `node_modules/pdfjs-dist/${dir}/*`, dest: `pdfjs/${dir}`, rename: { stripBase: true as const },
      })),
    }),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: '학습 플래너',
        short_name: '플래너',
        description: '목표와 교재에 맞춰 매일의 학습 계획을 세우고 조정합니다.',
        lang: 'ko',
        display: 'standalone',
        start_url: '/',
        background_color: '#FAFAF8',
        theme_color: '#FAFAF8',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['/study-push.js'],
        // 글꼴은 100개 가까이로 나뉘어 있어 쓰인 것만 저장한다.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        globIgnores: ['pdfjs/**'],
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [{ urlPattern: /\.woff2$/, handler: 'CacheFirst', options: { cacheName: 'fonts' } }],
      },
    }),
  ],
  // 처음 PDF를 열 때 개발 서버가 새로고침하면 넣은 파일이 사라지므로 미리 준비한다.
  optimizeDeps: { include: ['pdfjs-dist/legacy/build/pdf.mjs'] },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
