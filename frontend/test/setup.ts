/// <reference types="node" />
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { server } from './server'

// The office's time zone, so "today" in tests matches what the users see.
process.env.TZ = 'Asia/Manila'

// Fake API (MSW): each test file adds the responses it needs with server.use(...).
// A request nobody answers fails the test, so nothing can reach a real server.
// (MSW 3 calls this option onUnhandledFrame; the old onUnhandledRequest was ignored, so it only warned.)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  cleanup()
  server.resetHandlers()
})
afterAll(() => server.close())

// jsdom has no modal <dialog> yet (components/ui/ConfirmDialog.jsx uses one).
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open')
  }
}
