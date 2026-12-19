// The cost centers (branches). Each has its own items, transactions, reservations,
// receiving reports and reports. Keep in step with frontend utils/costCenters.ts.
export type CostCenter = 'warehouse-1' | 'servitek' | 'repair-shop' | 'accessory-shop' | 'carlota' | 'ryan-peddling' | 'tyrepro';

export const COST_CENTERS: { value: CostCenter; label: string }[] = [
  { value: 'warehouse-1', label: 'Warehouse #1' },
  { value: 'servitek', label: 'Servitek (#2 - #7)' },
  { value: 'repair-shop', label: 'Repair shop' },
  { value: 'accessory-shop', label: 'Accessory shop' },
  { value: 'carlota', label: 'Carlota' },
  { value: 'ryan-peddling', label: 'Ryan Peddling' },
  { value: 'tyrepro', label: 'Tyrepro' },
];
export const COST_CENTER_VALUES = COST_CENTERS.map((c) => c.value);

// Where data saved before cost centers existed belongs (scripts/migrate-cost-centers.ts).
export const DEFAULT_COST_CENTER: CostCenter = 'servitek';

export const isCostCenter = (value: unknown): value is CostCenter => (COST_CENTER_VALUES as unknown[]).includes(value);
export const costCenterLabel = (value: string): string => COST_CENTERS.find((c) => c.value === value)?.label ?? value;

// The label for a download's file name: letters, digits and dashes, words joined by "_".
// "Servitek (#2 - #7)" → "Servitek_2-7", "Warehouse #1" → "Warehouse_1".
export const costCenterFileName = (value: string) =>
  costCenterLabel(value)
    .replace(/\s*-\s*/g, '-')
    .replace(/[^A-Za-z0-9-]+/g, '_')
    .replace(/_?-_?/g, '-')
    .replace(/^_+|_+$/g, '');

// The cost centers a user may work in. Admins: every one. Everyone else: the ones an admin
// assigned (costCenters), or the single costCenter on accounts saved before that
// (scripts/migrate-user-cost-centers.ts moves them over). Keep in step with frontend utils/costCenters.ts.
interface CostCenterUser {
  role?: string;
  costCenters?: string[] | null;
  costCenter?: string | null;
}

export function userCostCenters(user: CostCenterUser | null | undefined): CostCenter[] {
  if (!user) return [];
  if (user.role === 'admin') return [...COST_CENTER_VALUES];
  if (user.costCenters?.length) return COST_CENTER_VALUES.filter((value) => user.costCenters!.includes(value));
  return isCostCenter(user.costCenter) ? [user.costCenter] : [];
}

