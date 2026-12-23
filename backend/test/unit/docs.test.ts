// The API docs (src/docs, shown at /api/docs in development) must keep up with the routes. Added,
// renamed or removed an endpoint? Update its file in src/docs.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';
import { doc, operations, schemaErrors } from '../helpers/openapi';

const require = createRequire(import.meta.url);
const src = path.join(__dirname, '../../src');

// Every route the app has, as "GET /api/items/{id}", read from app.ts and the route files.
function appRoutes() {
  const app = fs.readFileSync(path.join(src, 'app.ts'), 'utf8');
  const files = new Map([...app.matchAll(/^import (\w+) from '\.\/(routes\/[\w.]+)';/gm)].map(([, name, file]) => [name, file]));
  const mounts = [...app.matchAll(/^app\.use\('(\/api\/[\w-]+)', (\w+)\);/gm)];
  // A route file that isn't mounted in the usual way would be missed below.
  expect(mounts).toHaveLength(files.size);
  expect(files.size).toBe(fs.readdirSync(path.join(src, 'routes')).length);

  return mounts.flatMap(([, prefix, name]) => {
    const router = require(path.join(src, files.get(name)!)) as { stack: { route?: { path: string; stack: { method: string }[] } }[] };
    return router.stack
      .filter((layer) => layer.route)
      .flatMap(({ route }) => {
        const url = (prefix + route!.path).replace(/\/$/, '').replace(/:(\w+)/g, '{$1}');
        return [...new Set(route!.stack.map((handler) => handler.method))].map((method) => `${method.toUpperCase()} ${url}`);
      });
  });
}

describe('the API docs', () => {
  it('cover every route, and no route that no longer exists', () => {
    const routes = appRoutes();

    expect(routes.length).toBeGreaterThan(50);
    expect(operations.map((o) => o.name).sort()).toEqual(routes.sort());
  });

  it('are a valid OpenAPI document', async () => {
    // A copy: the parser changes what it's given.
    await expect(SwaggerParser.validate(JSON.parse(JSON.stringify(doc)))).resolves.toBeDefined();
  });

  it('use only the listed tags, and every one of them', () => {
    const used = new Set(operations.flatMap(({ operation }) => operation.tags));

    expect([...used].sort()).toEqual(doc.tags.map((t: { name: string }) => t.name).sort());
  });
});

describe.each(operations)('$name', ({ path: url, operation }) => {
  it('has instructions, and says who can call it', () => {
    expect(operation.summary).toBeTruthy();
    expect(operation.description).toMatch(/^\*\*Who can call it:\*\* \S/);
    // More than the "who can call it" part.
    expect(operation.description.split('\n\n').slice(1).join('').length).toBeGreaterThan(40);
  });

  it('has a success response, and every parameter in its address', () => {
    expect(Object.keys(operation.responses).some((status) => status.startsWith('2'))).toBe(true);
    const inPath = operation.parameters.filter((p: { in?: string }) => p.in === 'path').map((p: { name: string }) => p.name);
    expect(inPath).toEqual([...url.matchAll(/\{(\w+)\}/g)].map(([, name]) => name));
  });

  it('has JSON samples that match the documented fields', () => {
    const contents = [operation.requestBody, ...Object.values(operation.responses as Record<string, any>)]
      .map((part) => part?.content?.['application/json'])
      .filter(Boolean);

    for (const { schema, example, examples } of contents) {
      const samples = examples ? Object.values(examples as Record<string, { value: unknown }>).map((e) => e.value) : [example];
      expect(samples.length).toBeGreaterThan(0);
      for (const sample of samples) {
        expect(sample).toBeDefined();
        expect(schemaErrors(schema, sample), JSON.stringify(sample)).toEqual([]);
      }
    }
  });
});
