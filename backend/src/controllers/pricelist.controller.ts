import type { Request, Response } from 'express';
import type mongoose from 'mongoose';
import Item from '../models/Item';
import { productInWarehouses } from '../services/price.service';
import HttpError from '../utils/httpError';
import { allWordsFilter, parseObjectId, parsePage } from '../utils/parse';
import { andFilter, itemConditions } from '../utils/filters';

const { ACTIVE } = Item;

// A MongoDB filter, built up from the request.
type Filter = Record<string, any>; // TODO(ts): a typed Item filter

// What a pricelist row reads. The price fields are hidden on the model, so they're selected by name.
const ROW_FIELDS = 'itemId category code brand typeDesign fleetPrice wholesalePrice srp promo fitment';

interface PriceRow {
  _id: mongoose.Types.ObjectId;
  itemId?: string | null;
  category?: string | null;
  code: string;
  brand?: string | null;
  typeDesign?: string | null;
  fleetPrice?: number | null;
  wholesalePrice?: number | null;
  srp?: number | null;
  promo?: string | null;
  fitment?: string | null;
}

// Items without a price don't have the fields at all: null is "not set" (0 is a real price).
const priceRow = (item: PriceRow) => ({
  _id: item._id,
  itemId: item.itemId ?? '',
  category: item.category ?? '',
  code: item.code,
  brand: item.brand ?? '',
  typeDesign: item.typeDesign ?? '',
  fleetPrice: item.fleetPrice ?? null,
  wholesalePrice: item.wholesalePrice ?? null,
  srp: item.srp ?? null,
  promo: item.promo ?? '',
  fitment: item.fitment ?? '',
});

// GET /api/pricelist?search=&category=&brand=&page=&limit= — the cost center's active items with
// their prices, by item ID.
export async function listPricelist(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 25, maxLimit: 100 });
  const { category, brand, search } = req.query;
  const conditions: unknown[] = [{ costCenter: req.costCenter, ...ACTIVE }, ...itemConditions({ category, brand })];
  const words = allWordsFilter(search, ['itemId', 'code', 'brand', 'typeDesign']);
  if (words) conditions.push(words);
  const filter: Filter = andFilter(conditions);

  const [total, items] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter).sort({ itemId: 1, _id: 1 }).skip(skip).limit(limit).select(ROW_FIELDS).lean<PriceRow[]>(),
  ]);
  res.json({ items: items.map(priceRow), page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

// GET /api/pricelist/:id — one item's prices, and the product's stock and prices in every warehouse,
// also the ones the user isn't assigned to (Price details).
export async function getPricelistItem(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Item');
  const item = await Item.findOne({ _id: id, costCenter: req.costCenter, ...ACTIVE })
    .select(`${ROW_FIELDS} additionalDetails priceRevision`)
    .lean<PriceRow & { additionalDetails?: string | null; priceRevision?: number | null }>();
  if (!item) throw new HttpError(404, 'Item not found');

  const { warehouses, totalStock } = await productInWarehouses(item);
  res.json({
    item: { ...priceRow(item), additionalDetails: item.additionalDetails ?? '', priceRevision: item.priceRevision ?? 0 },
    warehouses: warehouses.map((warehouse) => ({ ...warehouse, isCurrent: warehouse.costCenter === req.costCenter })),
    totalStock,
  });
}
