import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { testEnv } from './tests/env'

export default defineConfig({
  resolve: { alias: { '@payload-config': path.resolve('src/payload.config.ts'), '@': path.resolve('src') } },
  test: {
    include: ['tests/**/*.test.ts'],
    env: testEnv,
    globalSetup: './tests/setup.ts',
    setupFiles: ['./tests/stripe-mock.ts'],
    fileParallelism: false, // the files share one database
    testTimeout: 30_000,
    hookTimeout: 60_000,
    server: { deps: { inline: [/@payloadcms/] } },
  },
})
