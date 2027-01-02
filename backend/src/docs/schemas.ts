import { COST_CENTER_VALUES } from '../config/costCenters';
import { PERMISSION_VALUES } from '../config/permissions';
import AuditLog from '../models/AuditLog';
import ReceivingReport from '../models/ReceivingReport';
import Transaction from '../models/Transaction';
import User from '../models/User';
import { bool, day, id, int, list, obj, oneOf, orNull, ref, str, time, type Schema } from './helpers';

// Allowed values come from the app itself, so they can't fall out of step.
export const ROLES = User.ROLES;
export const UNITS = ReceivingReport.UNITS;
export const LINE_LIMIT = ReceivingReport.LINE_LIMIT;
export const costCenter = oneOf(COST_CENTER_VALUES);
export const permission = oneOf(PERMISSION_VALUES);

// ---- Shared fields ----

const itemNameFields = {
  _id: id("The item's database ID. Send this one as `itemId` when saving transactions."),
  itemId: str('The readable ID printed in the app, unique across every cost center.'),
  category: str(),
  code: str('The item description, e.g. `2.25-17 TUBE`. Saved in uppercase.'),
  brand: str('Empty when the item has no brand.'),
  typeDesign: str('Type / design. Can be empty.'),
};
const itemFields = {
  ...itemNameFields,
  balance: int('Stock on hand now, less pending reservations. Can be negative.'),
  balanceForwarded: int('The opening stock.'),
  transactionCount: int('Entries in its ledger, the balance forwarded included.'),
  lastTransactionDate: orNull(day(), 'The day of its latest entry.'),
  lastTransactionAt: orNull(time(), 'When that entry was saved, or when it was confirmed out if it was a reservation. Missing on items from before this field existed.'),
  lastTransactionType: orNull(oneOf(Transaction.TYPES)),
  archivedAt: orNull(time(), 'When it was archived, or null for an active item.'),
  balanceCheck: orNull(ref('BalanceCheck'), 'The "Correct balance" mark, or null.'),
  lowStockThreshold: orNull(int(), 'Low stock means `0 < balance <= lowStockThreshold`. null: no alert.'),
};
const price: Schema = { type: 'number', minimum: 0, description: 'Pesos.' };
const priceFields = {
  fleetPrice: orNull(price, 'null: not set.'),
  wholesalePrice: orNull(price, 'Wholesale (DLP). null: not set.'),
  srp: orNull(price, 'null: not set.'),
};
const priceRowFields = {
  ...itemNameFields,
  ...priceFields,
  promo: str('Free text. Can be empty.'),
  fitment: str('OE / vehicle fitment, free text. Can be empty.'),
};
const priceRevision = int('Goes up with every price save. 0: never saved.');
const savedFields = { createdAt: time(), updatedAt: time(), __v: int('Mongoose version number. Ignore it.') };

const entryFields = {
  _id: id(),
  date: day(),
  type: oneOf(Transaction.TYPES, '`IN` adds stock. `OUT` and `RESERVE` deduct it. `ADJUST` is a physical count.'),
  quantity: int('For `ADJUST`: the size of the change the count made.'),
  countedQuantity: int('`ADJUST` only: what was counted.'),
  adjustment: int('`ADJUST` only: the signed change to the balance.'),
  customerName: str(),
  neededBy: orNull(day(), 'Reservations only: when the customer picks it up.'),
  notes: str(),
  endingBalance: int("The item's balance right after this entry."),
  isBalanceForwarded: bool('True for the opening stock entry.'),
};
const person = (fields: Record<string, Schema>) => orNull(obj({ _id: id(), ...fields }), 'null when the account no longer exists.');

