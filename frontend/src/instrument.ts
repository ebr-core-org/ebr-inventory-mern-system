import * as Sentry from "@sentry/react";

Sentry.init({
  dsn: "https://02a1be61598947a8475c14634775e6a1@o4512558118731776.ingest.us.sentry.io/4512558132232192",
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  // Tracing
  // Performance data for 20% of page loads in production (enough to spot slow pages without
  // using up the Sentry quota), and for every page load in development.
  tracesSampleRate: import.meta.env.PROD ? 0.2 : 1.0,
  // Requests that carry the trace headers: the app's own API, which the backend serves on the
  // same origin under /api (Sentry matches the path of same-origin requests).
  tracePropagationTargets: [/^\/api\//],
  // Session Replay
  // Capture 10% of all sessions, plus 100% of sessions with an error.
  // You may want to capture 100% of sessions while in development.
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});
