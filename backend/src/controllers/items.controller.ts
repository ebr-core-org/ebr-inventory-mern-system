import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import ItemImport from '../models/ItemImport';
import ReceivingReport from '../models/ReceivingReport';
import User from '../models/User';
import { recalculateItem, balanceOn } from '../services/balance.service';
import { nextItemIds, parseItemId } from '../services/itemId.service';
import { readSummaryReport, buildSummaryReport, buildItemList, type ImportedRow } from '../services/summaryReport.service';
import { broadcast, sourceClientId, EVERYONE } from '../services/events.service';
import { record, diff, describe, itemTarget } from '../services/audit.service';
import HttpError from '../utils/httpError';
import { today, parseDay, parseWholeNumber, parseObjectId, allWordsFilter, parsePage } from '../utils/parse';
import { NO_BRAND, itemConditions, entryMatch, andFilter, itemSort, startOfToday } from '../utils/filters';
import { findSimilarItems } from '../services/similarItems.service';
import { categoryChoices, orderCategories } from '../services/categories.service';
import { costCenterFileName, costCenterLabel, userCostCenters, type CostCenter } from '../config/costCenters';
import { can } from '../config/permissions';

const { DEFAULT_TYPES, DEFAULT_BRANDS, ACTIVE } = Item;
const { BALANCE_FORWARDED, openingEntry } = Transaction;

// What a request's query (or a batch's saved query) holds.
type Query = Record<string, unknown>;
// A MongoDB filter, built up from the request.
type Filter = Record<string, any>; // TODO(ts): a typed Item filter

// An item as the endpoints read it (lean), with the ITEM_FIELDS they select.
interface ItemRow {
  _id: mongoose.Types.ObjectId;
  itemId?: string | null;
  category?: string | null;
  code: string;
  brand: string;
  typeDesign: string;
  balance?: number;
  balanceForwarded?: number;
  archivedAt?: Date | null;
  [field: string]: unknown;
}

// The fields Add Item and Edit Item accept (parseItemFields).
interface ItemFields {
  category: string;
  code: string;
  brand: string;
  typeDesign: string;
  balanceForwarded: number;
  lowStockThreshold: number | null;
}

// What users without viewItemStock see of an item: its details and current ending balance,
// but nothing about its transactions (no last transaction date or type, no count).
const BASIC_ITEM_FIELDS = 'itemId category code brand typeDesign balance balanceCheck lowStockThreshold';
const ITEM_FIELDS =
  'itemId category code brand typeDesign balance balanceForwarded transactionCount lastTransactionDate lastTransactionAt lastTransactionType archivedAt balanceCheck lowStockThreshold';

// GET /api/items?search=&stock=&checked=&transacted=&category=&typeDesign=&brand=&archived=&sort=&page=&limit=
// Every item in the cost center, by item ID or ?sort= (see utils/filters.js itemSort) (Items page). See utils/filters.js for the filters.
// ?archived=1 lists the archived items instead.
export async function listItems(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 25, maxLimit: 100 });
  const seesStock = can(req.user, 'viewItemStock');
  if (req.query.archived === '1' && req.user!.role !== 'admin') throw new HttpError(403, 'You do not have access to this action');
  // Without stock details they can't filter by stock or last transaction either.
  const filter = itemsPageFilter(req.costCenter, seesStock ? req.query : { ...req.query, stock: '', transacted: '' });

  const { sort, collation } = itemSort(req.query, { itemId: 1, _id: 1 });

  const [total, items] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter)
      .sort(sort)
      .collation(collation)
      .skip(skip)
      .limit(limit)
      // Edit Item needs the balance forwarded, or saving would reset it to 0.
      .select(seesStock ? ITEM_FIELDS : can(req.user, 'editItems') ? `${BASIC_ITEM_FIELDS} balanceForwarded` : BASIC_ITEM_FIELDS)
      .lean(),
  ]);
  res.json({
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    addedByNames: await addedByNames(req.query.addedBy),
  });
}

// { userId: name } for the Added by filter's chips, or undefined when it isn't set.
async function addedByNames(addedBy: unknown) {
  const ids = ([] as unknown[]).concat(addedBy ?? []).filter(Boolean);
  if (!ids.length) return undefined;
  const users = await User.find({ _id: { $in: ids as string[] } }).select('name').lean();
  return Object.fromEntries(users.map((user) => [String(user._id), user.name]));
}

// The Balance filter (Items page only): marked correct, or not.
const CHECKED_FILTERS: Record<string, Filter> = {
  yes: { balanceCheck: { $ne: null } },
  no: { balanceCheck: null },
};

// The Last transaction filter (Items page only): has any ledger entry (BALANCE FORWARDED counts), or none.
// null also matches items without the field.
const TRANSACTED_FILTERS: Record<string, Filter> = {
  yes: { lastTransactionDate: { $ne: null } },
  no: { lastTransactionDate: null },
};

