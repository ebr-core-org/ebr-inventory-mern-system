import { endpoint, type Paths } from './helpers';
import { ITEM_ID } from './samples';

const data = {
  itemId: ITEM_ID,
  activity: { kind: 'transaction', type: 'OUT', quantity: 10, actorName: 'Sample Clerk', itemCode: '2.25-17 TUBE' },
  sourceClientId: 'tab-1f3a',
  costCenter: 'servitek',
};

export const eventsPaths: Paths = {
  '/api/events': {
    get: endpoint({
      tag: 'Live updates',
      id: 'streamEvents',
      summary: 'Listen for changes as they happen',
      who: 'Anyone signed in. Each user only gets events they may see.',
      costCenter: true,
      about: `
**Don't press Execute on this one:** the response never ends, so this page would wait forever. Use the browser instead:

\`\`\`js
const events = new EventSource('/api/events');
events.addEventListener('item-changed', (e) => console.log(JSON.parse(e.data)));
\`\`\`

This is a Server-Sent Events stream: a response that stays open while the server adds to it.

- There is one kind of event, \`item-changed\`. It says **that** something changed. Fetch the data again to get the new values.
- Events come for **every** cost center the user may open, whatever \`X-Cost-Center\` says. Check \`costCenter\` in the data and skip the ones you aren't showing.
- A \`: ping\` line comes every 25 seconds to keep the connection open. The browser ignores it.
- After a drop, the browser reconnects by itself in 3 seconds.
- Signing out, or a change to the user's access, closes the stream.

**What can be in the data.** Only \`costCenter\` is always there:

| Field | Meaning |
|---|---|
| \`itemId\` | \`_id\` of the item that changed |
| \`batch\`, \`count\` | A batch action, and how many items it changed |
| \`imported\` / \`importUndone\` | Items an Excel import added, or undoing it removed |
| \`activity\` | What to tell the user. \`kind\` is \`item\`, \`import\`, \`import_undo\`, \`transaction\`, \`edit\`, \`release\`, \`cancel\`, \`rollback\`, \`adjust\` or \`transfer\` |
| \`sourceClientId\` | The \`X-Client-Id\` header of the request that made the change, so a tab can ignore its own |`,
      responses: {
        200: {
          description: 'An open stream of text, **not JSON**. Each `data:` line holds one JSON object.',
          content: {
            'text/event-stream': {
              schema: { type: 'string' },
              example: `retry: 3000\n\nevent: item-changed\ndata: ${JSON.stringify(data)}\n\n: ping\n\n`,
            },
          },
        },
      },
    }),
  },
};
