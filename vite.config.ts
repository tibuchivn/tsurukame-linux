import { svelte } from '@sveltejs/vite-plugin-svelte'
import sveltePreprocess from 'svelte-preprocess'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [svelte({ preprocess: sveltePreprocess() })],
  server: {
    port: 5199,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
  },
})
