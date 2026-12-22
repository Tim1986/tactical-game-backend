import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Fake local env, set before src/config loads (which then skips dotenv and runs the guard).
    setupFiles: ['tests/setup/testEnv.ts'],
    // The sim-driven tests (exploit battery ~100ms/game) and the supertest suites blow the 5s default whenever the
    // machine is busy (other worktrees building, load average >100): a timeout is not a regression. Real hangs
    // still fail, just later.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // supertest binds an ephemeral port per request; on a busy dev box (other agents' dev servers/expo) a request
    // occasionally lands on a foreign listener and comes back as a stray 404 / 'socket hang up' in a random
    // supertest file (seen: campaignProgress, friends*, steamAuth; never reproducible alone). A failure that
    // repeats 3 times in a row is still a real failure.
    retry: 2,
    coverage: {
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
    },
  },
});
