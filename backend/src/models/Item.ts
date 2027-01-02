import mongoose from 'mongoose';
import { COST_CENTER_VALUES, DEFAULT_COST_CENTER } from '../config/costCenters';

// Type / Design values used in the Excel workbook. New ones can still be typed in.
const DEFAULT_TYPES = [
  'BATTERY',
  'BOSCH',
  'BRAKE FLUID',
  'CHEMICAL',
  'COOLANT',
  'FLAP',
  'GAS',
  'GULF',
  'OIL',
  'OTHERS',
  'TIRE',
  'TUBE',
];

// Brand names offered in Add Item and Edit Item, with the brands already used in the cost center.
// Other brands can still be typed in.
const DEFAULT_BRANDS = [
  'GOODYEAR',
  'AMS',
  'GULF',
  'PRESTONE',
  'MOTUL',
  'BOSCH',
  'VS1',
  'MOTOTEK',
  'MOTOLUBE',
  'MOBIL',
  'TOTAL',
  'MAGNUM',
  'GITI',
  'HANKOOK',
  'BF GOODRICH',
  'LINGLONG',
  'MONSTA TIRE',
];

// Category choices offered in Add Item and Edit Item, with the categories already used in any cost
// center. Other categories can still be typed in. Items added before categories existed have ''.
const DEFAULT_CATEGORIES = [
  'TIRES',
  'MOTORCYCLE TIRES',
  'RECAP TIRES',
  'TUBES',
  'FLAPS',
  'BATTERIES',
  'JUNK BATTERIES',
  'OIL',
  'LUBRICANT',
  'GREASE',
  'CHEMICAL',
  'FLUID',
  'GASES',
  'WELDING ROD',
  'PARTS',
  'PARTS & ACCESSORIES',
  'BOSCH PRODUCT',
  'SERVICES',
  'OTHERS',
];

// Trim, collapse inner spaces and uppercase, so "155 R12  arisun " and "155 R12 ARISUN" are the same item.
const normalize = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

// Other spellings of a brand, saved as the main one, so the Brand list has one GOODYEAR.
const BRAND_ALIASES: Record<string, string> = {
  'GOOD YEAR': 'GOODYEAR',
  'GOOD-YEAR': 'GOODYEAR',
};
const normalizeBrand = (value: unknown) => {
  const brand = normalize(value);
  return BRAND_ALIASES[brand] ?? brand;
};

const priceField = (label: string) => ({ type: Number, min: [0, `${label} must be 0 or more`] as [number, string], select: false });

const itemSchema = new mongoose.Schema(
  {
    // The cost center the item (and so its ledger) belongs to. Set when the item is added; never changes.
    costCenter: { type: String, enum: COST_CENTER_VALUES, required: true, default: DEFAULT_COST_CENTER },
    // Permanent, human-readable ID such as ITM-00001, unique across all cost centers.
    // Set by services/itemId.service.js.
    itemId: { type: String },
    category: { type: String, default: '', maxlength: 60, set: normalize },
    code: { type: String, required: true, maxlength: 80, set: normalize },
    brand: { type: String, default: '', maxlength: 60, set: normalizeBrand },
    typeDesign: { type: String, default: '', maxlength: 60, set: normalize },
    // The opening stock. Can be negative (more went out than was on hand), as in the Excel sheet.
    balanceForwarded: {
      type: Number,
      default: 0,
      validate: { validator: Number.isInteger, message: 'Balance forwarded must be a whole number' },
    },

    // Admin-set: the item is "low stock" when 0 < balance <= this. null means no alert.
    lowStockThreshold: {
      type: Number,
      default: null,
      min: [0, 'Low stock threshold must be 0 or more'],
      validate: { validator: (v: number | null) => v == null || Number.isInteger(v), message: 'Low stock threshold must be a whole number' },
    },

    // Kept in sync by services/balance.service.js. Never set these directly.
    balance: { type: Number, default: 0 },
    transactionCount: { type: Number, default: 0 },
    lastTransactionDate: Date,
    // When that entry was saved (a reservation confirmed out: when it was confirmed). lastTransactionDate
    // is only a calendar day, so this is where the time shown beside it comes from.
    lastTransactionAt: Date,
    lastTransactionType: { type: String, enum: ['IN', 'OUT', 'RESERVE', 'ADJUST'] },

    // Set when an admin marks the balance as correct (it matched the actual count) on day `on` at `at`.
    // `balance` is the item's balance then (shown as "Balance then"). It stays, whatever entries are
    // added, edited or rolled back later, until an admin unmarks it.
    balanceCheck: {
      type: new mongoose.Schema(
        {
          on: { type: Date, required: true },
          balance: { type: Number, required: true },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          byName: String,
          at: { type: Date, default: Date.now },
        },
        { _id: false },
      ),
      default: null,
    },

    // The pricelist: this warehouse's own prices, in pesos. Empty means not set; 0 is a real price.
    // Hidden, so only code that checks viewPricelist reads them: select them by name. Aggregations
    // don't hide them: list the fields there. No defaults: a new item would send them back.
    fleetPrice: priceField('Fleet price'),
    wholesalePrice: priceField('Wholesale price'),
    srp: priceField('SRP'),
    promo: { type: String, maxlength: 200, select: false },
    fitment: { type: String, maxlength: 500, select: false }, // OE / vehicle fitment
    additionalDetails: { type: String, maxlength: 1000, select: false },
    // Goes up with every price save, to notice two people editing at once. Missing counts as 0.
    priceRevision: { type: Number, select: false },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    // Set when an admin archives ("deletes") the item. Archived items are hidden from every
    // list and can't get new transactions, but keep their ledger and item ID.
    archivedAt: { type: Date, default: null },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// One item = ITEM CODE + BRAND NAME + TYPE / DESIGN in a cost center, the same key the Excel macros use.
// The same code can belong to different items, e.g. "2.25-17" is a STAR tire, a CHAMP tire and an IZUMI tube,
// and each cost center can have its own item with the same key.
itemSchema.index({ costCenter: 1, code: 1, brand: 1, typeDesign: 1 }, { unique: true });
itemSchema.index({ costCenter: 1, lastTransactionDate: -1, updatedAt: -1 });
itemSchema.index({ costCenter: 1, itemId: 1 });
// Sparse, so items saved before IDs existed don't clash until the startup backfill runs.
itemSchema.index({ itemId: 1 }, { unique: true, sparse: true });

itemSchema.statics.normalize = normalize;
itemSchema.statics.normalizeBrand = normalizeBrand;

// Not archived. Also matches items saved before archiving existed (no archivedAt field).
const ACTIVE = { archivedAt: null };

// normalize and normalizeBrand are also schema statics (above); listed here so TypeScript knows them.
export = Object.assign(mongoose.model('Item', itemSchema), {
  normalize,
  normalizeBrand,
  DEFAULT_TYPES,
  DEFAULT_BRANDS,
  BRAND_ALIASES,
  DEFAULT_CATEGORIES,
  ACTIVE,
});
