import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const { version: pdfVersion } = JSON.parse(readFileSync(new URL('./node_modules/pdfjs-dist/package.json', import.meta.url), 'utf8')) as { version: string }

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // 한글 PDF의 글꼴 정보와 스캔한 책의 이미지 해독기. pdf.js가 필요할 때 받는다.
    viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((dir) => ({
        src: `node_modules/pdfjs-dist/${dir}/*`, dest: `pdfjs/${pdfVersion}/${dir}`, rename: { stripBase: true as const },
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
        // 처음 여는 화면과 UI 공용 자산만 설치 때 미리 받는다.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png}'],
        globIgnores: [
          'pdfjs/**',
          '**/{CalendarPage,ReportPage,ReaderPage,MaterialEditor,TaskEditor,FileViewer,LessonView,VideoFrame,PdfView,pdf,pdf.worker.min,browser}-*.{js,mjs,css}',
        ],
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [
          // 큰 화면과 파일 도구는 사용자가 연 버전을 그때 기기에 저장한다.
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/.+\.(js|mjs|css)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'planner-visited-assets', expiration: { maxEntries: 80 } },
          },
          { urlPattern: /\.woff2$/, handler: 'CacheFirst', options: { cacheName: 'fonts' } },
          // 기기에 저장한 PDF를 오프라인에서도 그릴 수 있게 한다.
          { urlPattern: /\/pdfjs\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'pdf-assets' } },
        ],
      },
    }),
  ],
  // 처음 PDF를 열 때 개발 서버가 새로고침하면 넣은 파일이 사라지므로 미리 준비한다.
  optimizeDeps: { include: ['pdfjs-dist/legacy/build/pdf.mjs'] },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
