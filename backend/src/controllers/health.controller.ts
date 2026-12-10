import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { clockStatus } from '../services/clock.service';

const DB_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

export function getHealth(req: Request, res: Response) {
  const db = DB_STATES[mongoose.connection.readyState] || 'unknown';
  res.status(db === 'connected' ? 200 : 503).json({
    status: db === 'connected' ? 'ok' : 'degraded',
    api: 'up',
    db,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    clock: clockStatus(),
  });
}

