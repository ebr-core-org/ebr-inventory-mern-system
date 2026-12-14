// One-time fix for releases saved with the wrong form: a worker saved Bodega Receiving Reports
// (BRR, kind IN) that should have been Batch Out slips (kind OUT). Everything else on the slips
// (date, Ref. No., customer, items, quantities, who saved them and when) is right, so the slips and
// their entries are turned into a Batch Out in place, instead of being rolled back and retyped:
//   - each entry on the slip: type IN → OUT (nothing else changes)
//   - the slip: kind IN → OUT, Received by → Released by
//   - every affected item's ledger is recalculated, so balances and all reports follow
//   - one "Edited a transaction" (type IN → OUT) Activity log entry per entry
//
// Only slips in --cost-center saved by --worker are touched: other cost centers, other users, and
// the worker's own OUT entries / Batch Out slips are never selected.
//
//   npx tsx scripts/convert-brr-to-batch-out.ts --cost-center=carlota --worker=<user ID> --by=<admin user ID> \
//        --expect-db=<database name> [--from=YYYY-MM-DD] [--to=YYYY-MM-DD] [--apply]
//
// Without --apply it only prints what it would do. With --apply it does it all in one MongoDB
// transaction (all or nothing) and saves what it changed to scripts/output/. --expect-db must match
// the database it connects to, so it can't run against the wrong one by mistake. Safe to re-run:
// converted slips are kind OUT, so they're no longer found.
import fs from 'fs';
import path from 'path';
import mongoose, { type Types } from 'mongoose';
import connectDB from '../src/config/db';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import ReceivingReport from '../src/models/ReceivingReport';
import User from '../src/models/User';
import AuditLog from '../src/models/AuditLog';
import { isCostCenter, costCenterLabel, type CostCenter } from '../src/config/costCenters';
import { recalculateItem, walkLedger } from '../src/services/balance.service';
import { itemTarget } from '../src/services/audit.service';
import { parseDay } from '../src/utils/parse';

const { LEDGER_ORDER } = Transaction;
const { kindFilter } = ReceivingReport;

type ArgName = 'cost-center' | 'worker' | 'by' | 'expect-db' | 'from' | 'to';
type Args = ReturnType<typeof parseArgs>;
// A user as these functions read it (lean).
interface Person {
  _id: Types.ObjectId;
  userId: string;
  name: string;
  role: string;
}
type Plan = Awaited<ReturnType<typeof planConversion>>;

const SCRIPT = 'scripts/convert-brr-to-batch-out.js';
const REASON = 'Saved as a receiving report (IN) instead of a Batch Out (OUT)';
const USAGE =
  'Usage: npx tsx scripts/convert-brr-to-batch-out.ts --cost-center=carlota --worker=<user ID> --by=<admin user ID> ' +
  '--expect-db=<database name> [--from=YYYY-MM-DD] [--to=YYYY-MM-DD] [--apply]';

const dayText = (date: Date | string) => new Date(date).toISOString().slice(0, 10);

function parseArgs(argv: string[]) {
  const args: { apply: boolean } & Partial<Record<ArgName, string>> = { apply: false };
  for (const arg of argv) {
    if (arg === '--apply') {
      args.apply = true;
      continue;
    }
    const match = arg.match(/^--(cost-center|worker|by|expect-db|from|to)=(.*)$/);
    if (!match) throw new Error(`Unknown argument "${arg}".\n${USAGE}`);
    args[match[1] as ArgName] = match[2].trim();
  }
  if (!isCostCenter(args['cost-center'])) throw new Error(`--cost-center must be a cost center.\n${USAGE}`);
  if (!args.worker) throw new Error(`--worker is required (the user ID who saved the slips).\n${USAGE}`);
  if (!args.by) throw new Error(`--by is required (the admin doing the fix, for the Activity log).\n${USAGE}`);
  if (!args['expect-db']) throw new Error(`--expect-db is required (the database name you mean to change).\n${USAGE}`);
  const from = args.from ? parseDay(args.from, '--from') : null;
  const to = args.to ? parseDay(args.to, '--to') : null;
  if (from && to && from > to) throw new Error('--from must not be after --to.');
  return {
    costCenter: args['cost-center'],
    worker: args.worker.toLowerCase(),
    by: args.by.toLowerCase(),
    expectDb: args['expect-db'],
    from,
    to,
    apply: args.apply,
  };
}

