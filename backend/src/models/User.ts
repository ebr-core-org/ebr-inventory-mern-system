import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { COST_CENTER_VALUES } from '../config/costCenters';
import { PERMISSION_VALUES } from '../config/permissions';

const SALT_ROUNDS = 12;
const ROLES = ['admin', 'warehouse', 'encoder', 'accounting', 'sales'];

const userSchema = new mongoose.Schema(
  {
    // The "ID" typed on the login screen. Stored lowercase so login is case-insensitive.
    userId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 16,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    passwordHash: { type: String, required: true, select: false },
    // admin: everything. warehouse, encoder, accounting and sales: what `permissions` allows.
    role: { type: String, enum: ROLES, default: 'warehouse' },
    // Ticked per account by an admin, starting from the role's defaults (config/permissions.js).
    // Empty for admins, who can do everything. Missing on accounts saved before permissions.
    permissions: { type: [{ type: String, enum: PERMISSION_VALUES }], default: undefined },
    // The cost centers a warehouse user or encoder may work in (and switch between when there
    // are several). Admins have none: they switch between all of them (see middleware/auth.js
    // resolveCostCenter and config/costCenters.js userCostCenters).
    costCenters: { type: [{ type: String, enum: COST_CENTER_VALUES }], default: undefined },
    // Before costCenters: the single cost center. Only read on accounts not yet migrated
    // (scripts/migrate-user-cost-centers.ts).
    costCenter: { type: String, enum: [...COST_CENTER_VALUES, null], default: undefined },
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
    // Put in each session token at login (claim sv). Signing out adds 1, which ends every session
    // the user has, on every computer (middleware/auth.ts). Missing on accounts saved before: 0.
    sessionVersion: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret: { passwordHash?: string; __v?: number }) => {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

userSchema.methods.setPassword = async function setPassword(password: string) {
  this.passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
};

userSchema.methods.checkPassword = function checkPassword(password: string) {
  return bcrypt.compare(password, this.passwordHash);
};

export = Object.assign(mongoose.model('User', userSchema), { ROLES });
