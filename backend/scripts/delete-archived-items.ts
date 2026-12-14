// Permanently deletes a cost center's archived items, with everything that points to them:
// their transactions (ledger entries and reservations) and their lines on receiving report /
// batch out slips (a slip left with no lines is deleted too). Audit log entries are kept.
// Items on a stock transfer are skipped: the other cost center's half needs them.
//
//   npx tsx scripts/delete-archived-items.ts <cost-center> --expect-db=<database name>                   preview, changes nothing
//   npx tsx scripts/delete-archived-items.ts <cost-center> --expect-db=<database name> --confirm=<code>  deletes
//
// The preview prints the code. It stands for the exact records listed, so if any of them changed
// since, nothing is deleted. Full copies of the records are saved to scripts/output/ first.
// Back up the database too (mongodump).
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mongoose, { type ClientSession } from 'mongoose';

// Run as a script: never create collections or indexes, so a preview only reads. Must be set
// before the models load.
if (require.main === module) {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
}

const connectDB = require('../src/config/db') as typeof import('../src/config/db');
const Item = require('../src/models/Item') as typeof import('../src/models/Item');
const Transaction = require('../src/models/Transaction') as typeof import('../src/models/Transaction');
const ReceivingReport = require('../src/models/ReceivingReport') as typeof import('../src/models/ReceivingReport');
const StockTransfer = require('../src/models/StockTransfer') as typeof import('../src/models/StockTransfer');
const { COST_CENTER_VALUES, isCostCenter, costCenterLabel } = require('../src/config/costCenters') as typeof import('../src/config/costCenters');

const { EJSON } = mongoose.mongo.BSON;
type CostCenter = import('../src/config/costCenters').CostCenter;
type Plan = Awaited<ReturnType<typeof planDeletion>>;
const USAGE = `Usage: npx tsx scripts/delete-archived-items.ts <${COST_CENTER_VALUES.join('|')}> --expect-db=<database name> [--confirm=<code>]`;

const dayText = (date: Date | string | number) => new Date(date).toISOString().slice(0, 10);
const toText = (value: unknown, indent?: number) => EJSON.stringify(value, null, indent, { relaxed: false });

function parseArgs(argv: string[]) {
  const [costCenter, ...rest] = argv;
  if (!isCostCenter(costCenter)) throw new Error(`The first argument must be a cost center.\n${USAGE}`);
  const args: { costCenter: CostCenter; expectDb?: string; confirm?: string } = { costCenter };
  for (const arg of rest) {
    const match = arg.match(/^--(expect-db|confirm)=(.+)$/);
    if (!match) throw new Error(`Unknown argument "${arg}".\n${USAGE}`);
    args[match[1] === 'confirm' ? 'confirm' : 'expectDb'] = match[2].trim();
  }
  if (!args.expectDb) throw new Error(`--expect-db is required (the database name you mean to change).\n${USAGE}`);
  // Checked above: expectDb is set.
  return args as typeof args & { expectDb: string };
}

// Refuses to go on unless connected to the database named on the command line.
function assertDatabase(expectDb: string) {
  const actual = mongoose.connection.name;
  if (actual !== expectDb) {
    throw new Error(`Connected to database "${actual}", but --expect-db is "${expectDb}". Nothing was changed.`);
  }
}

// Everything that would be deleted or changed, as full documents. Only reads.
async function planDeletion(costCenter: CostCenter, session: ClientSession | null = null) {
  const archived = await Item.find({ costCenter, archivedAt: { $ne: null } }).sort({ _id: 1 }).session(session).lean();
  const archivedIds = archived.map((item) => item._id);

  const transferred = await Transaction.distinct('item', { item: { $in: archivedIds }, transfer: { $ne: null } }).session(session);
  const transfers = await StockTransfer.find({
    $or: [{ 'lines.fromItem': { $in: archivedIds } }, { 'lines.toItem': { $in: archivedIds } }],
  })
    .select('lines.fromItem lines.toItem')
    .session(session)
    .lean();
  const onTransfer = new Set([...transferred, ...transfers.flatMap((t) => t.lines.flatMap((l) => [l.fromItem, l.toItem]))].map(String));

  const items = archived.filter((item) => !onTransfer.has(String(item._id)));
  const skipped = archived.filter((item) => onTransfer.has(String(item._id)));
  const itemIds = items.map((item) => item._id);
  const ids = new Set(itemIds.map(String));
  const transactions = await Transaction.find({ item: { $in: itemIds } }).sort({ _id: 1 }).session(session).lean();
  const slips = await ReceivingReport.find({ 'lines.item': { $in: itemIds } }).sort({ _id: 1 }).session(session).lean();
  const foreign = slips.filter((slip) => slip.costCenter !== costCenter);
  if (foreign.length) {
    throw new Error(`${foreign.length} slip(s) of another cost center use these items (${foreign.map((s) => s._id).join(', ')}). Nothing was changed.`);
  }
  const emptied = slips.filter((slip) => slip.lines.every((line) => ids.has(String(line.item))));

  const code = crypto
    .createHash('sha256')
    .update(toText({ db: mongoose.connection.name, costCenter, items, transactions, slips }))
    .digest('hex')
    .slice(0, 12);
  return { costCenter, items, skipped, transactions, slips, emptied, code };
}

