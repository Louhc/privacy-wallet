import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => {
  if (mode !== 'demo' && mode !== 'native') {
    throw new Error('Choose the demo or native build explicitly.')
  }

  return {
    appType: 'mpa',
    base: './',
    publicDir: false,
    server: {
      host: '127.0.0.1',
      port: mode === 'demo' ? 5173 : 1420,
      strictPort: true,
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    build: {
      outDir: `dist/${mode}`,
      emptyOutDir: true,
      rolldownOptions: { input: resolve(import.meta.dirname, `index.${mode}.html`) },
    },
  }
})
