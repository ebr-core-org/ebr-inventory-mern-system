import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import logger from './config/logger';
import { clientOrigin, nodeEnv, trustProxy } from './config/env';
import { securityHeaders } from './config/security';
import healthRoutes from './routes/health.routes';
import authRoutes from './routes/auth.routes';
import usersRoutes from './routes/users.routes';
import itemRoutes from './routes/items.routes';
import transactionRoutes from './routes/transactions.routes';
import eventRoutes from './routes/events.routes';
import auditRoutes from './routes/audit.routes';
import receivingRoutes from './routes/receiving.routes';
import transferRoutes from './routes/transfers.routes';
import reportRoutes from './routes/reports.routes';
import pricelistRoutes from './routes/pricelist.routes';
import dashboardRoutes from './routes/dashboard.routes';
import { mountDocs } from './docs/mount';
import { notFound, errorHandler } from './middleware/error';

const app = express();

// Behind Render's proxy: read the user's address from X-Forwarded-For (config/env.ts trustProxy).
app.set('trust proxy', trustProxy);

// First, so every response gets them: pages, assets, API, errors (config/security.ts).
app.use(securityHeaders({ production: nodeEnv === 'production' }));

// One log line per API request: method, URL, status, time taken and who made it.
// Skips the health check and the live-updates stream (one long request per open tab).
app.use(
  pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url.startsWith('/api/health') || req.url.startsWith('/api/events') },
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    customProps: (req) => (req.user ? { user: req.user.userId } : {}),
    customSuccessMessage: (req, res, ms) => `${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`,
    customErrorMessage: (req, res, err) => `${req.method} ${req.originalUrl} ${res.statusCode} ${err.message}`,
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  }),
);

app.use(cors({ origin: clientOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/receiving-reports', receivingRoutes);
app.use('/api/transfers', transferRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/pricelist', pricelistRoutes);
app.use('/api/dashboard', dashboardRoutes);

// The API docs (Swagger) at /api/docs. Development only.
mountDocs(app, nodeEnv);

// Serve the built frontend (npm run build in frontend/) so one port hosts the whole app.
// Any non-API path gets index.html and React Router takes it from there.
// CLIENT_DIST: where it is when the compiled backend runs from dist/ (set in the Dockerfile);
// otherwise it's found next to the sources.
const clientDist = process.env.CLIENT_DIST || path.join(__dirname, '../../frontend/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);

export = app;