function printPlan(plan: Plan) {
  const entriesOf = new Map<string, number>();
  const reserved = new Set<string>();
  for (const entry of plan.transactions) {
    const id = String(entry.item);
    entriesOf.set(id, (entriesOf.get(id) ?? 0) + 1);
    if (entry.type === 'RESERVE') reserved.add(id);
  }
  const row = (item: Plan['items'][number]) => ({
    'Item ID': item.itemId ?? '(no ID)',
    Description: [item.code, item.brand, item.typeDesign].filter(Boolean).join(' · '),
    Balance: item.balance,
    Transactions: entriesOf.get(String(item._id)) ?? 0,
    Archived: dayText(item.archivedAt!), // archived items only
  });

  console.log(`\n${costCenterLabel(plan.costCenter)} · archived items to delete: ${plan.items.length}`);
  if (plan.items.length) console.table(plan.items.map(row));
  if (plan.skipped.length) {
    console.log(`Skipped, on a stock transfer (kept archived): ${plan.skipped.length}`);
    console.table(plan.skipped.map((item) => ({ 'Item ID': item.itemId, Description: item.code, Balance: item.balance })));
  }
  if (plan.slips.length) {
    const emptied = new Set(plan.emptied);
    const ids = new Set(plan.items.map((item) => String(item._id)));
    console.log('Slips with their lines:');
    console.table(
      plan.slips.map((slip) => ({
        Kind: slip.kind === 'OUT' ? 'Batch Out' : 'Receiving',
        'Ref. No.': slip.reportNo || '—',
        Date: dayText(slip.date),
        'Lines removed': `${slip.lines.filter((line) => ids.has(String(line.item))).length} of ${slip.lines.length}`,
        Result: emptied.has(slip) ? 'slip deleted' : 'slip kept',
      })),
    );
  }
  console.log(`Items: ${plan.items.length} · Transactions: ${plan.transactions.length} · Slips changed: ${plan.slips.length - plan.emptied.length} · Slips deleted: ${plan.emptied.length}`);
  const withStock = plan.items.filter((item) => item.balance !== 0).length;
  if (withStock) console.log(`Warning: ${withStock} of these items have a balance other than 0`);
  if (reserved.size) console.log(`Warning: ${reserved.size} of these items have pending reservations`);
}

// Full copies of every record the deletion removes or changes, to put back if needed.
function saveBackup(plan: Plan, dir = path.join(__dirname, 'output')) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `delete-archived-items-${plan.costCenter}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const { costCenter, code, items, transactions, slips } = plan;
  const record = { at: new Date(), database: mongoose.connection.name, costCenter, code, items, transactions, slips };
  fs.writeFileSync(file, `${toText(record, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return file;
}

// Deletes what `code` stands for, all or nothing.
async function applyDeletion(costCenter: CostCenter, code: string) {
  return mongoose.connection.transaction(async (session) => {
    const plan = await planDeletion(costCenter, session);
    if (plan.code !== code) {
      throw new Error('The records changed since the preview (or the code is wrong). Nothing was deleted. Preview again.');
    }
    const itemIds = plan.items.map((item) => item._id);
    const emptiedIds = plan.emptied.map((slip) => slip._id);
    const expect = (what: string, actual: number, expected: number) => {
      if (actual !== expected) throw new Error(`Expected ${expected} ${what} but matched ${actual}. Nothing was deleted.`);
    };

    const items = await Item.deleteMany({ _id: { $in: itemIds }, costCenter, archivedAt: { $ne: null } }, { session });
    expect('items', items.deletedCount, itemIds.length);
    const entries = await Transaction.deleteMany({ item: { $in: itemIds } }, { session });
    expect('transactions', entries.deletedCount, plan.transactions.length);
    const deletedSlips = await ReceivingReport.deleteMany({ _id: { $in: emptiedIds }, costCenter }, { session });
    expect('empty slips', deletedSlips.deletedCount, emptiedIds.length);
    const changedSlips = await ReceivingReport.updateMany(
      { costCenter, 'lines.item': { $in: itemIds } },
      { $pull: { lines: { item: { $in: itemIds } } } },
      { session },
    );
    expect('slips to change', changedSlips.modifiedCount, plan.slips.length - emptiedIds.length);

    return {
      items: items.deletedCount,
      transactions: entries.deletedCount,
      slipsDeleted: deletedSlips.deletedCount,
      slipsChanged: changedSlips.modifiedCount,
    };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await connectDB();
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}`);
  assertDatabase(args.expectDb);
  // MongoDB doesn't mind a database that doesn't exist: on the wrong cluster it just looks empty.
  if (!(await Item.exists({ costCenter: args.costCenter }))) {
    throw new Error(`No ${costCenterLabel(args.costCenter)} items at all in this database: probably the wrong cluster. Check MONGO_URI. Nothing was changed.`);
  }

  const plan = await planDeletion(args.costCenter);
  printPlan(plan);
  if (!plan.items.length) {
    console.log('Nothing to delete.');
    return;
  }
  if (!args.confirm) {
    console.log(`\nPreview only: nothing was deleted. To delete exactly these records, add --confirm=${plan.code}`);
    return;
  }
  if (args.confirm !== plan.code) {
    throw new Error('The records changed since the preview (or the code is wrong). Nothing was deleted. Preview again.');
  }
  console.log(`\nCopy of the records saved to ${saveBackup(plan)}`);
  const done = await applyDeletion(args.costCenter, args.confirm);
  console.log(`Deleted ${done.items} items, ${done.transactions} transactions and ${done.slipsDeleted} empty slips; ${done.slipsChanged} slips changed.`);
  console.log('Refresh the app on other PCs to see the change.');
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

export { parseArgs, assertDatabase, planDeletion, saveBackup, applyDeletion };
