// Fills in lastTransactionAt (the time shown beside an item's last transaction date) on items whose
// last transaction was saved before the field existed. Every cost center, archived items included.
// Only that field is written: balances, transactions and updatedAt stay as they are. Safe to run
// again: items that already have a time are skipped. No audit log entries are written.
//
//   npm run backfill:last-transaction-time                preview: changes nothing
//   npm run backfill:last-transaction-time -- --confirm   fills them in
//
// Run it after the version with lastTransactionAt is deployed. Back up the database first (mongodump).
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import { latestEntry, savedTime } from '../src/services/balance.service';
import type { Types } from 'mongoose';

interface PlannedItem {
  _id: Types.ObjectId;
  itemId?: string | null;
  code: string;
  at: Date;
}

// The items without a time that have entries, and the time each would get. Reads only.
async function planBackfill(): Promise<PlannedItem[]> {
  const items = await Item.find({ lastTransactionAt: null }).sort({ itemId: 1 }).select('itemId code').lean();
  const entries = await Transaction.find({ item: { $in: items.map((item) => item._id) } })
    .sort({ item: 1, ...Transaction.LEDGER_ORDER })
    .select('item date createdAt releasedAt')
    .lean();
  const ledgers = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = String(entry.item);
    if (!ledgers.has(key)) ledgers.set(key, []);
    ledgers.get(key)!.push(entry);
  }
  return items.flatMap(({ _id, itemId, code }) => {
    const at = savedTime(latestEntry(ledgers.get(String(_id)) ?? []));
    return at ? [{ _id, itemId, code, at }] : [];
  });
}

// Writes the planned times and returns how many items changed. An item that got a time since the
// plan (a transaction was just saved) is left alone.
async function applyBackfill(plan: PlannedItem[]): Promise<number> {
  if (!plan.length) return 0;
  const result = await Item.bulkWrite(
    plan.map(({ _id, at }) => ({
      updateOne: { filter: { _id, lastTransactionAt: null }, update: { $set: { lastTransactionAt: at } }, timestamps: false },
    })),
  );
  return result.modifiedCount;
}

async function main() {
  await connectDB();
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}`);

  const plan = await planBackfill();
  console.log(`Items to give a last transaction time: ${plan.length}`);
  for (const { itemId, code, at } of plan.slice(0, 20)) console.log(`  ${itemId ?? '(no ID)'}  ${code}  ${at.toLocaleString('en-US')}`);
  if (plan.length > 20) console.log(`  … and ${plan.length - 20} more`);
  if (!plan.length) return;

  if (!process.argv.includes('--confirm')) {
    console.log('\nPreview only. Nothing was changed. Run again with --confirm to fill them in.');
    return;
  }
  console.log(`\nFilled in ${await applyBackfill(plan)} items.`);
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

export { planBackfill, applyBackfill };