// The Items page's cost center, search, filters and Active / Archived view as one Item filter.
// Shared by the list and the batch actions, so "all matching" means what the page shows.
// ?checked=yes|no: balance marked correct or not. ?transacted=yes|no: has a last transaction or not.
function itemsPageFilter(costCenter: CostCenter | undefined, query: Query): Filter {
  const conditions: unknown[] = [{ costCenter }, ...itemConditions(query)];
  conditions.push(query.archived === '1' ? { archivedAt: { $ne: null } } : ACTIVE);
  const checked = String(query.checked ?? '').toLowerCase();
  if (checked) {
    if (!CHECKED_FILTERS[checked]) throw new HttpError(400, 'Balance must be yes or no');
    conditions.push(CHECKED_FILTERS[checked]);
  }
  const transacted = String(query.transacted ?? '').toLowerCase();
  if (transacted) {
    if (!TRANSACTED_FILTERS[transacted]) throw new HttpError(400, 'Last transaction must be yes or no');
    conditions.push(TRANSACTED_FILTERS[transacted]);
  }
  const search = allWordsFilter(query.search, ['itemId', 'code', 'brand', 'typeDesign']);
  if (search) conditions.push(search);
  return andFilter(conditions);
}

// GET /api/items/search?q= — item code lookup for Add Transaction.
export async function searchItems(req: Request, res: Response) {
  const q = Item.normalize(req.query.q);
  if (!q) return res.json({ items: [] });

  const items = await Item.find({ costCenter: req.costCenter, ...ACTIVE, ...allWordsFilter(q, ['code', 'itemId']) })
    .select(ITEM_FIELDS)
    .sort({ code: 1, brand: 1, typeDesign: 1 })
    .limit(20)
    .lean<ItemRow[]>();

  // Codes that start with what was typed come first.
  items.sort((a, b) => Number(b.code.startsWith(q)) - Number(a.code.startsWith(q)));
  res.json({ items });
}

// GET /api/items/similar?code= — Add Item's "Do you mean this item?": up to 3 existing items in the
// cost center (archived too) whose description is close to `code`. No stock details.
export async function similarItems(req: Request, res: Response) {
  res.json({ items: await findSimilarItems(req.costCenter, req.query.code) });
}

// GET /api/items/by-item-id/:itemId — Add Transaction's Item ID field. Accepts "ITM-00012" or just "12".
export async function findByItemId(req: Request, res: Response) {
  const itemId = parseItemId(req.params.itemId);
  if (!itemId) throw new HttpError(400, 'Enter an item ID like ITM-00012');
  const item = await Item.findOne({ costCenter: req.costCenter, itemId }).select(ITEM_FIELDS).lean<ItemRow>();
  if (!item) throw new HttpError(404, `No item has the ID ${itemId} in this warehouse`);
  if (item.archivedAt) throw new HttpError(409, `${itemId} is archived. Restore it on the Items page first.`);
  res.json({ item });
}

// GET /api/items/types — Type / Design choices for Add Item.
export async function listTypes(req: Request, res: Response) {
  const used: string[] = await Item.distinct('typeDesign', { costCenter: req.costCenter });
  const types = [...new Set([...DEFAULT_TYPES, ...used.filter(Boolean)])].sort();
  res.json({ types });
}

// GET /api/items/brands — Brand name choices for Add Item and Edit Item: the default brands and
// every brand already used in the cost center, A–Z.
export async function listBrands(req: Request, res: Response) {
  const used: string[] = await Item.distinct('brand', { costCenter: req.costCenter });
  const brands = [...new Set([...DEFAULT_BRANDS, ...used.filter(Boolean)])].sort();
  res.json({ brands });
}

// Who gets every filter choice. viewPricelist alone opens the facets too, but only the ones the
// Pricelist filters by: no staff names or balance checks.
export const FULL_FACETS = ['viewItems', 'addTransactions', 'viewTransactions', 'viewDailyReport'];

