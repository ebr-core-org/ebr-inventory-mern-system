import mongoose from 'mongoose';
import type { Request } from 'express';
import AuditLog from '../models/AuditLog';
import logger from '../config/logger';

const { RETENTION_SECONDS } = AuditLog;

// The item fields an entry names the item by.
interface ItemLike {
  _id?: mongoose.Types.ObjectId;
  itemId?: string | null;
  code?: string | null;
  brand?: string | null;
  typeDesign?: string | null;
}

// Who did it: a user document, or the user found at login.
interface ActorLike {
  _id: mongoose.Types.ObjectId;
  userId?: string;
  name?: string;
  role?: string | null;
}

// What an entry is about (the schema's target.type values).
export interface AuditTarget {
  type: 'item' | 'user' | 'transaction' | 'receiving' | 'transfer';
  id?: mongoose.Types.ObjectId;
  label?: string;
}

// One entry to write. action: one of AuditLog.ACTIONS.
export interface AuditEntryInput {
  action: string;
  target?: AuditTarget;
  changes?: Record<string, unknown> | null;
  details?: Record<string, unknown>;
  actor?: ActorLike | null;
}

// "ITM-00012 · 2.25-17 TUBE · IZUMI TUBE · TUBE"
export function describe({ code, brand, typeDesign }: ItemLike) {
  return [code, brand, typeDesign].filter(Boolean).join(' · ');
}

export function itemTarget(item: ItemLike): AuditTarget {
  return {
    type: 'item',
    id: item._id,
    label: [item.itemId, describe(item)].filter(Boolean).join(' · '),
  };
}

function actorOf(user: ActorLike | null | undefined) {
  return user ? { user: user._id, userId: user.userId, name: user.name, role: user.role } : undefined;
}

// Writes one entry for the signed-in user (or `actor`, e.g. at login). Pass the request's
// MongoDB session so the entry is saved, or rolled back, together with the change.
export async function record(
  req: Request,
  { action, target, changes, details, actor = req.user }: AuditEntryInput,
  session?: mongoose.ClientSession,
) {
  const [entry] = await AuditLog.create(
    [
      {
        action,
        actor: actorOf(actor),
        costCenter: req.costCenter,
        target,
        changes,
        details,
        ip: req.ip,
        userAgent: String(req.get('User-Agent') ?? '').slice(0, 300),
      },
    ],
    { session },
  );
  return entry;
}

// For logins and logouts: a logging problem is reported but never stops anyone signing in.
export async function recordQuietly(req: Request, entry: AuditEntryInput) {
  try {
    await record(req, entry);
  } catch (err) {
    logger.error({ err, action: entry.action }, 'Could not write audit log entry');
  }
}

// { field: { from, to } } for the fields whose value differs, or null when nothing changed.
export function diff(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const from = before[field] ?? '';
    const to = after[field] ?? '';
    if (from !== to) changes[field] = { from, to };
  }
  return Object.keys(changes).length ? changes : null;
}

// MongoDB keeps an existing TTL index's expiry when the code asks for a new one, so a
// changed RETENTION_SECONDS is applied here at startup. Returns { from, to } when it changed.
export async function syncAuditRetention() {
  const indexes = await AuditLog.collection.indexes().catch(() => []); // no collection yet
  const ttl = indexes.find((index) => index.expireAfterSeconds != null);
  if (!ttl || ttl.expireAfterSeconds === RETENTION_SECONDS) return null;

  // Only called once connected (server.ts), so the connection has a db.
  await mongoose.connection.db!.command({
    collMod: AuditLog.collection.collectionName,
    index: { name: ttl.name, expireAfterSeconds: RETENTION_SECONDS },
  });
  return { from: ttl.expireAfterSeconds, to: RETENTION_SECONDS };
}

