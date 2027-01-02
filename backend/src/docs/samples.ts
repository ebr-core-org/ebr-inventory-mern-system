// Made-up data for the samples. Never put real customers, users or stock here.
export const USER_ID = '6720a1b2c3d4e5f601234501';
export const ADMIN_ID = '6720a1b2c3d4e5f601234502';
export const ITEM_ID = '6720a1b2c3d4e5f601234510';
export const OTHER_ITEM_ID = '6720a1b2c3d4e5f601234511';
export const TRANSACTION_ID = '6720a1b2c3d4e5f601234520';
export const OTHER_TRANSACTION_ID = '6720a1b2c3d4e5f601234521';
export const SLIP_ID = '6720a1b2c3d4e5f601234530';
export const TRANSFER_ID = '6720a1b2c3d4e5f601234540';
export const IMPORT_ID = '6720a1b2c3d4e5f601234550';
export const AUDIT_ID = '6720a1b2c3d4e5f601234560';

export const DAY = '2026-12-23T00:00:00.000Z';
export const EARLIER_DAY = '2026-12-01T00:00:00.000Z';
export const NOW = '2026-12-23T02:15:30.000Z';

export const user = {
  _id: USER_ID,
  userId: 'sample.clerk',
  name: 'Sample Clerk',
  role: 'warehouse',
  permissions: ['addItems', 'addTransactions', 'viewItems'],
  costCenters: ['servitek', 'carlota'],
  isActive: true,
  lastLoginAt: NOW,
  sessionVersion: 0,
  createdAt: '2026-10-01T01:00:00.000Z',
  updatedAt: NOW,
};

// The few fields that name an item.
export const itemRef = { _id: ITEM_ID, itemId: 'ITM-00012', category: 'TUBES', code: '2.25-17 TUBE', brand: 'SAMPLE BRAND', typeDesign: 'TUBE' };
const { category: _category, ...itemName } = itemRef;
export { itemName };

// An item as the lists and lookups send it.
export const item = {
  ...itemRef,
  balance: 40,
  balanceForwarded: 50,
  transactionCount: 2,
  lastTransactionDate: DAY,
  lastTransactionAt: NOW,
  lastTransactionType: 'OUT',
  archivedAt: null,
  balanceCheck: null,
  lowStockThreshold: 10,
};

// A pricelist row.
export const priceRow = { ...itemRef, fleetPrice: 100, wholesalePrice: 110.5, srp: null, promo: 'Sample promo', fitment: 'Sample vehicle' };

// The whole saved item, as saving an item or a transaction sends it back.
export const savedItem = {
  ...item,
  costCenter: 'servitek',
  createdBy: USER_ID,
  createdAt: '2026-12-01T01:00:00.000Z',
  updatedAt: NOW,
  __v: 0,
};

export const balanceCheck = { on: DAY, balance: 40, by: ADMIN_ID, byName: 'Sample Admin', at: NOW };

// The whole saved transaction.
export const transaction = {
  _id: TRANSACTION_ID,
  item: ITEM_ID,
  date: DAY,
  type: 'OUT',
  quantity: 10,
  customerName: 'SAMPLE CUSTOMER',
  notes: '',
  isBalanceForwarded: false,
  endingBalance: 40,
  createdBy: USER_ID,
  createdAt: NOW,
  updatedAt: NOW,
  __v: 0,
};

// Entries as an item's lists send them.
export const entry = { _id: TRANSACTION_ID, date: DAY, type: 'OUT', quantity: 10, customerName: 'SAMPLE CUSTOMER', notes: '', endingBalance: 40 };
export const openingEntry = {
  _id: OTHER_TRANSACTION_ID,
  date: EARLIER_DAY,
  type: 'IN',
  quantity: 50,
  customerName: 'BALANCE FORWARDED',
  notes: '',
  endingBalance: 50,
};
