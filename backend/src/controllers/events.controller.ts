import type { Request, Response } from 'express';
import { addClient } from '../services/events.service';
import { userCostCenters } from '../config/costCenters';

// Proxies and routers drop connections that stay silent too long.
const HEARTBEAT_MS = 25_000;

// GET /api/events — keeps the response open and pushes changes as they happen,
// so every PC sees new items and transactions without refreshing.
// Behind requireAuth, so req.user is set.
export function streamEvents(req: Request, res: Response) {
  const user = req.user!;
  res.set({
    'Content-Type': 'text/event-stream',
    // no-transform: stops Cloudflare (tunnels) from compressing the stream, which holds
    // events back until enough data piles up.
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // stops nginx, if ever put in front, from buffering the stream
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n'); // the browser reconnects 3 s after a drop

  const removeClient = addClient(res, {
    userId: user._id,
    role: user.role,
    permissions: user.permissions,
    costCenters: userCostCenters(user),
  });
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeClient();
  });
}

