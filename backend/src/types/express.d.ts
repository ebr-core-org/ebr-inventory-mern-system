// The fields the auth middleware (middleware/auth.js) adds to every signed-in request.
// Type-only: nothing here runs.
import type User from '../models/User';
import type { CostCenter } from '../config/costCenters';

declare global {
  namespace Express {
    interface Request {
      // The signed-in user (protect).
      user?: InstanceType<typeof User>;
      // The cost center the request works in (resolveCostCenter).
      costCenter?: CostCenter;
    }
  }
}

export {};