// GET /api/items/facets — choices and counts for the filter dropdown. ?warehouses=all counts every
// cost center the user may open (All Warehouses Balance), not just the one on screen.
export async function listFacets(req: Request, res: Response) {
  const countBy = (field: string): mongoose.PipelineStage.FacetPipelineStage[] => [
    { $match: { [field]: { $nin: ['', null] } } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, value: '$_id', count: 1 } },
  ];
  const whenBalance = (condition: unknown) => ({ $sum: { $cond: [condition, 1, 0] } });
  const costCenter = req.query.warehouses === 'all' ? { $in: userCostCenters(req.user) } : req.costCenter;
  // TODO(ts): the $facet output, typed per facet
  const [facets] = await Item.aggregate<any>([
    { $match: { costCenter, ...ACTIVE } },
    {
      $facet: {
        categories: countBy('category'),
        typeDesigns: countBy('typeDesign'),
        brands: countBy('brand'),
        noBrand: [{ $match: { brand: { $in: ['', null] } } }, { $count: 'count' }],
        stock: [
          {
            $group: {
              _id: null,
              in: whenBalance({ $gt: ['$balance', 0] }),
              out: whenBalance({ $eq: ['$balance', 0] }),
              negative: whenBalance({ $lt: ['$balance', 0] }),
            },
          },
          { $project: { _id: 0 } },
        ],
        // The Balance filter (marked correct or not).
        checked: [{ $group: { _id: null, yes: whenBalance({ $gt: ['$balanceCheck', null] }), total: { $sum: 1 } } }],
        // The Last transaction filter (has one or not).
        transacted: [
          { $group: { _id: null, yes: whenBalance({ $gt: ['$lastTransactionDate', null] }), total: { $sum: 1 } } },
        ],
        addedToday: [{ $match: { createdAt: { $gte: startOfToday() } } }, { $count: 'count' }],
        addedBy: countBy('createdBy'),
        addedByToday: [{ $match: { createdAt: { $gte: startOfToday() } } }, ...countBy('createdBy')],
      },
    },
  ]);

  // Who added items, by name: count is all of their items, todayCount the ones added today.
  type Counted = { value: unknown; count: number };
  const users = await User.find({ _id: { $in: facets.addedBy.map((u: Counted) => u.value) as mongoose.Types.ObjectId[] } }).select('name').lean();
  const nameOf = new Map(users.map((user) => [String(user._id), user.name]));
  const todayCountOf = new Map(facets.addedByToday.map((u: Counted) => [String(u.value), u.count]));
  const addedBy = facets.addedBy
    .map(({ value, count }: Counted) => ({
      value: String(value),
      label: nameOf.get(String(value)) ?? 'Removed user',
      count,
      todayCount: todayCountOf.get(String(value)) ?? 0,
    }))
    .sort((a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label));

  // Every default category is listed, even ones no item uses yet, and any other category items have.
  const categoryCounts = new Map<string, number>(facets.categories.map((c: Counted) => [c.value, c.count]));
  res.json({
    categories: orderCategories(categoryCounts.keys()).map((value) => ({ value, count: categoryCounts.get(value) ?? 0 })),
    typeDesigns: facets.typeDesigns,
    // "No brand" first, so it's always shown above "Show all".
    brands: [{ value: NO_BRAND, label: 'No brand', count: facets.noBrand[0]?.count ?? 0 }, ...facets.brands],
    ...(FULL_FACETS.some((permission) => can(req.user, permission)) && {
      addedToday: facets.addedToday[0]?.count ?? 0,
      addedBy,
      checked: { yes: facets.checked[0]?.yes ?? 0, no: (facets.checked[0]?.total ?? 0) - (facets.checked[0]?.yes ?? 0) },
    }),
    ...((can(req.user, 'viewItemStock') || can(req.user, 'addTransactions')) && { stock: facets.stock[0] ?? { in: 0, out: 0, negative: 0 } }),
    ...(can(req.user, 'viewItemStock') && {
      transacted: {
        yes: facets.transacted[0]?.yes ?? 0,
        no: (facets.transacted[0]?.total ?? 0) - (facets.transacted[0]?.yes ?? 0),
      },
    }),
  });
}

// GET /api/items/categories — Category choices for Add Item and Edit Item: the default categories and
// every category already used in any cost center. Other categories can be typed in.
export async function listCategories(req: Request, res: Response) {
  res.json({ categories: await categoryChoices() });
}

// The fields Add Item and Edit Item accept.
export function parseItemFields(body: Record<string, any> = {}): ItemFields {
  const fields: Partial<ItemFields> & Pick<ItemFields, 'category' | 'code' | 'brand' | 'typeDesign'> = {
    category: Item.normalize(body.category),
    code: Item.normalize(body.code),
    brand: Item.normalizeBrand(body.brand),
    typeDesign: Item.normalize(body.typeDesign),
  };
  // Any category: one that isn't listed yet is typed in, and offered for the next items.
  if (!fields.category) throw new HttpError(400, 'Select or type a category');
  if (fields.category.length > 60) throw new HttpError(400, 'Category must be 60 characters or fewer');
  if (!fields.code) throw new HttpError(400, 'Enter an item description');
  // Any whole number: a negative opening balance is allowed, as imports can bring them in.
  const balanceForwarded = body.balanceForwarded === '' || body.balanceForwarded == null ? 0 : Number(body.balanceForwarded);
  if (!Number.isInteger(balanceForwarded)) throw new HttpError(400, 'Balance forwarded must be a whole number');
  fields.balanceForwarded = balanceForwarded;
  // Optional: blank means no low-stock alert.
  const threshold = body.lowStockThreshold === '' || body.lowStockThreshold == null ? null : Number(body.lowStockThreshold);
  if (threshold !== null && !(Number.isInteger(threshold) && threshold >= 0)) {
    throw new HttpError(400, 'Low stock threshold must be a whole number of 0 or more');
  }
  fields.lowStockThreshold = threshold;
  return fields as ItemFields;
}

