import type { Express, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';

export const DOCS_PATH = '/api/docs';

// Swagger's page has inline styles, which the app's own CSP doesn't allow (config/security.ts). This
// one is for the docs page only, and reports nothing to Sentry.
const docsCsp = helmet.contentSecurityPolicy({
  useDefaults: false,
  directives: {
    defaultSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:'],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'none'"],
  },
});

// Adds the API docs page, in development only: everywhere else /api/docs doesn't exist (404).
// The docs and Swagger are loaded here, not at the top, because the production image doesn't have
// swagger-ui-express (a dev dependency).
export function mountDocs(app: Express, nodeEnv: string) {
  if (nodeEnv !== 'development') return;

  const swaggerUi = require('swagger-ui-express') as typeof import('swagger-ui-express');
  const { openApiDocument } = require('./index') as typeof import('./index');

  app.get(`${DOCS_PATH}.json`, (req, res) => {
    res.json(openApiDocument);
  });
  app.use(
    DOCS_PATH,
    docsCsp,
    (req: Request, res: Response, next: NextFunction) => {
      res.removeHeader('Content-Security-Policy-Report-Only');
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: 'EBR Inventory API docs',
      // The sign-in cookie can't be typed in (it's httpOnly), so the Authorize buttons would do nothing.
      customCss: '.swagger-ui .topbar, .swagger-ui .auth-wrapper, .swagger-ui .authorization__btn { display: none }',
      swaggerOptions: {
        docExpansion: 'none',
        filter: true,
        displayRequestDuration: true,
        // "Try it out" only for requests that read: development uses the shared staging database.
        supportedSubmitMethods: ['get'],
      },
    }),
  );
}