// Refuses to go on unless connected to the database named on the command line.
function assertDatabase(expectDb: string) {
  const actual = mongoose.connection.name;
  if (actual !== expectDb) {
    throw new Error(`Connected to database "${actual}", but --expect-db is "${expectDb}". Nothing was changed.`);
  }
}

// Finds the worker's receiving reports in the cost center and checks every entry on them.
// `problems` stop the fix; `warnings` are worth a look but don't.
async function planConversion({ costCenter, worker, from, to }: Pick<Args, 'costCenter' | 'from' | 'to'> & { worker: Person }) {
  const dateFilter = from || to ? { date: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};
  const slips = await ReceivingReport.find({ costCenter, createdBy: worker._id, ...kindFilter('IN'), ...dateFilter })
    .sort({ date: 1, createdAt: 1 })
    .lean();

  const costCenterItemIds = (await Item.distinct('_id', { costCenter })) as Types.ObjectId[];
  const inCostCenter = new Set(costCenterItemIds.map(String));
  const lineIds = slips.flatMap((slip) => slip.lines.map((line) => line.transaction).filter(Boolean));
  const entries = await Transaction.find({ _id: { $in: lineIds } }).lean();
  const entryById = new Map(entries.map((entry) => [String(entry._id), entry]));

  const problems = [];
  for (const slip of slips) {
    const name = `Receiving report ${slip.reportNo ? `No. ${slip.reportNo}` : String(slip._id)}`;
    slip.lines.forEach((line, i) => {
      const where = `${name}, line ${i + 1}`;
      const entry = line.transaction && entryById.get(String(line.transaction));
      if (!entry) return problems.push(`${where}: its transaction is missing`);
      if (entry.type !== 'IN') problems.push(`${where}: entry is ${entry.type}, not IN`);
      if (String(entry.createdBy) !== String(worker._id)) problems.push(`${where}: entry was saved by someone else`);
      if (!inCostCenter.has(String(entry.item))) problems.push(`${where}: item is not in ${costCenterLabel(costCenter)}`);
      if (String(entry.item) !== String(line.item)) problems.push(`${where}: entry and slip line are for different items`);
      if (entry.quantity !== line.quantity) problems.push(`${where}: entry and slip line quantities differ`);
      if (entry.isBalanceForwarded) problems.push(`${where}: entry is a balance forwarded`);
      if (entry.transfer) problems.push(`${where}: entry is part of a stock transfer`);
    });
  }

  // The worker's IN entries that aren't on a slip: not expected, so the fix stops rather than guess.
  const loose = await Transaction.countDocuments({
    item: { $in: costCenterItemIds },
    createdBy: worker._id,
    type: 'IN',
    isBalanceForwarded: { $ne: true },
    transfer: null,
    _id: { $nin: lineIds },
    ...dateFilter,
  });
  if (loose) problems.push(`${loose} IN entr${loose === 1 ? 'y' : 'ies'} by ${worker.userId} not on a receiving report (not handled)`);

  // Each affected item: balance now, and after the change (the whole ledger walked again).
  const flipIds = new Set(lineIds.map(String));
  const itemIds = [...new Set(entries.map((entry) => String(entry.item)))];
  const items = await Item.find({ _id: { $in: itemIds } })
    .select('itemId code brand typeDesign costCenter balance archivedAt balanceCheck')
    .sort({ itemId: 1 })
    .lean();
  const warnings = [];
  const itemRows = [];
  for (const item of items) {
    const ledger = await Transaction.find({ item: item._id })
      .sort(LEDGER_ORDER)
      .select('type quantity countedQuantity')
      .lean();
    const flipped = ledger.map((entry) => (flipIds.has(String(entry._id)) ? { ...entry, type: 'OUT' } : entry));
    const after = walkLedger(flipped).balance;
    const label = `${item.itemId} ${item.code}`;
    const lastFlip = ledger.findLastIndex((entry) => flipIds.has(String(entry._id)));
    if (ledger.slice(lastFlip + 1).some((entry) => entry.type === 'ADJUST')) {
      warnings.push(`${label}: has a physical count after these entries; the count's change will differ instead of the balance`);
    }
    if (item.balanceCheck?.on) warnings.push(`${label}: is marked "balance is correct" (${item.balanceCheck.balance}); re-check it`);
    if (item.archivedAt) warnings.push(`${label}: is archived`);
    if (after < 0) warnings.push(`${label}: balance will be negative (${after})`);
    itemRows.push({ item, before: item.balance, after });
  }

  for (const slip of slips) {
    if (!slip.reportNo) continue;
    const existing = await ReceivingReport.exists({ costCenter, reportNo: slip.reportNo, ...kindFilter('OUT') });
    if (existing) warnings.push(`Batch Out No. ${slip.reportNo} already exists in ${costCenterLabel(costCenter)}; this makes a second one`);
  }

  return { slips, entries, itemRows, problems, warnings };
}

