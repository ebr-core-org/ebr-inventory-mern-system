import type { Request, Response } from 'express';
import type mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import { reservationMatch, countReservations } from './transactions.controller';
import { can } from '../config/permissions';
import { today } from '../utils/parse';

const { ACTIVE } = Item;

const RECENT_ENTRIES = 6;

// Stock counts are shown wherever balances already are: Transactions, the Items page's stock
// details and the reports.
const SEES_STOCK = ['addTransactions', 'viewItemStock', 'viewDailyReport', 'viewTransactionReport'];

// Today's IN and OUT quantities in the cost center. Like the Transaction Report, pending
// reservations and opening balances are not movements.
async function todayTotals(itemIds: mongoose.Types.ObjectId[], day: Date) {
  const totals = await Transaction.aggregate([
    { $match: { item: { $in: itemIds }, date: day, type: { $in: ['IN', 'OUT'] }, isBalanceForwarded: { $ne: true } } },
    { $group: { _id: '$type', quantity: { $sum: '$quantity' } } },
  ]);
  const byType: Record<string, number> = Object.fromEntries(totals.map((t) => [t._id, t.quantity]));
  return { in: byType.IN ?? 0, out: byType.OUT ?? 0 };
}

async function recentEntries(itemIds: mongoose.Types.ObjectId[]) {
  return Transaction.find({ item: { $in: itemIds }, isBalanceForwarded: { $ne: true } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(RECENT_ENTRIES)
    .select('item date type quantity customerName createdAt')
    .populate('item', 'itemId code brand')
    .lean();
}

// GET /api/dashboard — the home page's numbers for the cost center. Each section is only
// included for users who can see that data elsewhere in the app (null otherwise).
export async function dashboard(req: Request, res: Response) {
  const user = req.user;
  const itemFilter = { costCenter: req.costCenter, ...ACTIVE };
  const seesStock = SEES_STOCK.some((p) => can(user, p));
  const seesItems = seesStock || can(user, 'viewItems');
  const seesToday = can(user, 'addTransactions') || can(user, 'viewTransactionReport');
  const seesEntries = can(user, 'addTransactions');
  const day = today();

  const itemIds = (seesToday || seesEntries ? await Item.distinct('_id', itemFilter) : []) as mongoose.Types.ObjectId[];
  const [items, outOfStock, lowStock, totals, reservations, recent] = await Promise.all([
    seesItems ? Item.countDocuments(itemFilter) : null,
    seesStock ? Item.countDocuments({ ...itemFilter, balance: 0 }) : null,
    // Low = 0 < balance <= the item's threshold (0 and below already count as out of stock).
    seesStock
      ? Item.countDocuments({
          ...itemFilter,
          lowStockThreshold: { $ne: null },
          balance: { $gt: 0 },
          $expr: { $lte: ['$balance', '$lowStockThreshold'] },
        })
      : null,
    seesToday ? todayTotals(itemIds, day) : null,
    seesEntries ? reservationMatch(req.costCenter, '').then((match: unknown) => countReservations(match, day)) : null,
    seesEntries ? recentEntries(itemIds) : null,
  ]);

  res.json({
    date: day,
    stock: seesItems ? { items, outOfStock, lowStock } : null,
    today: totals,
    reservations: reservations && { pending: reservations.all, overdue: reservations.overdue, dueToday: reservations.today },
    recent,
  });
}

