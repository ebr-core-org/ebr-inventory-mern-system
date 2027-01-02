// Sets the low stock threshold of every item in the TIRES category to 4, in every cost center,
// archived items included. A different threshold an item already has is replaced. Only that exact
// category: MOTORCYCLE TIRES and RECAP TIRES stay as they are. Balances and ledgers don't change.
//
//   npx tsx scripts/set-tires-threshold.ts --by=<admin user ID>            preview: changes nothing
//   npx tsx scripts/set-tires-threshold.ts --by=<admin user ID> --apply    sets them
//
// With --apply it sets them all in one MongoDB transaction (all or nothing) and records each change
// in the Activity log. Safe to re-run: items already at 4 are skipped. Back up the database first (mongodump).
import mongoose, { type Types } from 'mongoose';
import connectDB from '../src/config/db';
import Item from '../src/models/Item';
import User from '../src/models/User';
import AuditLog from '../src/models/AuditLog';
import { costCenterLabel } from '../src/config/costCenters';
import { describe, itemTarget } from '../src/services/audit.service';

const CATEGORY = 'TIRES';
const THRESHOLD = 4;

// The admin making the change, for the Activity log.
interface Admin {
  _id: Types.ObjectId;
  userId: string;
  name: string;
  role: string;
}
type PlannedItem = Awaited<ReturnType<typeof planThresholds>>[number];

function readArgs(argv: string[]) {
  const by = argv.find((arg) => arg.startsWith('--by='))?.slice('--by='.length);
  if (!by) throw new Error('Usage: npx tsx scripts/set-tires-threshold.ts --by=<admin user ID> [--apply]');
  return { by, apply: argv.includes('--apply') };
}

// The items to change, as they are now. Reads only.
function planThresholds() {
  return Item.find({ category: CATEGORY, lowStockThreshold: { $ne: THRESHOLD } })
    .sort({ itemId: 1 })
    .select('itemId costCenter code brand typeDesign lowStockThreshold archivedAt')
    .lean();
}

// Sets the thresholds and returns how many items changed. An item whose category or threshold was
// edited since the plan is left alone.
async function applyThresholds(plan: PlannedItem[], admin: Admin): Promise<number> {
  const actor = { user: admin._id, userId: admin.userId, name: admin.name, role: admin.role };
  return mongoose.connection.transaction(async (session) => {
    const logs = [];
    for (const item of plan) {
      const from = item.lowStockThreshold ?? null;
      const { modifiedCount } = await Item.updateOne(
        { _id: item._id, category: CATEGORY, lowStockThreshold: from },
        { lowStockThreshold: THRESHOLD },
        { session },
      );
      if (!modifiedCount) continue;
      logs.push({
        action: 'item.update',
        actor,
        costCenter: item.costCenter,
        target: itemTarget(item),
        changes: { lowStockThreshold: { from: from ?? '', to: THRESHOLD } },
        userAgent: 'scripts/set-tires-threshold.ts',
      });
    }
    if (logs.length) await AuditLog.create(logs, { session, ordered: true });
    return logs.length;
  });
}

function printPlan(plan: PlannedItem[]) {
  console.table(
    plan.map((item) => ({
      'Item ID': item.itemId,
      Warehouse: costCenterLabel(item.costCenter),
      Item: describe(item),
      Archived: item.archivedAt ? 'yes' : '',
      'Threshold now': item.lowStockThreshold ?? 'none',
    })),
  );
  const replaced = plan.filter((item) => item.lowStockThreshold != null).length;
  console.log(`${CATEGORY} items to set to ${THRESHOLD}: ${plan.length} (${replaced} with another threshold now)`);
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  await connectDB();
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}`);

  const admin = await User.findOne({ userId: args.by.toLowerCase(), role: 'admin', isActive: true }).lean();
  if (!admin) throw new Error(`--by: no active admin account with the ID "${args.by}".`);

  const plan = await planThresholds();
  if (!plan.length) {
    console.log(`Nothing to do: every ${CATEGORY} item already has a threshold of ${THRESHOLD}.`);
    return;
  }
  printPlan(plan);

  if (!args.apply) {
    console.log('\nPreview only. Nothing was changed. Run again with --apply to set them.');
    return;
  }
  const changed = await applyThresholds(plan, admin);
  console.log(`\nSet ${changed} item(s) to ${THRESHOLD}. Refresh the app on other PCs to see the change.`);
  if (changed < plan.length) console.log(`${plan.length - changed} item(s) were edited meanwhile and left alone. Run again to check them.`);
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

export { planThresholds, applyThresholds };