function printPlan(plan: Plan, { costCenter, worker }: { costCenter: CostCenter; worker: Person }) {
  console.log(`\n${costCenterLabel(costCenter)} · receiving reports saved by ${worker.userId} (${worker.name})\n`);
  if (!plan.slips.length) return;
  console.table(
    plan.slips.map((slip) => ({
      'Ref. No.': slip.reportNo || '—',
      Date: dayText(slip.date),
      Customer: slip.customerName || '—',
      'Received by': slip.receivedBy || '—',
      Lines: slip.lines.length,
      Quantity: slip.lines.reduce((sum, line) => sum + line.quantity, 0),
      'Saved at': new Date(slip.createdAt).toISOString().slice(0, 16).replace('T', ' '),
    })),
  );
  console.table(
    plan.itemRows.map(({ item, before, after }) => ({
      'Item ID': item.itemId,
      Description: [item.code, item.brand, item.typeDesign].filter(Boolean).join(' · '),
      'Balance now': before,
      'Balance after': after,
    })),
  );
  const quantity = plan.entries.reduce((sum, entry) => sum + entry.quantity, 0);
  console.log(`Slips: ${plan.slips.length} · Entries IN → OUT: ${plan.entries.length} · Quantity: ${quantity} · Items: ${plan.itemRows.length}`);
  for (const warning of plan.warnings) console.log(`Warning: ${warning}`);
}

