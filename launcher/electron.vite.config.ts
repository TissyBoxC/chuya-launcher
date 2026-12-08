import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { buildContentSecurityPolicy } from './src/main/csp'

export default defineConfig(({ command }) => {
  const development = command === 'serve'
  const contentSecurityPolicy = buildContentSecurityPolicy(development)
  return {
    main: {
      plugins: [externalizeDepsPlugin()],
      build: {
        rollupOptions: {
          input: resolve(__dirname, 'src/main/index.ts')
        }
      }
    },
    preload: {
      plugins: [externalizeDepsPlugin()],
      build: {
        rollupOptions: {
          input: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    },
    renderer: {
      root: resolve(__dirname, 'src/renderer'),
      publicDir: resolve(__dirname, 'resources/brand'),
      base: './',
      plugins: [
        react(),
        {
          name: 'chuya-content-security-policy',
          transformIndexHtml() {
            return [
              {
                tag: 'meta',
                attrs: {
                  'http-equiv': 'Content-Security-Policy',
                  content: contentSecurityPolicy
                },
                injectTo: 'head-prepend'
              }
            ]
          }
        }
      ],
      resolve: {
        alias: {
          '@shared': resolve(__dirname, 'src/shared'),
          '@renderer': resolve(__dirname, 'src/renderer/src')
        }
      },
      build: {
        rollupOptions: {
          input: resolve(__dirname, 'src/renderer/index.html')
        }
      }
    }
  }
})
