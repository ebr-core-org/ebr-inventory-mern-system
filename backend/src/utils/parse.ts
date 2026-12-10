import mongoose from 'mongoose';
import HttpError from './httpError';

// "YYYY-MM-DD" → Date at UTC midnight. Throws a 400 for anything else.
export function parseDay(value: unknown, label = 'Date'): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  const date = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  // Date.UTC rolls over out-of-range parts (Feb 30 → Mar 2, month 13 → next January): a real day
  // comes back with the same month and day it was given.
  // date is only set when match is.
  if (!date || date.getUTCMonth() !== +match![2] - 1 || date.getUTCDate() !== +match![3]) {
    throw new HttpError(400, `${label} is not a valid date`);
  }
  return date;
}

// Today as a calendar day, in the server's local time zone.
export function today(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function parseWholeNumber(value: unknown, label: string, { min = 0 }: { min?: number } = {}): number {
  const number = value === '' || value == null ? NaN : Number(value);
  if (!Number.isInteger(number) || number < min) {
    throw new HttpError(400, `${label} must be a whole number${min > 0 ? ` of at least ${min}` : ' (0 or more)'}`);
  }
  return number;
}

export function parseObjectId<T>(value: T, label = 'ID'): T {
  if (!mongoose.isValidObjectId(value)) throw new HttpError(400, `${label} is not valid`);
  return value;
}

// Literal, case-insensitive "contains" match for user-typed search text.
export function containsRegex(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

// The separate words of user-typed search text.
export function searchWords(text: unknown): string[] {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean);
}

// A row matches when every word appears in at least one of `fields`, in any order.
// null when there are no words.
export function allWordsFilter(text: unknown, fields: string[]) {
  const words = searchWords(text);
  if (!words.length) return null;
  return { $and: words.map((word) => ({ $or: fields.map((field) => ({ [field]: containsRegex(word) })) })) };
}

// parseInt reads query values as text, whatever their type.
export function parsePage(
  query: { page?: unknown; limit?: unknown },
  { defaultLimit = 10, maxLimit = 50 }: { defaultLimit?: number; maxLimit?: number } = {},
) {
  const page = Math.max(1, parseInt(query.page as string, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit as string, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

