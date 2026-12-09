import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.js'

// Tests run in a simulated browser (jsdom): no real browser, server or database is used.
// Test files sit next to the code they test: src/**/*.test.{js,jsx,ts,tsx}.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{js,jsx,ts,tsx}'],
      setupFiles: ['test/setup.js'],
      restoreMocks: true,
    },
  }),
)
