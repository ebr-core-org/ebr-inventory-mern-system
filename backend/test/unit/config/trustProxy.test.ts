import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { parseTrustProxy } = require('../../../src/config/env') as typeof import('../../../src/config/env');

describe('parseTrustProxy (TRUST_PROXY)', () => {
  it('trusts one proxy in production when unset (Render)', () => {
    expect(parseTrustProxy(undefined, 'production')).toBe(1);
    expect(parseTrustProxy('', 'production')).toBe(1);
  });

  it('trusts no proxy elsewhere when unset', () => {
    expect(parseTrustProxy(undefined, 'development')).toBe(false);
    expect(parseTrustProxy(undefined, 'test')).toBe(false);
  });

  it('reads a number of proxies', () => {
    expect(parseTrustProxy('2', 'production')).toBe(2);
    expect(parseTrustProxy(' 1 ', 'development')).toBe(1);
  });

  it('turns it off with 0 or false', () => {
    expect(parseTrustProxy('0', 'production')).toBe(false);
    expect(parseTrustProxy('false', 'production')).toBe(false);
  });

  it('passes addresses and names through to Express', () => {
    expect(parseTrustProxy('loopback, 10.0.0.0/8', 'production')).toBe('loopback, 10.0.0.0/8');
  });

  it('refuses true, which would let anyone pick their own IP address', () => {
    expect(() => parseTrustProxy('true', 'production')).toThrow(/TRUST_PROXY/);
  });
});
