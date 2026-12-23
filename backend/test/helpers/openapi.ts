import { createRequire } from 'node:module';
import Ajv2020 from 'ajv/dist/2020';

const require = createRequire(import.meta.url);
const { openApiDocument } = require('../../src/docs/index') as typeof import('../../src/docs/index');

// Any part of the API docs, loosely typed: the tests walk through it.
type Node = Record<string, any>;
export const doc = openApiDocument as Node;

// strict off: OpenAPI adds keywords plain JSON Schema doesn't know (example).
const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
ajv.addSchema({ $id: 'docs', components: doc.components });

// Schemas point at '#/components/...', which is inside the document above.
const inDocument = (schema: unknown) => JSON.parse(JSON.stringify(schema).replaceAll('"#/components/', '"docs#/components/'));

// What's wrong with `value` for a documented schema: [] when it fits.
export function schemaErrors(schema: unknown, value: unknown): string[] {
  const validate = ajv.compile(inDocument(schema));
  if (validate(value)) return [];
  return validate.errors!.map((e) => `${e.instancePath || '/'} ${e.message} ${JSON.stringify(e.params)}`);
}

// Every documented endpoint.
export const operations: { name: string; method: string; path: string; operation: Node }[] = Object.entries(doc.paths as Node).flatMap(([path, methods]) =>
  Object.entries(methods as Node).map(([method, operation]) => ({ name: `${method.toUpperCase()} ${path}`, method, path, operation })),
);
export const operationById = (id: string): Node => {
  const found = operations.find(({ operation }) => operation.operationId === id);
  if (!found) throw new Error(`No documented endpoint is called ${id}`);
  return found.operation;
};
