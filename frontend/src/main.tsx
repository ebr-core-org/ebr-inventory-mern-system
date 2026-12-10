// Sentry must start before anything else so it can catch errors from the first render.
import './instrument'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as Sentry from '@sentry/react'
import './index.css'
import App from './App'

// React 19 hands the errors it catches to these hooks instead of throwing them, so pass them to Sentry.
// index.html always has the #root element.
createRoot(document.getElementById('root')!, {
  // Errors no error boundary caught (the app crashed).
  onUncaughtError: Sentry.reactErrorHandler((error, errorInfo) => {
    console.warn('Uncaught error', error, errorInfo.componentStack)
  }),
  // Errors an error boundary caught.
  onCaughtError: Sentry.reactErrorHandler(),
  // Errors React recovered from by itself.
  onRecoverableError: Sentry.reactErrorHandler(),
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