// 409 when another item in the cost center already has this code + brand + type / design.
async function assertKeyIsFree(
  costCenter: CostCenter | undefined,
  key: { code: string; brand: string; typeDesign: string },
  exceptId?: string,
) {
  const filter: Filter = { costCenter, code: key.code, brand: key.brand, typeDesign: key.typeDesign };
  if (exceptId) filter._id = { $ne: exceptId };
  const other = await Item.findOne(filter).select('itemId archivedAt').lean<ItemRow>();
  if (!other) return;
  if (other.archivedAt) {
    throw new HttpError(409, `${describe(key)} matches archived item ${other.itemId}. Restore it on the Items page instead.`);
  }
  throw new HttpError(409, `${describe(key)} already exists`);
}

// POST /api/items — Add Item. A balance forwarded other than 0 is also saved as an entry marked
// BALANCE FORWARDED (IN, or OUT when negative), like the opening row of each item in the Excel sheet.
// It's dated balanceForwardedDate (YYYY-MM-DD), or today when that's left out.
export async function createItem(req: Request, res: Response) {
  const { category, code, brand, typeDesign, balanceForwarded, lowStockThreshold } = parseItemFields(req.body);
  const openingDate = req.body?.balanceForwardedDate
    ? parseDay(req.body.balanceForwardedDate, 'Balance forwarded date')
    : today();
  const { costCenter } = req;
  await assertKeyIsFree(costCenter, { code, brand, typeDesign });

  const item = await mongoose.connection.transaction(async (session) => {
    const [itemId] = await nextItemIds(1, session);
    const [created] = await Item.create(
      [{ costCenter, itemId, category, code, brand, typeDesign, balanceForwarded, lowStockThreshold, createdBy: req.user!._id }],
      { session },
    );
    const details: Record<string, unknown> = { category, balanceForwarded };
    if (lowStockThreshold !== null) details.lowStockThreshold = lowStockThreshold;
    if (balanceForwarded !== 0) details.balanceForwardedDate = openingDate.toISOString().slice(0, 10);
    await record(req, { action: 'item.create', target: itemTarget(created), details }, session);
    if (balanceForwarded === 0) return created;

    await Transaction.create(
      [
        {
          item: created._id,
          date: openingDate,
          ...openingEntry(balanceForwarded),
          customerName: BALANCE_FORWARDED,
          isBalanceForwarded: true,
          createdBy: req.user!._id,
        },
      ],
      { session },
    );
    // The item was just created, so it's found.
    return (await recalculateItem(created._id, session))!;
  });

  // Sent after the MongoDB transaction commits, so other PCs re-fetch the saved data.
  // `activity` is shown to everyone else as "[name] has added an item".
  broadcast(
    'item-changed',
    {
      itemId: String(item._id),
      activity: { kind: 'item', actorName: req.user!.name, itemId: item.itemId, itemCode: describe(item) },
      sourceClientId: sourceClientId(req),
    },
    { permission: EVERYONE, costCenter: req.costCenter },
  );
  res.status(201).json({ item });
}

// PATCH /api/items/:id — Edit Item (editItems). A new balance forwarded rewrites the item's
// BALANCE FORWARDED entry (adds or removes it when it goes from or to 0), then re-runs the ledger.
export async function updateItem(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const fields = parseItemFields(req.body);

  const item = await mongoose.connection.transaction(async (session) => {
    const current = await Item.findOne({ _id: id, costCenter: req.costCenter }).session(session);
    if (!current) throw new HttpError(404, 'Item not found');
    if (current.archivedAt) throw new HttpError(409, 'This item is archived. Restore it before editing.');
    await assertKeyIsFree(req.costCenter, fields, id);

    const changes = diff(current as unknown as Record<string, unknown>, fields as unknown as Record<string, unknown>, ['category', 'code', 'brand', 'typeDesign', 'balanceForwarded', 'lowStockThreshold']);
    const balanceChanged = current.balanceForwarded !== fields.balanceForwarded;
    current.set(fields);
    await current.save({ session });
    if (changes) await record(req, { action: 'item.update', target: itemTarget(current), changes }, session);
    if (!balanceChanged) return current;

    const opening = await Transaction.findOne({ item: id, isBalanceForwarded: true }).session(session);
    if (fields.balanceForwarded === 0) {
      if (opening) await opening.deleteOne({ session });
    } else if (opening) {
      opening.set(openingEntry(fields.balanceForwarded));
      await opening.save({ session });
    } else {
      await Transaction.create(
        [
          {
            item: id,
            date: today(),
            ...openingEntry(fields.balanceForwarded),
            customerName: BALANCE_FORWARDED,
            isBalanceForwarded: true,
            createdBy: req.user!._id,
          },
        ],
        { session },
      );
    }
    // Found above, in this transaction.
    return (await recalculateItem(id, session))!;
  });

  broadcast('item-changed', { itemId: String(item._id) }, { permission: EVERYONE, costCenter: req.costCenter });
  res.json({ item: pickFields(item) });
}

