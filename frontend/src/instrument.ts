import * as Sentry from "@sentry/react";

Sentry.init({
  dsn: "https://02a1be61598947a8475c14634775e6a1@o4512558118731776.ingest.us.sentry.io/4512558132232192",
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  // Tracing
  // Capture 100% of spans. Reduce this value in production.
  tracesSampleRate: 1.0,
  // Set 'tracePropagationTargets' to control for which URLs distributed tracing should be enabled
  tracePropagationTargets: ["localhost", /^https:\/\/yourserver\.io\/api/],
  // Session Replay
  // Capture 10% of all sessions, plus 100% of sessions with an error.
  // You may want to capture 100% of sessions while in development.
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});
