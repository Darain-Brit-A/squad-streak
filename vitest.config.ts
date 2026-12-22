import { defineConfig } from 'vitest/config'

// Each test boots a fresh in-memory Postgres, which can be slow on a busy machine.
export default defineConfig({ test: { hookTimeout: 60000, testTimeout: 60000 } })
