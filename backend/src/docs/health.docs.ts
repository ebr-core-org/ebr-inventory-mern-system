import { int, bool, json, jsonExamples, obj, oneOf, orNull, str, time, endpoint, type Paths } from './helpers';
import { NOW } from './samples';

const schema = obj({
  status: oneOf(['ok', 'degraded']),
  api: oneOf(['up']),
  db: oneOf(['connected', 'disconnected', 'connecting', 'disconnecting', 'unknown']),
  uptime: int('Seconds since the server started.'),
  timestamp: time("The server's time now."),
  clock: obj({
    ok: orNull(bool(), 'False when the clock is more than 2 minutes off. null: not checked yet, or the check failed.'),
    driftMs: orNull(int(), 'How far ahead of the database clock this server is, in milliseconds.'),
    checkedAt: orNull(time()),
    timeZone: str(),
  }),
});
const healthy = {
  status: 'ok',
  api: 'up',
  db: 'connected',
  uptime: 5321,
  timestamp: NOW,
  clock: { ok: true, driftMs: 42, checkedAt: '2026-12-23T02:10:00.000Z', timeZone: 'Asia/Manila' },
};

export const healthPaths: Paths = {
  '/api/health': {
    get: endpoint({
      tag: 'Health',
      id: 'getHealth',
      summary: 'Check the API and database',
      about: `
Says whether the API is running and connected to the database. Start here when nothing else works.

The \`clock\` part compares the server's clock with the database's every 10 minutes. A wrong clock would put wrong dates on new entries, so the app shows a warning.`,
      responses: {
        200: json('Everything is working.', schema, healthy),
        503: jsonExamples("The API is up, but it can't reach the database. Same fields, with the problem in `db`.", schema, {
          'Database disconnected': { ...healthy, status: 'degraded', db: 'disconnected' },
        }),
      },
    }),
  },
};
