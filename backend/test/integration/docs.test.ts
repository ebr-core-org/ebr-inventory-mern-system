// The API docs page (src/docs/mount.ts): in development only, with its own CSP.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const express = require('express') as typeof import('express');
const { mountDocs } = require('../../src/docs/mount') as typeof import('../../src/docs/mount');
const { securityHeaders } = require('../../src/config/security') as typeof import('../../src/config/security');
const { notFound } = require('../../src/middleware/error') as typeof import('../../src/middleware/error');

// The app's own order: security headers, docs, then "not found".
function appIn(nodeEnv: string) {
  const app = express();
  app.use(securityHeaders({ production: nodeEnv === 'production' }));
  mountDocs(app, nodeEnv);
  app.get('/api/other', (req, res) => {
    res.json({});
  });
  app.use(notFound);
  return app;
}

describe('in development', () => {
  const app = appIn('development');

  it('shows the docs page', async () => {
    const res = await request(app).get('/api/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('EBR Inventory API docs');
  });

  it('sends the document as JSON', async () => {
    const res = await request(app).get('/api/docs.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
  });

  it('allows "Try it out" only for GET', async () => {
    const res = await request(app).get('/api/docs/swagger-ui-init.js');

    expect(res.text).toMatch(/"supportedSubmitMethods":\s*\[\s*"get"\s*\]/);
  });

  it("has its own CSP, which doesn't report to Sentry", async () => {
    const res = await request(app).get('/api/docs/');

    expect(res.headers['content-security-policy-report-only']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("style-src 'self' 'unsafe-inline'");
    expect(res.headers['content-security-policy']).not.toMatch(/report-uri|script-src[^;]*unsafe/);
  });

  it("leaves the other pages' CSP alone", async () => {
    const res = await request(app).get('/api/other');

    expect(res.headers['content-security-policy']).toBeUndefined();
    expect(res.headers['content-security-policy-report-only']).toBeDefined();
  });
});

describe.each(['production', 'test', 'staging', ''])('when NODE_ENV is "%s"', (nodeEnv) => {
  it.each(['/api/docs', '/api/docs/', '/api/docs.json', '/api/docs/swagger-ui-init.js'])('%s does not exist', async (url) => {
    expect((await request(appIn(nodeEnv)).get(url)).status).toBe(404);
  });
});
