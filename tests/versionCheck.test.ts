import { describe, it, expect } from 'vitest';
import { compareVersions } from '../src/middleware/versionCheck.js';

describe('compareVersions (minimum app version)', () => {
  it('orders numerically, not as text', () => {
    expect(compareVersions('1.0.134', '1.0.133')).toBeGreaterThan(0);
    expect(compareVersions('1.0.99', '1.0.133')).toBeLessThan(0);
    expect(compareVersions('1.1.0', '1.0.133')).toBeGreaterThan(0);
    expect(compareVersions('1.0.133', '1.0.133')).toBe(0);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
  });
  it('treats malformed versions as not comparable', () => {
    expect(compareVersions('abc', '1.0.133')).toBeNaN();
    expect(compareVersions('1.0.133-beta', '1.0.133')).toBeNaN();
  });
});
