import { setupServer } from 'msw/node'

// The fake API for component tests. No handlers by default: tests add them with server.use().
export const server = setupServer()
