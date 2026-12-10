import mongoose from 'mongoose';
import app from './src/app';
import connectDB from './src/config/db';
import { port } from './src/config/env';
import logger from './src/config/logger';
import { backfillItemIds } from './src/services/itemId.service';
import { syncAuditRetention } from './src/services/audit.service';
import { startClockCheck } from './src/services/clock.service';

async function start() {
  try {
    await connectDB();
  } catch (err) {
    // Keep the API up so /api/health can report the DB problem.
    logger.error({ err }, 'Could not connect to MongoDB');
  }

  if (mongoose.connection.readyState === 1) {
    startClockCheck();

    const backfilled = await backfillItemIds().catch((err) => logger.error({ err }, 'Could not give items an ID'));
    if (backfilled) logger.info(`Gave item IDs to ${backfilled} existing items`);

    const retention = await syncAuditRetention().catch((err) =>
      logger.error({ err }, 'Could not update how long activity is kept'),
    );
    if (retention) {
      // from: what it was, which may be missing (the line then says NaN, as before).
      const days = (seconds: number | undefined) => Math.round(seconds! / 86400);
      logger.info(`Activity log now keeps entries ${days(retention.to)} days (was ${days(retention.from)})`);
    }
  }

  app.listen(port, () => logger.info(`API running at http://localhost:${port}/api`));
}

start();
