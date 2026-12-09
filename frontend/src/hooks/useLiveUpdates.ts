import { useEffect, useRef } from 'react'
import { getRequestCostCenter } from '../api/client'
import type { TransactionType } from '../api/types'

// What another PC's save tells this tab ("item-changed" events from backend services/events.service.js),
// or { reconnected: true } after a dropped connection comes back.
export interface LiveChange {
  reconnected?: boolean
  itemId?: string
  // Excel import / Undo import: how many items were added or removed.
  imported?: number
  importUndone?: number
  // The cost center the change happened in.
  costCenter?: string
  // The tab that made the change (api/client.js CLIENT_ID).
  sourceClientId?: string
  // For the "[name] has added ..." notice (components/layout/ActivityToasts.jsx).
  activity?: LiveActivity
}

// What happened, for the notice. Which fields are set depends on kind (backend controllers'
// broadcast and announce calls).
export interface LiveActivity {
  kind: string
  actorName?: string
  // transaction, rollback, edit: the entry's type and quantity.
  type?: TransactionType
  quantity?: number
  itemCode?: string
  // item: the new item's ID.
  itemId?: string
  // adjust: the change the count made.
  adjustment?: number
  // transfer
  fromCostCenter?: string
  toCostCenter?: string
  lineCount?: number
  totalOut?: number
  totalIn?: number
  // import, import_undo: how many items.
  count?: number
}

type Listener = (change: LiveChange) => void

const EVENTS_URL = `${import.meta.env.VITE_API_URL || '/api'}/events`

// One connection per tab, shared by every component that listens. Browsers allow only
// about 6 open connections per site over HTTP/1.1, so each listener must not open its own.
const listeners = new Set<Listener>()
let source: EventSource | null = null

function connect() {
  source = new EventSource(EVENTS_URL, { withCredentials: true })
  let hasConnected = false

  source.onopen = () => {
    // Changes may have been missed while the connection was down.
    if (hasConnected) listeners.forEach((listener) => listener({ reconnected: true }))
    hasConnected = true
  }
  source.addEventListener('item-changed', (event) => {
    const change: LiveChange = JSON.parse(event.data)
    // Admins hear about every cost center; only the one on screen matters.
    if (change.costCenter && change.costCenter !== getRequestCostCenter()) return
    listeners.forEach((listener) => listener(change))
  })
}

// Listens to the server's change stream (Server-Sent Events).
// Calls onChange({ itemId }) when an item or its transactions change on any PC, and
// onChange({ reconnected: true }) after a dropped connection comes back.
// The browser reconnects by itself.
export function useLiveUpdates(onChange: Listener) {
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const listener: Listener = (change) => onChangeRef.current(change)
    listeners.add(listener)
    // A closed source means the server refused it (e.g. the session expired); start over.
    if (!source || source.readyState === EventSource.CLOSED) connect()

    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        source!.close()
        source = null
      }
    }
  }, [])
}
