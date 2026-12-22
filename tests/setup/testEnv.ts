// Runs before any test file imports src/config. Forces a fake, local-only environment so
// test runs can never pick up the production .env.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/edenmar_test_dummy';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-0123456789abcdef';
process.env.RESEND_API_KEY = '';
process.env.EXPO_ACCESS_TOKEN = '';
process.env.LAUNCH_NEWS_ENABLED = 'false';
delete process.env.REQUIRED_APP_VERSION;
