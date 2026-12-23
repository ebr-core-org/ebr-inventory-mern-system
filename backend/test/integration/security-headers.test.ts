// Security headers (backend/src/config/security.ts): every response tells the browser what the
// page may do. The CSP runs in report-only mode for now (it reports to Sentry, blocks nothing).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const express = require('express') as typeof import('express');
const app = require('../../src/app') as typeof import('../../src/app');
const { securityHeaders } = require('../../src/config/security') as typeof import('../../src/config/security');

const frontend = path.join(__dirname, '../../../frontend');

// "a b; c d e" -> { a: ['b'], c: ['d', 'e'] }
function parseCsp(header: string) {
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...values]) => [name, values]),
  );
}

// The page's Sentry DSN, e.g. https://KEY@HOST/PROJECT
function frontendDsn() {
  const source = fs.readFileSync(path.join(frontend, 'src/instrument.ts'), 'utf8');
  const match = /dsn:\s*["'](https:\/\/(\w+)@([^/]+)\/(\d+))["']/.exec(source);
  if (!match) throw new Error('No Sentry DSN found in frontend/src/instrument.ts');
  return { key: match[2], host: match[3], project: match[4] };
}

// A page, a working API call, an API error and an unknown address.
const paths = ['/', '/api/health', '/api/items', '/api/no-such-route'];

describe('security headers', () => {
  it.each(paths)('are sent on %s', async (url) => {
    const res = await request(app).get(url);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('sends the CSP as report-only, so it blocks nothing yet', async () => {
    const res = await request(app).get('/api/health');

    expect(res.headers['content-security-policy']).toBeUndefined();
    expect(res.headers['content-security-policy-report-only']).toBeDefined();
  });

  it('allows only what the app uses', async () => {
    const { host } = frontendDsn();
    const csp = parseCsp((await request(app).get('/api/health')).headers['content-security-policy-report-only']);

    expect(csp).toMatchObject({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'", `https://${host}`],
      'worker-src': ["'self'", 'blob:'],
      'frame-ancestors': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    });
  });

  it("reports what it would block to the frontend's Sentry project", async () => {
    const { key, host, project } = frontendDsn();
    const csp = parseCsp((await request(app).get('/api/health')).headers['content-security-policy-report-only']);

    expect(csp['report-uri']).toEqual([`https://${host}/api/${project}/security/?sentry_key=${key}`]);
  });

  it('leaves HSTS and upgrade-insecure-requests out outside production (Safari applies them to localhost)', async () => {
    const res = await request(app).get('/api/health');

    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(parseCsp(res.headers['content-security-policy-report-only'])).not.toHaveProperty('upgrade-insecure-requests');
  });

  it('sends HSTS for 1 year in production', async () => {
    const prod = express().use(securityHeaders({ production: true })).get('/', (req, res) => res.send('ok'));

    const res = await request(prod).get('/');

    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(parseCsp(res.headers['content-security-policy-report-only'])).toHaveProperty('upgrade-insecure-requests');
  });
});

describe('frontend/index.html', () => {
  it("has no inline scripts (script-src 'self' would block them)", () => {
    const html = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];

    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scripts) {
      expect(attrs).toMatch(/\bsrc=/);
      expect(body.trim()).toBe('');
    }
  });
});
