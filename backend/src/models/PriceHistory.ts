import mongoose from 'mongoose';
import { COST_CENTER_VALUES } from '../config/costCenters';

// Where a price change came from: the Edit price panel, the same panel with this warehouse ticked
// while editing another one, or the Excel import.
const SOURCES = ['edit', 'edit-other', 'import'];

// An item's prices at one moment. Empty means not set.
const prices = () =>
  new mongoose.Schema(
    {
      fleetPrice: { type: Number, default: null },
      wholesalePrice: { type: Number, default: null },
      srp: { type: Number, default: null },
      promo: { type: String, default: '' },
    },
    { _id: false },
  );

// One price change of one item: who, when, and the prices before and after. Kept forever and
// append-only: records are never edited or deleted by the app.
const priceHistorySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    // A copy of the item at the time, so the record stays readable if it's renamed or deleted.
    itemId: String,
    code: { type: String, required: true },
    brand: String,
    category: String,
    costCenter: { type: String, enum: COST_CENTER_VALUES, required: true },
    before: { type: prices(), required: true },
    after: { type: prices(), required: true },
    // A copy of the user at the time, as in the Activity log.
    by: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      userId: String,
      name: String,
    },
    source: { type: String, enum: SOURCES, required: true },
  },
  { versionKey: false },
);

// An item's history, newest first.
priceHistorySchema.index({ item: 1, at: -1, _id: -1 });

function refuse() {
  throw new Error('Price history cannot be changed or deleted');
}
const WRITE_OPS: mongoose.MongooseQueryOrDocumentMiddleware[] = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];
priceHistorySchema.pre(WRITE_OPS, { document: true, query: true }, refuse);
priceHistorySchema.pre('bulkWrite', refuse);
priceHistorySchema.pre('save', function refuseResave() {
  if (!this.isNew) refuse();
});

export = Object.assign(mongoose.model('PriceHistory', priceHistorySchema), { SOURCES });
