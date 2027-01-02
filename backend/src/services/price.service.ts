import type mongoose from 'mongoose';
import Item from '../models/Item';
import { COST_CENTER_VALUES, type CostCenter } from '../config/costCenters';

const { ACTIVE } = Item;

// What makes two warehouses' items the same product.
interface Product {
  code: string;
  brand?: string | null;
  category?: string | null;
}

interface CopyRow {
  _id: mongoose.Types.ObjectId;
  costCenter: CostCenter;
  itemId?: string | null;
  typeDesign?: string | null;
  balance?: number | null;
  fleetPrice?: number | null;
  wholesalePrice?: number | null;
  srp?: number | null;
  priceRevision?: number | null;
}

// Empty also matches items saved without the field: "not above ''". A null here wouldn't, because the
// model's normalize turns it into '' in queries too.
const sameText = (value: string | null | undefined) => (value ? value : { $not: { $gt: '' } });

// The product's active items in every warehouse, with their stock and prices. Each warehouse's copy is
// its own item, so they're matched by description, brand and category, as in the All Warehouses
// Balance report. A warehouse that doesn't carry the product has no items; one can also have several.
export async function productInWarehouses({ code, brand, category }: Product) {
  const copies = await Item.find({
    // Every cost center is named so the costCenter + code + brand index is used.
    costCenter: { $in: COST_CENTER_VALUES },
    code,
    brand: sameText(brand),
    category: sameText(category),
    ...ACTIVE,
  })
    .sort({ itemId: 1, _id: 1 })
    // The price fields are hidden on the model, so they're selected by name.
    .select('costCenter itemId typeDesign balance fleetPrice wholesalePrice srp priceRevision')
    .lean<CopyRow[]>();

  const warehouses = COST_CENTER_VALUES.map((costCenter) => ({
    costCenter,
    items: copies
      .filter((copy) => copy.costCenter === costCenter)
      .map((copy) => ({
        _id: copy._id,
        itemId: copy.itemId ?? '',
        typeDesign: copy.typeDesign ?? '',
        balance: copy.balance ?? 0,
        fleetPrice: copy.fleetPrice ?? null,
        wholesalePrice: copy.wholesalePrice ?? null,
        srp: copy.srp ?? null,
        priceRevision: copy.priceRevision ?? 0,
      })),
  }));
  return { warehouses, totalStock: copies.reduce((sum, copy) => sum + (copy.balance ?? 0), 0) };
}