// DELETE /api/items/:id — "Delete" archives the item (admin). Its ledger and item ID are kept.
export async function archiveItem(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const item = await Item.findOneAndUpdate(
    { _id: id, costCenter: req.costCenter, ...ACTIVE },
    { archivedAt: new Date(), archivedBy: req.user!._id },
    { returnDocument: 'after' },
  )
    .select(ITEM_FIELDS)
    .lean<ItemRow>();
  // Already archived: nothing to do.
  const result = item ?? (await Item.findOne({ _id: id, costCenter: req.costCenter }).select(ITEM_FIELDS).lean<ItemRow>());
  if (!result) throw new HttpError(404, 'Item not found');

  if (item) {
    await record(req, { action: 'item.archive', target: itemTarget(item) });
    broadcast('item-changed', { itemId: String(id) }, { permission: EVERYONE, costCenter: req.costCenter });
  }
  res.json({ item: result });
}

// POST /api/items/:id/restore — bring an archived item back (admin).
export async function restoreItem(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const item = await Item.findOneAndUpdate(
    { _id: id, costCenter: req.costCenter, archivedAt: { $ne: null } },
    { archivedAt: null, $unset: { archivedBy: 1 } },
    { returnDocument: 'after' },
  )
    .select(ITEM_FIELDS)
    .lean<ItemRow>();
  // Not archived: nothing to do.
  const result = item ?? (await Item.findOne({ _id: id, costCenter: req.costCenter }).select(ITEM_FIELDS).lean<ItemRow>());
  if (!result) throw new HttpError(404, 'Item not found');

  if (item) {
    await record(req, { action: 'item.restore', target: itemTarget(item) });
    broadcast('item-changed', { itemId: String(id) }, { permission: EVERYONE, costCenter: req.costCenter });
  }
  res.json({ item: result });
}

// The "Correct balance" mark for an item: its balance now (every entry up to today), by the
// signed-in admin. It's only removed by Unmark.
async function newBalanceCheck(req: Request, itemId: mongoose.Types.ObjectId | string, day: Date, session: mongoose.ClientSession) {
  const at = new Date();
  const { balance } = await balanceOn(itemId, day, session);
  return { on: day, balance, by: req.user!._id, byName: req.user!.name, at };
}

// POST /api/items/:id/balance-check — mark the item's balance as correct (admin): it matches the
// actual count as of now. Stays until an admin unmarks it, whatever transactions change after.
export async function markBalanceCorrect(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const item = await mongoose.connection.transaction(async (session) => {
    const current = await Item.findOne({ _id: id, costCenter: req.costCenter }).session(session);
    if (!current) throw new HttpError(404, 'Item not found');
    if (current.archivedAt) throw new HttpError(409, 'This item is archived. Restore it first.');
    current.balanceCheck = await newBalanceCheck(req, id, today(), session);
    await current.save({ session });
    await record(
      req,
      { action: 'item.balance_check', target: itemTarget(current), details: { balance: current.balanceCheck!.balance } },
      session,
    );
    return current;
  });

  broadcast('item-changed', { itemId: String(id) }, { permission: EVERYONE, costCenter: req.costCenter });
  res.json({ item: pickFields(item) });
}

// DELETE /api/items/:id/balance-check — remove the "Correct balance" mark (admin).
export async function unmarkBalanceCorrect(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const item = await Item.findOneAndUpdate(
    { _id: id, costCenter: req.costCenter, balanceCheck: { $ne: null } },
    { balanceCheck: null },
    { returnDocument: 'after' },
  )
    .select(ITEM_FIELDS)
    .lean<ItemRow>();
  // Not marked: nothing to do.
  const result = item ?? (await Item.findOne({ _id: id, costCenter: req.costCenter }).select(ITEM_FIELDS).lean<ItemRow>());
  if (!result) throw new HttpError(404, 'Item not found');

  if (item) {
    await record(req, { action: 'item.balance_uncheck', target: itemTarget(item) });
    broadcast('item-changed', { itemId: String(id) }, { permission: EVERYONE, costCenter: req.costCenter });
  }
  res.json({ item: result });
}

const MAX_BATCH_IDS = 1000;
const BATCH_ACTIONS = ['archive', 'restore', 'balance_check', 'balance_uncheck'];

