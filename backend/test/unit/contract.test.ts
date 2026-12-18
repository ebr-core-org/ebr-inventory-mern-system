// Contract test: rules that exist twice, once in the backend and once in the frontend, must
// match. The frontend files are plain modules with no dependencies, so they're loaded here
// straight from frontend/src. If one of these fails, change both sides (or the test, if the
// difference is on purpose).
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const backend = {
  permissions: require('../../src/config/permissions') as typeof import('../../src/config/permissions'),
  costCenters: require('../../src/config/costCenters') as typeof import('../../src/config/costCenters'),
  itemId: require('../../src/services/itemId.service') as typeof import('../../src/services/itemId.service'),
  filters: require('../../src/utils/filters') as typeof import('../../src/utils/filters'),
  reports: require('../../src/controllers/reports.controller') as typeof import('../../src/controllers/reports.controller'),
  clock: require('../../src/services/clock.service') as typeof import('../../src/services/clock.service'),
  ReceivingReport: require('../../src/models/ReceivingReport') as typeof import('../../src/models/ReceivingReport'),
};
// The frontend modules aren't type-checked from here (they're the frontend's, checked there).
const frontendFile = (path: string) => import(new URL(`../../../frontend/src/${path}`, import.meta.url).href);
const frontend = {
  permissions: await frontendFile('utils/permissions.ts'),
  costCenters: await frontendFile('utils/costCenters.ts'),
  itemId: await frontendFile('utils/itemId.ts'),
  filters: await frontendFile('utils/filters.ts'),
  sorts: await frontendFile('utils/sorts.ts'),
  limits: await frontendFile('utils/limits.ts'),
};

// Sample accounts covering admins, ticked permissions, role defaults and older accounts.
const USERS = [
  null,
  { role: 'admin', permissions: [] },
  { role: 'warehouse' },
  { role: 'warehouse', permissions: [] },
  { role: 'warehouse', permissions: ['viewItems', 'reconcile'] },
  { role: 'encoder' },
  { role: 'accounting' },
  { role: 'accounting', permissions: ['viewDailyReport'] },
  { role: 'sales' },
  { role: 'unknown' },
];

describe('permissions', () => {
  it('are the same list, in the same order', () => {
    expect(frontend.permissions.PERMISSIONS.map((p: { value: string }) => p.value)).toEqual(backend.permissions.PERMISSION_VALUES);
  });

  it("give each role the same defaults", () => {
    expect(frontend.permissions.ROLE_DEFAULTS).toEqual(backend.permissions.ROLE_DEFAULTS);
  });

  it('allow and refuse the same things for every kind of account', () => {
    for (const user of USERS) {
      for (const permission of [...backend.permissions.PERMISSION_VALUES, 'notAPermission']) {
        expect(frontend.permissions.can(user, permission), `${JSON.stringify(user)} ${permission}`).toBe(
          backend.permissions.can(user, permission),
        );
      }
    }
  });
});

describe('cost centers', () => {
  it('are the same values and labels, in the same order', () => {
    expect(frontend.costCenters.COST_CENTERS).toEqual(backend.costCenters.COST_CENTERS);
    expect(frontend.costCenters.DEFAULT_COST_CENTER).toBe(backend.costCenters.DEFAULT_COST_CENTER);
  });

  it("give each user the same cost centers", () => {
    const users = [
      ...USERS,
      { role: 'warehouse', costCenters: ['carlota', 'servitek', 'mars'] },
      { role: 'warehouse', costCenter: 'repair-shop' },
      { role: 'warehouse', costCenters: [], costCenter: 'carlota' },
      { role: 'warehouse', costCenter: 'mars' },
    ];
    for (const user of users) {
      expect(frontend.costCenters.userCostCenters(user), JSON.stringify(user)).toEqual(backend.costCenters.userCostCenters(user));
    }
  });
});

describe('item IDs', () => {
  it.each(['12', '00012', 'itm-12', ' ITM 12 ', 'ITM-00012', 'itm12', '123456789', '1234567890', '0', '', 'abc', '12a', 'ITM--12', '-12'])(
    'read %j the same way',
    (text) => {
      // The backend says null for "not an item ID", the frontend ''.
      expect(frontend.itemId.parseItemId(text)).toBe(backend.itemId.parseItemId(text) ?? '');
    },
  );
});

describe('sorts and filters', () => {
  const values = (options: { value: string }[]) => options.map((o) => o.value).filter(Boolean).sort();

  it('offer only the item sorts the API accepts', () => {
    const accepted = Object.keys(backend.filters.SORTS).sort();
    expect(values(frontend.sorts.TRANSACTION_SORTS)).toEqual(accepted);
    expect(values(frontend.sorts.ITEM_SORTS)).toEqual(accepted);
  });

  it('offer the Daily Report sorts the API accepts, with the same labels', () => {
    const daily = Object.entries(backend.reports.DAILY_SORTS).map(([value, { label }]) => ({ value, label }));
    expect(frontend.sorts.DAILY_REPORT_SORTS).toEqual(daily);
  });

  it('offer the All Warehouses Balance sorts the API accepts, with the same labels', () => {
    const sorts = Object.entries(backend.reports.WAREHOUSE_SORTS).map(([value, { label }]) => ({ value, label }));
    expect(frontend.sorts.WAREHOUSE_REPORT_SORTS).toEqual(sorts);
  });

  it('use the same "No brand" value', () => {
    expect(frontend.filters.NO_BRAND).toBe(backend.filters.NO_BRAND);
  });
});

describe('limits', () => {
  it('allow the same number of lines on a slip or transfer', () => {
    expect(frontend.limits.LINE_LIMIT).toBe(backend.ReceivingReport.LINE_LIMIT);
  });

  it('offer the same units', () => {
    expect(frontend.limits.UNITS).toEqual(backend.ReceivingReport.UNITS);
  });

  it('warn about a wrong clock at the same drift', () => {
    expect(frontend.limits.MAX_DRIFT_MS).toBe(backend.clock.MAX_DRIFT_MS);
  });
});
