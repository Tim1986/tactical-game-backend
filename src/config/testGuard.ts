// Test-only safety net: when running under vitest, refuse to load config that points at a
// real database or carries real-looking secrets. Never active outside tests.

export function isTestRun(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'test' || !!env.VITEST;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function assertTestEnvSafe(env: NodeJS.ProcessEnv = process.env): void {
  const url = env.DATABASE_URL ?? '';
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error('Test guard: DATABASE_URL is missing or unparseable under test');
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Test guard: DATABASE_URL host "${host}" is not local; refusing to run tests against it`);
  }
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const v = env[key] ?? '';
    if (!v.startsWith('test-')) {
      throw new Error(`Test guard: ${key} does not look like a test secret (must start with "test-")`);
    }
  }
  for (const key of ['RESEND_API_KEY', 'EXPO_ACCESS_TOKEN']) {
    if (env[key]) throw new Error(`Test guard: ${key} must be empty under test`);
  }
}