// POST /api/items/batch — archive, restore, mark correct or unmark many items at once (admin).
// Body: { action: 'archive' | 'restore' | 'balance_check' | 'balance_uncheck', ids: [...] } for picked items, or
// { action, all: true, query: { search, stock, checked, transacted, added, addedBy, category, typeDesign, brand } } for every
// item matching the Items page's current search and filters.
export async function batchItems(req: Request, res: Response) {
  const { action, ids, all, query = {} } = req.body ?? {};
  if (!BATCH_ACTIONS.includes(action)) throw new HttpError(400, 'Unknown action');

  // Restore acts on archived items, the others on active ones: the view the action comes from.
  const filter = itemsPageFilter(req.costCenter, { ...(all ? query : {}), archived: action === 'restore' ? '1' : '' });
  if (!all) {
    if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'Select at least one item');
    if (ids.length > MAX_BATCH_IDS) throw new HttpError(400, `Select at most ${MAX_BATCH_IDS} items, or use "Select all"`);
    filter._id = { $in: ids.map((id: unknown) => parseObjectId(id, 'Item')) };
  }

  let modifiedCount: number;
  if (action === 'balance_check') {
    modifiedCount = await markManyCorrect(req, filter);
  } else {
    const updates: Record<string, Filter> = {
      archive: { archivedAt: new Date(), archivedBy: req.user!._id },
      restore: { archivedAt: null, $unset: { archivedBy: 1 } },
      balance_uncheck: { balanceCheck: null },
    };
    if (action === 'balance_uncheck') filter.balanceCheck = { $ne: null };
    ({ modifiedCount } = await Item.updateMany(filter, updates[action]));
  }

  if (modifiedCount) {
    await record(req, {
      action: `item.batch_${action}`,
      details: all ? { count: modifiedCount, all: true, query } : { count: modifiedCount, selected: ids.length },
    });
    broadcast('item-changed', { batch: action, count: modifiedCount }, { permission: EVERYONE, costCenter: req.costCenter });
  }
  res.json({ action, count: modifiedCount });
}

// Marks every item matching `filter` as correct as of today, each with its own balance on that day.
async function markManyCorrect(req: Request, filter: Filter) {
  const day = today();
  return mongoose.connection.transaction(async (session) => {
    const ids = await Item.find(filter).select('_id').session(session).lean();
    const writes: mongoose.AnyBulkWriteOperation[] = [];
    for (const { _id } of ids) {
      writes.push({ updateOne: { filter: { _id }, update: { balanceCheck: await newBalanceCheck(req, _id, day, session) } } });
    }
    if (writes.length) await Item.bulkWrite(writes, { session });
    return writes.length;
  });
}

// POST /api/items/import — body is an Excel file in the Summary Report format.
// Adds every new item to the cost center with its ending balance as BALANCE FORWARDED. Items that already
// exist, repeats within the file and invalid rows are skipped and reported back.
export async function importItems(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose an Excel file to import');
  const { rows, invalid, asOf } = await readSummaryReport(req.body, await categoryChoices());

  const existing = await Item.find({ costCenter: req.costCenter }).select('code brand typeDesign').lean<ItemRow[]>();
  const keys = new Set(existing.map(itemKey));
  const toAdd: ImportedRow[] = [];
  const skippedExisting: ReturnType<typeof pick>[] = [];
  const skippedDuplicates: (ReturnType<typeof pick> & { sameAsRow: number })[] = [];
  const firstRowByKey = new Map<string, number>();
  for (const row of rows) {
    const key = itemKey(row);
    if (firstRowByKey.has(key)) skippedDuplicates.push({ ...pick(row), sameAsRow: firstRowByKey.get(key)! });
    else if (keys.has(key)) skippedExisting.push(pick(row));
    else toAdd.push(row);
    if (!firstRowByKey.has(key)) firstRowByKey.set(key, row.row);
  }

  // Each opening entry is dated its row's DATE, or else the report's "as of" day (else today), like
  // the first row of an item's ledger.
  const date = asOf ?? today();
  const dateOf = (row: ImportedRow) => row.date ?? date;
  const withBalance = toAdd.filter((row) => row.balance !== 0).map(dateOf);
  const dated = withBalance.length
    ? // Math.min / Math.max read the Dates as numbers.
      { from: new Date(Math.min(...(withBalance as unknown as number[]))), to: new Date(Math.max(...(withBalance as unknown as number[]))) }
    : null;
  // One time for each opening entry and its item's lastTransactionAt, so they match.
  const savedAt = new Date();
  let importId: mongoose.Types.ObjectId | null = null;
  await mongoose.connection.transaction(async (session) => {
    const itemIds = await nextItemIds(toAdd.length, session);
    const items = await Item.insertMany(
      toAdd.map((row, i) => ({
        costCenter: req.costCenter,
        itemId: itemIds[i],
        category: row.category,
        code: row.code,
        brand: row.brand,
        typeDesign: row.typeDesign,
        balanceForwarded: row.balance,
        // What recalculateItem() would give for a ledger with just the opening entry.
        balance: row.balance,
        transactionCount: row.balance !== 0 ? 1 : 0,
        lastTransactionDate: row.balance !== 0 ? dateOf(row) : undefined,
        lastTransactionAt: row.balance !== 0 ? savedAt : undefined,
        lastTransactionType: row.balance !== 0 ? openingEntry(row.balance).type : undefined,
        createdBy: req.user!._id,
      })),
      { session },
    );
    // insertMany keeps the order, so items[i] is toAdd[i].
    await Transaction.insertMany(
      items
        .map((item, i) => ({ item, date: dateOf(toAdd[i]) }))
        .filter(({ item }) => item.balanceForwarded !== 0)
        .map(({ item, date: openingDate }) => ({
          item: item._id,
          date: openingDate,
          ...openingEntry(item.balanceForwarded),
          customerName: BALANCE_FORWARDED,
          isBalanceForwarded: true,
          endingBalance: item.balanceForwarded,
          createdBy: req.user!._id,
          createdAt: savedAt,
        })),
      { session },
    );
    // Remembered so it can be undone (undoImport).
    if (items.length) {
      const [saved] = await ItemImport.create(
        [
          {
            costCenter: req.costCenter,
            fileName: fileNameOf(req),
            asOf: date,
            items: items.map((item) => item._id),
            createdBy: req.user!._id,
          },
        ],
        { session },
      );
      importId = saved._id;
    }
    await record(
      req,
      {
        action: 'item.import',
        details: {
          fileName: fileNameOf(req),
          added: toAdd.length,
          skippedExisting: skippedExisting.length,
          skippedDuplicates: skippedDuplicates.length,
          invalid: invalid.length,
        },
      },
      session,
    );
  });

  if (toAdd.length) {
    broadcast(
      'item-changed',
      {
        imported: toAdd.length,
        activity: { kind: 'import', actorName: req.user!.name, count: toAdd.length },
        sourceClientId: sourceClientId(req),
      },
      { permission: EVERYONE, costCenter: req.costCenter },
    );
  }
  res.status(201).json({
    importId,
    added: toAdd.length,
    asOf: date,
    dated,
    skippedExisting,
    skippedDuplicates,
    invalid,
  });
}

