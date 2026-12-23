// Building blocks for the API docs (see index.ts). They keep each endpoint's entry short, and add
// what every endpoint shares: sign-in, permissions and the cost center header.

export type Schema = Record<string, unknown>;
type Example = unknown;
type Examples = Record<string, Example>;
type HttpMethod = 'get' | 'post' | 'patch' | 'delete';
export type Paths = Record<string, Partial<Record<HttpMethod, Schema>>>;

// ---- Schemas ----

export const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
export const str = (description?: string, more: Schema = {}): Schema => ({ type: 'string', ...(description && { description }), ...more });
export const int = (description?: string, more: Schema = {}): Schema => ({ type: 'integer', ...(description && { description }), ...more });
export const bool = (description?: string): Schema => ({ type: 'boolean', ...(description && { description }) });
export const oneOf = (values: readonly string[], description?: string): Schema => str(description, { enum: [...values] });
export const list = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description && { description }) });
export const orNull = (schema: Schema, description?: string): Schema => ({
  anyOf: [schema, { type: 'null' }],
  ...(description && { description }),
});
export const id = (description?: string) => str(description, { pattern: '^[0-9a-f]{24}$' });
export const time = (description?: string) => str(description, { format: 'date-time' });
// Calendar days are saved, and sent back, as midnight UTC.
export const day = (description?: string) => str(description ?? 'A calendar day, sent as midnight UTC.', { format: 'date-time' });

// A response object: every field is always there except the `optional` ones, and there are no others
// (test/integration/docs-responses.test.ts checks real responses against this).
export const obj = (properties: Record<string, Schema>, optional: string[] = [], description?: string): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
  additionalProperties: false,
  ...(description && { description }),
});

// A request body object. The API ignores fields it doesn't know.
export const input = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  ...(required.length && { required }),
});

// ---- Parameters ----

export const query = (name: string, description: string, schema: Schema = { type: 'string' }, more: Schema = {}): Schema => ({
  name,
  in: 'query',
  description,
  schema,
  ...more,
});
// ?name=A&name=B
export const repeatable = (name: string, description: string, items: Schema = { type: 'string' }) =>
  query(name, `${description} Repeat it for several: \`?${name}=A&${name}=B\`.`, list(items), { style: 'form', explode: true });
export const dayQuery = (name: string, description: string) => query(name, `${description} Format: \`YYYY-MM-DD\`.`, { type: 'string', format: 'date' });
export const path = (name: string, description: string, example: string): Schema => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string' },
  example,
});
export const header = (name: string, description: string, schema: Schema = { type: 'string' }): Schema => ({ name, in: 'header', description, schema });
export const pageQueries = (defaultLimit: number, maxLimit: number) => [
  query('page', 'Page number, from 1. Anything invalid counts as 1.', int(undefined, { minimum: 1, default: 1 })),
  query('limit', `Rows per page. More than ${maxLimit} counts as ${maxLimit}.`, int(undefined, { minimum: 1, maximum: maxLimit, default: defaultLimit })),
];

// ---- Requests and responses ----

const named = (examples: Examples) => Object.fromEntries(Object.entries(examples).map(([summary, value]) => [summary.replace(/[^A-Za-z0-9]+/g, '-'), { summary, value }]));

// JSON with one sample, or several named ones.
const jsonContent = (schema: Schema, samples: { example: Example } | { examples: Examples }) => ({
  'application/json': { schema, ...('examples' in samples ? { examples: named(samples.examples) } : { example: samples.example }) },
});

export const json = (description: string, schema: Schema, example: Example): Schema => ({ description, content: jsonContent(schema, { example }) });
export const jsonExamples = (description: string, schema: Schema, examples: Examples): Schema => ({
  description,
  content: jsonContent(schema, { examples }),
});

export const jsonBody = (schema: Schema, examples: Examples, required = true): Schema => ({ required, content: jsonContent(schema, { examples }) });

export const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const excel = (fileName: string): Schema => ({
  description: 'An Excel file (`.xlsx`), **not JSON**. Errors are still JSON.',
  headers: {
    'Content-Disposition': { description: 'Carries the file name.', schema: { type: 'string' }, example: `attachment; filename=${fileName}` },
  },
  content: { [EXCEL]: { schema: { type: 'string', format: 'binary' } } },
});

const REASONS: Record<number, string> = {
  400: 'Something in the request is missing or not valid.',
  401: 'Not signed in.',
  403: 'Signed in, but not allowed.',
  404: 'Not found.',
  409: "Valid, but it clashes with what's already saved.",
};

// { 'When it happens': 'The message' }
const errorResponse = (status: number, messages: Record<string, string>) =>
  jsonExamples(
    REASONS[status],
    ref('Error'),
    Object.fromEntries(Object.entries(messages).map(([when, message]) => [when, { message }])),
  );

// ---- Endpoints ----

interface Endpoint {
  tag: string;
  // Unique name for the endpoint: the controller function it runs.
  id: string;
  summary: string;
  // Who may call it. Left out: anyone, signed in or not.
  who?: string;
  // Works on one cost center's data, picked with X-Cost-Center.
  costCenter?: boolean;
  // How it works, as Markdown.
  about: string;
  params?: Schema[];
  body?: Schema;
  // Status -> response. Use json(), jsonExamples() or excel().
  responses: Record<number, Schema>;
  // Status -> { 'When it happens': 'The message' }. The shared ones are added by endpoint().
  errors?: Record<number, Record<string, string>>;
}

const COST_CENTER = { $ref: '#/components/parameters/CostCenter' };

export function endpoint({ tag, id: operationId, summary, who, costCenter, about, params = [], body, responses, errors = {} }: Endpoint): Schema {
  const all: Record<number, Record<string, string>> = { ...errors };
  if (costCenter) {
    all[400] = { ...all[400], 'Unknown cost center (admins)': 'Unknown cost center: mars' };
    all[403] = { ...all[403], "Someone else's cost center": "You don't have access to that cost center" };
  }
  // "Anyone signed in" needs no permission, so it can't be refused for one.
  if (who && !who.startsWith('Anyone')) all[403] = { 'Missing permission': 'You do not have access to this action', ...all[403] };

  const access = [
    `**Who can call it:** ${who ?? 'Anyone, no sign-in needed.'}`,
    costCenter && '**Cost center:** works only on the one picked with `X-Cost-Center`.',
  ];
  return {
    tags: [tag],
    operationId,
    summary,
    description: [access.filter(Boolean).join('<br>'), about.trim()].join('\n\n'),
    ...(!who && { security: [] }),
    parameters: [...(costCenter ? [COST_CENTER] : []), ...params],
    ...(body && { requestBody: body }),
    responses: {
      ...responses,
      ...Object.fromEntries(Object.entries(all).map(([status, messages]) => [status, errorResponse(Number(status), messages)])),
      ...(who && { 401: { $ref: '#/components/responses/NotSignedIn' } }),
    },
  };
}
