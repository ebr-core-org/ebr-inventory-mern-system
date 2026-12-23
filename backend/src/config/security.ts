import helmet from 'helmet';
import type { RequestHandler } from 'express';

// Security headers for every response (pages, assets, API, errors), set by Helmet. They tell the
// browser what the page may do: which scripts may run, where it may send data, that it may not be
// shown inside another site's frame, and (in production) to always use HTTPS.
//
// ADDING AN OUTSIDE SERVICE (a CDN, analytics, another font or API)? Add its address to the
// directives below, or browsers will refuse it once blocking is on. Check with the built app
// (npm run build in frontend, then open the backend's port): the Vite dev server doesn't send these.

// Phase 1: the CSP only reports what it would block (to Sentry) and blocks nothing.
// Phase 2, 2 weeks after release if Sentry shows nothing unexpected: set this to false (and update
// test/integration/security-headers.test.ts) so the same CSP blocks for real.
// While report-only, browsers ignore frame-ancestors; X-Frame-Options: DENY still stops framing.
export const CSP_REPORT_ONLY = true;

// The frontend's Sentry project, from the DSN in frontend/src/instrument.ts (the tests check they match).
const SENTRY_HOST = 'o4512558118731776.ingest.us.sentry.io';
const SENTRY_PROJECT = '4512558132232192';
const SENTRY_KEY = '02a1be61598947a8475c14634775e6a1';

export function securityHeaders({ production }: { production: boolean }): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      reportOnly: CSP_REPORT_ONLY,
      directives: {
        // Scripts only from the app itself: no inline scripts (frontend/index.html loads
        // /theme-init.js instead), nothing from other sites.
        scriptSrc: ["'self'"],
        // The PT Sans font, from Google Fonts (frontend/index.html).
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        // The build inlines the icons as data: images.
        imgSrc: ["'self'", 'data:'],
        // The API and live updates (same site), and Sentry's errors, traces and replays.
        connectSrc: ["'self'", `https://${SENTRY_HOST}`],
        // Sentry Session Replay runs a worker from a blob: URL.
        workerSrc: ["'self'", 'blob:'],
        frameAncestors: ["'none'"],
        reportUri: [`https://${SENTRY_HOST}/api/${SENTRY_PROJECT}/security/?sentry_key=${SENTRY_KEY}`],
        // Safari applies this to http://localhost too, which breaks local development.
        upgradeInsecureRequests: production ? [] : null,
      },
    },
    // Always use HTTPS for 1 year (renewed on every visit). Production only, for the same Safari reason.
    strictTransportSecurity: production ? { maxAge: 365 * 24 * 60 * 60, includeSubDomains: true } : false,
    xFrameOptions: { action: 'deny' },
  });
}
