import mongoose from 'mongoose';
import Item from '../models/Item';
import HttpError from './httpError';
import { parseDay, parseObjectId } from './parse';
import Transaction from '../models/Transaction';

const { TYPES } = Transaction;

// A request's query string (req.query): values are text, repeated keys are lists.
type Query = Record<string, unknown>;
type SortOrder = Record<string, 1 | -1>;

// Stock status → Item filter. Negative balances are allowed (see balance.service.js).
const STOCK_FILTERS: Record<string, Record<string, unknown>> = {
  in: { balance: { $gt: 0 } },
  out: { balance: 0 },
  negative: { balance: { $lt: 0 } },
};

// The same for a balance worked out elsewhere, e.g. the Daily Report's ending balance on a past day.
// label: as in frontend utils/filters.ts STOCK_OPTIONS.
const STOCK_CHECKS: Record<string, { label: string; matches: (balance: number) => boolean }> = {
  in: { label: 'In stock', matches: (balance) => balance > 0 },
  out: { label: 'Out of stock', matches: (balance) => balance === 0 },
  negative: { label: 'Negative', matches: (balance) => balance < 0 },
};

// ?stock= → its check, or null when it isn't set.
export function stockCheck(value: unknown) {
  const stock = String(value ?? '').toLowerCase();
  if (!stock) return null;
  if (!Object.hasOwn(STOCK_CHECKS, stock)) throw new HttpError(400, 'Stock status must be in, out or negative');
  return STOCK_CHECKS[stock];
}

// Midnight at the start of today, server time (the desktop app's server runs on the user's computer).
export function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

// Date added → Item filter, built when used so "today" is always the current day.
const ADDED_FILTERS: Record<string, () => Record<string, unknown>> = {
  today: () => ({ createdAt: { $gte: startOfToday() } }),
};

// The Brand filter's "No brand" choice (?brand=__NONE__): items with an empty brand.
// Keep in step with frontend utils/filters.ts.
export const NO_BRAND = '__NONE__';

// A query value that may be repeated (?brand=A&brand=B) → normalized, de-duplicated list.
export function listParam(value: unknown): string[] {
  return [...new Set(([] as unknown[]).concat(value ?? []).map(Item.normalize).filter(Boolean))];
}

// Item-level filters shared by the Transactions and Items pages:
// ?stock=in|out|negative&added=today&addedBy=…&category=…&typeDesign=…&brand=… (the last four repeatable).
// addedBy: the _id of the user who added the item.
// Returns a list of Item conditions to combine with $and.
export function itemConditions(query: Query): Record<string, unknown>[] {
  const conditions: Record<string, unknown>[] = [];
  const stock = String(query.stock ?? '').toLowerCase();
  if (stock) {
    if (!STOCK_FILTERS[stock]) throw new HttpError(400, 'Stock status must be in, out or negative');
    conditions.push(STOCK_FILTERS[stock]);
  }
  const added = String(query.added ?? '').toLowerCase();
  if (added) {
    if (!ADDED_FILTERS[added]) throw new HttpError(400, 'Date added must be today');
    conditions.push(ADDED_FILTERS[added]());
  }
  const addedBy = [...new Set(([] as unknown[]).concat(query.addedBy ?? []).map(String).filter(Boolean))];
  if (addedBy.length) {
    // Cast here: the conditions are also used in aggregations, which don't cast.
    const ids = addedBy.map((id) => new mongoose.Types.ObjectId(parseObjectId(id, 'Added by user')));
    conditions.push({ createdBy: { $in: ids } });
  }
  for (const field of ['category', 'typeDesign']) {
    const values = listParam(query[field]);
    if (values.length) conditions.push({ [field]: { $in: values } });
  }
  const brands = listParam(query.brand);
  if (brands.length) {
    const named = brands.filter((brand) => brand !== NO_BRAND);
    // null also matches items without a brand field.
    conditions.push({ brand: { $in: named.length < brands.length ? [...named, '', null] : named } });
  }
  return conditions;
}

// Entry-level filters for the Transactions page: ?type=IN|OUT|RESERVE|ADJUST&from=YYYY-MM-DD&to=YYYY-MM-DD.
// Returns a Transaction match, or null when none are set.
export function entryMatch(query: Query) {
  const match: { type?: string; date?: { $gte?: Date; $lte?: Date } } = {};
  const type = String(query.type ?? '').toUpperCase();
  if (type) {
    if (!TYPES.includes(type)) throw new HttpError(400, 'Transaction type must be IN, OUT, RESERVE or ADJUST');
    match.type = type;
  }
  if (query.from || query.to) {
    match.date = {};
    if (query.from) match.date.$gte = parseDay(query.from, 'From date');
    if (query.to) match.date.$lte = parseDay(query.to, 'To date');
    if (match.date.$gte && match.date.$lte && match.date.$gte > match.date.$lte) {
      throw new HttpError(400, 'The From date must be on or before the To date');
    }
  }
  return Object.keys(match).length ? match : null;
}

export const andFilter = (conditions: unknown[]) => (conditions.length ? { $and: conditions } : {});

// Item orders shared by the Transactions and Items pages (?sort=): alphabetical or by date added. Each ends on _id
// so pages don't overlap. Keep in step with frontend utils/sorts.ts.
export const SORTS: Record<string, SortOrder> = {
  description: { code: 1, brand: 1, typeDesign: 1, _id: 1 },
  'description-desc': { code: -1, brand: -1, typeDesign: -1, _id: -1 },
  brand: { brand: 1, code: 1, typeDesign: 1, _id: 1 },
  'added-desc': { createdAt: -1, _id: -1 },
  added: { createdAt: 1, _id: 1 },
};

// "Natural" order: numbers inside the text sort by value, so "2" comes before "10", and
// "23.5-25" before "155 R12". Case doesn't matter (codes and brands are uppercase anyway).
const NATURAL_ORDER = { locale: 'en', numericOrdering: true };

// ?sort= → { sort, collation } for Item.find(). An empty sort is the page's own default order.
// The default collation (simple binary order) is passed for it, so callers can always chain both.
export function itemSort(query: Query, defaultSort: SortOrder) {
  const value = String(query.sort ?? '');
  if (!value) return { sort: defaultSort, collation: { locale: 'simple' } };
  if (!SORTS[value]) throw new HttpError(400, 'Sort must be description, description-desc, brand, added-desc or added');
  return { sort: SORTS[value], collation: NATURAL_ORDER };
}