async function applyConversion(plan: Plan, { costCenter, worker }: { costCenter: CostCenter; worker: Person }, admin: Person) {
  const actor = { user: admin._id, userId: admin.userId, name: admin.name, role: admin.role };
  const entryIds = plan.entries.map((entry) => entry._id);
  const slipIds = plan.slips.map((slip) => slip._id);
  const itemById = new Map(plan.itemRows.map(({ item }) => [String(item._id), item]));
  const slipOf = new Map(plan.slips.flatMap((slip) => slip.lines.map((line) => [String(line.transaction), slip])));

  return mongoose.connection.transaction(async (session) => {
    // Exactly the planned entries, still IN, still the worker's. Anything else changed since → stop.
    const moved = await Transaction.updateMany(
      { _id: { $in: entryIds }, type: 'IN', createdBy: worker._id },
      { $set: { type: 'OUT' } },
      { session, runValidators: true },
    );
    if (moved.modifiedCount !== entryIds.length) {
      throw new Error(`Expected to change ${entryIds.length} entries but matched ${moved.modifiedCount}. Nothing was changed.`);
    }

    let slipsChanged = 0;
    for (const slip of plan.slips) {
      const person = slip.releasedBy || slip.receivedBy || '';
      const res = await ReceivingReport.updateOne(
        { _id: slip._id, costCenter, createdBy: worker._id, ...kindFilter('IN') },
        { $set: { kind: 'OUT', releasedBy: person, receivedBy: '' } },
        { session, runValidators: true },
      );
      slipsChanged += res.modifiedCount;
    }
    if (slipsChanged !== slipIds.length) {
      throw new Error(`Expected to change ${slipIds.length} slips but matched ${slipsChanged}. Nothing was changed.`);
    }

    // One after the other: a MongoDB transaction can't run operations in parallel.
    const balances = [];
    for (const { item } of plan.itemRows) {
      const saved = await recalculateItem(item._id, session);
      // The item exists: it was read for the plan.
      balances.push({ itemId: item.itemId, balance: saved!.balance });
    }

    const logs = plan.entries.map((entry) => {
      const slip = slipOf.get(String(entry._id));
      return {
        action: 'transaction.update',
        actor,
        costCenter,
        target: itemTarget(itemById.get(String(entry.item))!),
        changes: { type: { from: 'IN', to: 'OUT' } },
        details: { transactionId: entry._id, reportNo: slip?.reportNo, reason: REASON },
        userAgent: SCRIPT,
      };
    });
    if (logs.length) await AuditLog.create(logs, { session, ordered: true });

    return { entries: entryIds.length, slips: slipsChanged, balances };
  });
}

// What changed, kept on disk as a record (scripts/output/ is git-ignored).
function saveRecord(plan: Plan, args: Args, result: Awaited<ReturnType<typeof applyConversion>>) {
  const dir = path.join(__dirname, 'output');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `convert-brr-to-batch-out-${args.costCenter}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const record = {
    at: new Date(),
    database: mongoose.connection.name,
    costCenter: args.costCenter,
    worker: args.worker,
    by: args.by,
    slips: plan.slips.map((slip) => ({
      _id: slip._id,
      reportNo: slip.reportNo,
      date: dayText(slip.date),
      before: { kind: slip.kind ?? 'IN', receivedBy: slip.receivedBy, releasedBy: slip.releasedBy },
      after: { kind: 'OUT', receivedBy: '', releasedBy: slip.releasedBy || slip.receivedBy || '' },
    })),
    transactions: plan.entries.map((entry) => ({ _id: entry._id, item: entry.item, quantity: entry.quantity, before: 'IN', after: 'OUT' })),
    items: plan.itemRows.map(({ item, before }) => ({
      itemId: item.itemId,
      before,
      after: result.balances.find((b) => b.itemId === item.itemId)?.balance,
    })),
  };
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return file;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await connectDB();
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}`);
  assertDatabase(args.expectDb);

  const worker = await User.findOne({ userId: args.worker }).lean();
  if (!worker) throw new Error(`--worker: no account with the ID "${args.worker}".`);
  const admin = await User.findOne({ userId: args.by, role: 'admin', isActive: true }).lean();
  if (!admin) throw new Error(`--by: no active admin account with the ID "${args.by}".`);

  const plan = await planConversion({ ...args, worker });
  printPlan(plan, { ...args, worker });
  if (!plan.slips.length) {
    console.log('Nothing to convert.');
    return;
  }
  if (plan.problems.length) {
    for (const problem of plan.problems) console.log(`Problem: ${problem}`);
    throw new Error('Stopped: fix or explain the problems above first. Nothing was changed.');
  }
  if (!args.apply) {
    console.log('\nDry run: nothing was changed. Run again with --apply to do it.');
    return;
  }
  const result = await applyConversion(plan, { ...args, worker }, admin);
  const file = saveRecord(plan, args, result);
  console.log(`\nDone: ${result.slips} slips → Batch Out, ${result.entries} entries IN → OUT. Record saved to ${file}`);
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

export { parseArgs, assertDatabase, planConversion, applyConversion };