// The cost center's newest import that hasn't been undone: the only one that can be.
function newestImport(costCenter: CostCenter | undefined) {
  return ItemImport.findOne({ costCenter, undoneAt: null }).sort({ createdAt: -1, _id: -1 });
}

// GET /api/items/imports/latest — the import Undo import would undo, or null.
export async function latestImport(req: Request, res: Response) {
  const found = await newestImport(req.costCenter).populate<{ createdBy: { name?: string } | null }>('createdBy', 'name').lean();
  res.json({
    import: found && {
      _id: found._id,
      fileName: found.fileName,
      asOf: found.asOf,
      added: found.items.length,
      createdAt: found.createdAt,
      createdByName: found.createdBy?.name ?? '',
    },
  });
}

// POST /api/items/imports/:id/undo — permanently removes the items the newest import added, with
// their opening balance entries. Refused when any of them has had other transactions or is on a
// receiving report / batch out slip since: those are real stock movements. Item IDs aren't reused.
export async function undoImport(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Import');
  const newest = await newestImport(req.costCenter).select('_id').lean();
  if (!newest || !newest._id.equals(id)) throw new HttpError(409, 'Only the newest import can be undone');

  // The import being undone, once found.
  let undone: { items: mongoose.Types.ObjectId[]; fileName?: string | null; createdAt?: Date } | null = null;
  let removed = 0;
  await mongoose.connection.transaction(async (session) => {
    undone = (await ItemImport.findOneAndUpdate(
      { _id: id, costCenter: req.costCenter, undoneAt: null },
      { undoneAt: new Date(), undoneBy: req.user!._id },
      { returnDocument: 'after', session },
    )) as typeof undone;
    if (!undone) throw new HttpError(409, 'This import was already undone');

    const itemIds = undone.items;
    const [moved, onSlips] = await Promise.all([
      Transaction.distinct('item', { item: { $in: itemIds }, isBalanceForwarded: { $ne: true } }).session(session),
      ReceivingReport.distinct('lines.item', { 'lines.item': { $in: itemIds } }).session(session),
    ]);
    const usedIds = [...new Set([...moved, ...onSlips].map(String))];
    if (usedIds.length) {
      const used = await Item.find({ _id: { $in: usedIds } })
        .sort({ itemId: 1 })
        .limit(5)
        .select('itemId')
        .session(session)
        .lean<ItemRow[]>();
      const names = used.map((item) => item.itemId).join(', ');
      const more = usedIds.length > used.length ? ` and ${usedIds.length - used.length} more` : '';
      throw new HttpError(
        409,
        `Can't undo this import: ${usedIds.length === 1 ? '1 of its items has' : `${usedIds.length} of its items have`} transactions since (${names}${more}). Roll those back first, or archive the items instead.`,
      );
    }

    await Transaction.deleteMany({ item: { $in: itemIds } }, { session });
    ({ deletedCount: removed } = await Item.deleteMany({ _id: { $in: itemIds }, costCenter: req.costCenter }, { session }));
    await record(
      req,
      {
        action: 'item.import_undo',
        details: { fileName: undone.fileName || undefined, removed, importedAt: undone.createdAt },
      },
      session,
    );
  });

  if (removed) {
    broadcast(
      'item-changed',
      {
        importUndone: removed,
        activity: { kind: 'import_undo', actorName: req.user!.name, count: removed },
        sourceClientId: sourceClientId(req),
      },
      { permission: EVERYONE, costCenter: req.costCenter },
    );
  }
  // Set inside the transaction, or it threw.
  res.json({ removed, fileName: undone!.fileName });
}