export const schemas: Record<string, Schema> = {
  Error: {
    type: 'object',
    description: 'Every error has a `message` you can show to the user. A few add more fields, described on their endpoint.',
    required: ['message'],
    properties: {
      message: str(),
      stack: str('Server errors (500) outside production only: where it failed.'),
    },
  },

  // ---- Users ----
  User: obj(
    {
      _id: id(),
      userId: str('The username typed at sign-in, in lowercase.'),
      name: str(),
      role: oneOf(ROLES),
      permissions: list(permission, 'Empty for admins, who can do everything. Missing on accounts from before permissions existed: they have their role\'s defaults.'),
      costCenters: list(costCenter, 'The cost centers they may work in. Admins have every one, so theirs is missing or empty.'),
      costCenter: orNull(costCenter, 'Accounts from before `costCenters` only.'),
      isActive: bool('False: the account is disabled and can\'t sign in.'),
      lastLoginAt: time('Missing until the first sign-in.'),
      sessionVersion: int('Goes up at each sign-out, which ends every older session.'),
      createdAt: time(),
      updatedAt: time(),
    },
    ['permissions', 'costCenters', 'costCenter', 'lastLoginAt', 'sessionVersion'],
  ),
  UserRow: obj(
    {
      _id: id(),
      userId: str(),
      name: str(),
      role: oneOf(ROLES),
      permissions: list(permission),
      costCenters: list(costCenter),
      costCenter: orNull(costCenter),
      isActive: bool(),
      lastLoginAt: time(),
      createdAt: time(),
      lockedUntil: orNull(time(), 'When a user locked out by wrong passwords may try again, or null.'),
    },
    ['permissions', 'costCenters', 'costCenter', 'lastLoginAt'],
  ),

  // ---- Items ----
  BalanceCheck: obj(
    {
      on: day('The day the balance was marked correct.'),
      balance: int('The balance on that day.'),
      by: id('The admin who marked it.'),
      byName: str(),
      at: time(),
    },
    ['by', 'byName'],
  ),
  ItemRef: obj(itemNameFields, ['category', 'typeDesign'], 'The fields that name an item.'),
  Item: obj(
    itemFields,
    // Which fields come back depends on the user's permissions (see GET /api/items).
    ['category', 'balanceForwarded', 'transactionCount', 'lastTransactionDate', 'lastTransactionAt', 'lastTransactionType', 'archivedAt', 'balanceCheck', 'lowStockThreshold'],
  ),
  SavedItem: obj(
    { ...itemFields, costCenter, createdBy: id(), archivedBy: id(), ...savedFields },
    ['lastTransactionDate', 'lastTransactionAt', 'lastTransactionType', 'createdBy', 'archivedBy'],
    'The whole item, as it is after saving.',
  ),

  // ---- Pricelist ----
  PriceRow: obj(priceRowFields),
  PriceDetails: obj({
    ...priceRowFields,
    additionalDetails: str('Free text. Can be empty.'),
    priceRevision,
  }),
  WarehousePrices: obj({
    costCenter,
    isCurrent: bool('The cost center the request works on.'),
    items: list(
      obj({ _id: id(), itemId: str(), typeDesign: str(), balance: int('Stock on hand now. Can be negative.'), ...priceFields, priceRevision }),
      "The product's items there, by item ID. Empty when the warehouse doesn't carry it.",
    ),
  }),

  // ---- Transactions ----
  Entry: obj(
    entryFields,
    ['countedQuantity', 'adjustment', 'customerName', 'neededBy', 'notes', 'isBalanceForwarded'],
    'One line of an item\'s ledger. Fields that don\'t apply to its type are left out.',
  ),
  SavedTransaction: obj(
    {
      ...entryFields,
      item: id("The item's `_id`."),
      releasedAt: time('When a reservation was confirmed out.'),
      releasedBy: id(),
      transfer: id('Set on both sides of a stock transfer.'),
      createdBy: id(),
      ...savedFields,
    },
    ['countedQuantity', 'adjustment', 'neededBy', 'releasedAt', 'releasedBy', 'transfer', 'createdBy'],
    'The whole transaction, as it is after saving.',
  ),
  TransactionDetails: obj(
    {
      ...entryFields,
      item: obj({ ...itemNameFields, costCenter }),
      transfer: id(),
      createdBy: person({ userId: str(), name: str(), role: oneOf(ROLES) }),
      createdAt: time(),
      releasedAt: time(),
      releasedBy: person({ userId: str(), name: str(), role: oneOf(ROLES) }),
    },
    ['countedQuantity', 'adjustment', 'neededBy', 'transfer', 'createdBy', 'releasedAt', 'releasedBy'],
  ),
  ReconcileEntry: obj(
    { ...entryFields, createdBy: person({ userId: str(), name: str() }), createdAt: time() },
    ['countedQuantity', 'adjustment', 'customerName', 'neededBy', 'notes', 'isBalanceForwarded', 'createdBy'],
  ),
  Reservation: obj(
    {
      _id: id(),
      item: obj({ ...itemNameFields, balance: int() }),
      date: day('The day it was reserved.'),
      quantity: int(),
      customerName: str(),
      neededBy: orNull(day()),
      notes: str(),
      createdBy: person({ name: str() }),
      createdAt: time(),
    },
    ['neededBy', 'createdBy'],
  ),
  ItemOnSlip: obj({
    item: obj({ ...itemNameFields, balance: int() }, ['category']),
    totals: obj({ IN: int(), OUT: int(), RESERVE: int() }),
    entries: list(obj({ _id: id(), date: day(), type: oneOf(Transaction.TYPES), quantity: int(), customerName: str() }, ['customerName']), 'Oldest first.'),
  }),

  // ---- Slips and transfers ----
  Slip: obj(
    {
      _id: id(),
      costCenter,
      kind: oneOf(ReceivingReport.KINDS, '`IN`: receiving report. `OUT`: batch out slip.'),
      reportNo: str('Ref. No. printed on the slip, or empty.'),
      date: day(),
      customerName: str('As typed, without the Ref. No.'),
      receivedBy: str('`IN` slips.'),
      releasedBy: str('`OUT` slips.'),
      lines: list(obj({ item: id(), quantity: int(), unit: oneOf(UNITS), transaction: id('The transaction this line saved.') }, ['transaction'])),
      createdBy: id(),
      ...savedFields,
    },
    ['kind', 'receivedBy', 'releasedBy', 'createdBy'],
  ),
  Transfer: obj(
    {
      _id: id(),
      fromCostCenter: costCenter,
      toCostCenter: costCenter,
      date: day(),
      reference: str(),
      notes: str(),
      lines: list(obj({ fromItem: id(), toItem: id(), outQuantity: int(), inQuantity: int(), outTransaction: id(), inTransaction: id() })),
      createdBy: id(),
      ...savedFields,
    },
  ),

  // ---- Activity log ----
  AuditEntry: obj(
    {
      _id: id(),
      at: time(),
      action: oneOf(AuditLog.ACTIONS),
      actor: obj({ user: id(), userId: str(), name: str(), role: oneOf(ROLES) }, [], 'Who did it, as they were named then. Missing for failed sign-ins.'),
      target: obj({ type: oneOf(['item', 'user', 'transaction', 'receiving', 'transfer']), id: id(), label: str() }, [], 'What it was done to.'),
      costCenter: { ...costCenter, description: 'Missing for sign-ins and user changes.' },
      changes: { type: 'object', description: 'Edits: `{ field: { from, to } }` for the fields that changed.' },
      details: { type: 'object', description: 'More about the action. The fields depend on `action`.' },
      ip: str(),
      userAgent: str(),
    },
    ['actor', 'target', 'costCenter', 'changes', 'details', 'ip', 'userAgent'],
  ),
};
