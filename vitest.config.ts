import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    // node:sqlite is a Node 22.5+ builtin that Vite's builtin list may not know yet;
    // keep it out of the transform pipeline so Node resolves it directly.
    server: {
      deps: {
        external: [/^node:/],
      },
    },
  },
  ssr: {
    external: ['node:sqlite'],
  },
})
