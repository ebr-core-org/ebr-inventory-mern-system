import mongoose from 'mongoose';

// Every action an audit log entry can record. See services/audit.service.js.
const ACTIONS = [
  'auth.login',
  'auth.login_failed',
  'auth.logout',
  'user.create',
  'user.update',
  'user.unlock',
  'item.create',
  'item.update',
  'item.archive',
  'item.restore',
  'item.batch_archive',
  'item.batch_restore',
  'item.balance_check',
  'item.balance_uncheck',
  'item.batch_balance_check',
  'item.batch_balance_uncheck',
  'item.import',
  'item.import_undo',
  'item.export',
  'item.list_export',
  'item.move',
  'transaction.create',
  'transaction.release',
  'transaction.cancel',
  'transaction.rollback',
  'transaction.update',
  'transaction.adjust',
  'transaction.count_verified',
  'receiving.create',
  'batchout.create',
  'receiving.redate',
  'batchout.redate',
  'transfer.create',
  'transfer.rollback',
  'report.export',
  'report.transactions_export',
  'report.reconcile_export',
  'report.stockcard_export',
  'report.warehouses_export',
];

// How long entries are kept. Changing it also updates an existing database's TTL index
// at startup (services/audit.service.js syncAuditRetention).
const RETENTION_SECONDS = 30 * 24 * 60 * 60; // 30 days

// Who did what, to what, and when. Append-only: entries are never edited or deleted
// by the app; MongoDB removes them after RETENTION_SECONDS (TTL index below).
const auditLogSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    action: { type: String, enum: ACTIONS, required: true },
    // A copy of the user at the time, so the entry stays readable if they're renamed.
    // Empty for failed logins (the attempted ID is in details).
    actor: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      userId: String,
      name: String,
      role: String,
    },
    target: {
      type: { type: String, enum: ['item', 'user', 'transaction', 'receiving', 'transfer'] },
      id: mongoose.Schema.Types.ObjectId,
      label: String,
    },
    // The cost center the item, transaction or report belongs to. Empty for logins and users.
    costCenter: String,
    // Edits: { field: { from, to } } for the fields that changed.
    changes: mongoose.Schema.Types.Mixed,
    details: mongoose.Schema.Types.Mixed,
    ip: String,
    userAgent: String,
  },
  { versionKey: false },
);

auditLogSchema.index({ action: 1, at: -1 });
auditLogSchema.index({ 'actor.user': 1, at: -1 });
auditLogSchema.index({ 'target.id': 1, at: -1 });
auditLogSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

// Append-only. (TTL expiry runs inside MongoDB, so it isn't blocked by this.)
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
auditLogSchema.pre(WRITE_OPS, { document: true, query: true }, function refuse() {
  throw new Error('Audit log entries cannot be changed or deleted');
});

export = Object.assign(mongoose.model('AuditLog', auditLogSchema), { ACTIONS, RETENTION_SECONDS });