// GET /api/items/export — every item in the cost center as an Excel file in the Summary Report layout.
export async function exportItems(req: Request, res: Response) {
  const items = await Item.find({ costCenter: req.costCenter, ...ACTIVE }).sort({ itemId: 1, _id: 1 }).select(ITEM_FIELDS).lean<ItemRow[]>();
  const asOf = today();
  const buffer = await buildSummaryReport(items, asOf, {
    title: 'Items Report',
    costCenterName: costCenterLabel(req.costCenter!),
    preparedBy: req.user!.name,
  });
  await record(req, { action: 'item.export', details: { count: items.length } });
  res
    .attachment(`EBR_Items_${costCenterFileName(req.costCenter!)}_${asOf.toISOString().slice(0, 10)}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// The Items page's sort choices as frontend utils/sorts.js names them, for the item list's title block.
const SORT_LABELS: Record<string, string> = {
  '': 'Item ID',
  description: 'Item description (A–Z)',
  'description-desc': 'Item description (Z–A)',
  brand: 'Brand name (A–Z)',
  'added-desc': 'Date added (newest first)',
  added: 'Date added (oldest first)',
};

// GET /api/items/export/list?search=&stock=&category=&brand=&sort= — the active items the Items page
// shows (same search, filters and sort, every page) as an Excel item list: item ID, category,
// brand name and item description. No stock, so anyone who can view items can export it.
export async function exportItemList(req: Request, res: Response) {
  const seesStock = can(req.user, 'viewItemStock');
  const query: Query = { ...req.query, archived: '', ...(seesStock ? {} : { stock: '', transacted: '' }) };
  const filter = itemsPageFilter(req.costCenter, query);
  const { sort, collation } = itemSort(query, { itemId: 1, _id: 1 });
  const items = await Item.find(filter).sort(sort).collation(collation).select('itemId category brand code').lean<ItemRow[]>();
  const isFiltered =
    Boolean(String(query.search ?? '').trim()) || itemConditions(query).length > 0 || Boolean(query.checked || query.transacted);
  const buffer = await buildItemList(items, {
    costCenterName: costCenterLabel(req.costCenter!),
    preparedBy: req.user!.name,
    isFiltered,
    sortLabel: SORT_LABELS[(query.sort as string) ?? ''] ?? 'Item ID',
  });
  await record(req, { action: 'item.list_export', details: { count: items.length, filtered: isFiltered } });
  res
    .attachment(`EBR_Item_List_${costCenterFileName(req.costCenter!)}_${today().toISOString().slice(0, 10)}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// GET /api/items/:id/transactions?type=&from=&to= — the item's full ledger, newest
// first ("View all"). The Transactions page passes its filters so only matching entries show.
export async function listItemTransactions(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const match = entryMatch(req.query);
  const item = await Item.findOne({ _id: id, costCenter: req.costCenter }).select(ITEM_FIELDS).lean();
  if (!item) throw new HttpError(404, 'Item not found');

  const transactions = await Transaction.find({ item: id, ...match })
    .sort({ isBalanceForwarded: 1, date: -1, _id: -1 })
    .select('date type quantity customerName neededBy notes endingBalance isBalanceForwarded')
    .lean();

  res.json({ item, transactions });
}

function itemKey({ code, brand, typeDesign }: { code: string; brand: string; typeDesign: string }) {
  return `${code}\u0000${brand}\u0000${typeDesign}`;
}

// The ITEM_FIELDS of a saved item document, as the other endpoints return them.
function pickFields(item: object) {
  const doc = item as { toObject?: () => Record<string, unknown> };
  const plain = (doc.toObject ? doc.toObject() : item) as Record<string, unknown>;
  return Object.fromEntries(['_id', ...ITEM_FIELDS.split(' ')].map((key) => [key, plain[key] ?? null]));
}

function pick({ row, code, brand, typeDesign }: Pick<ImportedRow, 'row' | 'code' | 'brand' | 'typeDesign'>) {
  return { row, code, brand, typeDesign };
}

// The import's file name, sent by the frontend as X-File-Name (the body is the raw file).
function fileNameOf(req: Request) {
  try {
    return decodeURIComponent(req.get('X-File-Name') ?? '').slice(0, 200) || undefined;
  } catch {
    return undefined;
  }
}

