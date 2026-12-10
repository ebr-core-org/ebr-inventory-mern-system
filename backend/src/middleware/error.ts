import type { NextFunction, Request, Response } from 'express';
import { nodeEnv } from '../config/env';

// What can reach the error handler: an HttpError, a Mongoose or MongoDB error, or any other Error.
interface HandledError extends Error {
  status?: number;
  statusCode?: number;
  code?: number | string;
  errors?: Record<string, { message?: string }>;
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
}

export function notFound(req: Request, res: Response) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// Express 5 forwards rejected promises from async handlers here automatically.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err: HandledError, req: Request, res: Response & { err?: unknown }, next: NextFunction) {
  // Mongoose validation and unique-index errors are the client's fault, not the server's.
  if (err.name === 'ValidationError') {
    err.status = 400;
    // A Mongoose ValidationError always has errors.
    err.message = Object.values(err.errors!)[0]?.message || err.message;
  } else if (err.code === 11000) {
    err.status = 409;
    err.message = 'This record already exists';
  }

  const status = err.status || err.statusCode || 500;
  // The request log line (pino-http in app.js) picks this up, with the stack and request ID.
  if (status >= 500) res.err = err;
  if (status < 500 && err.headers) res.set(err.headers);
  res.status(status).json({
    ...(status < 500 && err.extra),
    message: status >= 500 && nodeEnv === 'production' ? 'Internal server error' : err.message,
    ...(status >= 500 && nodeEnv !== 'production' && { stack: err.stack }),
  });
}

