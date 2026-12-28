import type mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';

const { LEDGER_ORDER } = Transaction;

// The fields of a ledger entry the stock rules read. countedQuantity: ADJUST only.
export interface LedgerStepEntry {
  type: string;
  quantity: number;
  countedQuantity?: number | null;
}

// The balance after one entry; adjustment: a count's signed change.
export interface LedgerStep {
  endingBalance: number;
  adjustment?: number;
}

// One ledger step: the balance after `entry`, given the balance and the pending reservations
// before it. IN adds, OUT and RESERVE deduct. ADJUST (a physical count) sets the balance to what
// was counted, less the reservations still pending before it: reserved stock is still on the
// shelf, so it was counted, but the balance already leaves it out.
function step(balance: number, reserved: number, entry: LedgerStepEntry): number {
  // Every ADJUST entry has a countedQuantity (transactions.controller.js adjustToCount).
  if (entry.type === 'ADJUST') return entry.countedQuantity! - reserved;
  return balance + (entry.type === 'IN' ? entry.quantity : -entry.quantity);
}

// Walks entries already in ledger order (LEDGER_ORDER) from nothing. Gives the balance after each
// entry (and, for a count, the signed change it made), plus the final balance and the
// reservations still pending. Pure: the stock rules in one place, without the database.
export function walkLedger(entries: LedgerStepEntry[]): { balance: number; reserved: number; steps: LedgerStep[] } {
  let balance = 0;
  let reserved = 0;
  const steps = entries.map((entry): LedgerStep => {
    const before = balance;
    balance = step(balance, reserved, entry);
    if (entry.type === 'RESERVE') reserved += entry.quantity;
    return entry.type === 'ADJUST' ? { endingBalance: balance, adjustment: balance - before } : { endingBalance: balance };
  });
  return { balance, reserved, steps };
}

// The latest entry by date (ties: the one entered last) of entries in ledger order, or null.
export const latestEntry = <T extends { date: Date }>(entries: T[]): T | null =>
  entries.reduce<T | null>((latest, entry) => (!latest || entry.date >= latest.date ? entry : latest), null);

// When an entry was saved, for Item.lastTransactionAt. A reservation confirmed out is dated the day
// it left, so its time is when it was confirmed, not when it was reserved.
export const savedTime = (entry: { createdAt?: Date | null; releasedAt?: Date | null } | null): Date | null =>
  entry?.releasedAt ?? entry?.createdAt ?? null;

// Walks an item's ledger in order and rewrites every entry's ending balance (and each count's
// change), then refreshes the item's balance and last-transaction fields. Running the whole
// ledger (instead of "previous balance ± quantity") keeps back-dated entries correct.
// Items have tens of entries, so this stays cheap. The "Correct balance" mark is left alone: only
// an admin removes it (Unmark).
// session: the request's transaction, or null / nothing outside one. Mongoose treats null and
// undefined alike; its types accept one or the other, hence the casts below.
export async function recalculateItem(itemId: mongoose.Types.ObjectId | string, session?: mongoose.ClientSession | null) {
  const entries = await Transaction.find({ item: itemId })
    .sort(LEDGER_ORDER)
    .select('date type quantity countedQuantity adjustment endingBalance createdAt releasedAt')
    .session(session as mongoose.ClientSession | null)
    .lean();

  const { balance, steps } = walkLedger(entries);
  const updates: mongoose.AnyBulkWriteOperation[] = [];
  entries.forEach((entry, i) => {
    const { endingBalance, adjustment } = steps[i];
    const update: { adjustment?: number; quantity?: number; endingBalance?: number } = {};
    if (entry.type === 'ADJUST') {
      // walkLedger always gives a count its adjustment.
      if (entry.adjustment !== adjustment) update.adjustment = adjustment;
      if (entry.quantity !== Math.abs(adjustment!)) update.quantity = Math.abs(adjustment!);
    }
    if (entry.endingBalance !== endingBalance) update.endingBalance = endingBalance;
    if (Object.keys(update).length) updates.push({ updateOne: { filter: { _id: entry._id }, update } });
  });
  if (updates.length) await Transaction.bulkWrite(updates, { session: session as mongoose.ClientSession | undefined });

  const last = latestEntry(entries);

  return Item.findByIdAndUpdate(
    itemId,
    {
      balance,
      transactionCount: entries.length,
      lastTransactionDate: last?.date ?? null,
      lastTransactionAt: savedTime(last),
      lastTransactionType: last?.type ?? null,
    },
    { returnDocument: 'after', session },
  );
}

// An item's balance and pending reservations at the end of `day` (UTC midnight), from its ledger:
// what Adjust to Count compares a physical count against. The balance forwarded always counts,
// since it comes first in the ledger whatever its date.
export async function balanceOn(itemId: mongoose.Types.ObjectId | string, day: Date, session?: mongoose.ClientSession | null) {
  const entries = await Transaction.find({ item: itemId, $or: [{ date: { $lte: day } }, { isBalanceForwarded: true }] })
    .sort(LEDGER_ORDER)
    .select('type quantity countedQuantity')
    .session(session as mongoose.ClientSession | null)
    .lean();
  const { balance, reserved } = walkLedger(entries);
  return { balance, reserved };
}

