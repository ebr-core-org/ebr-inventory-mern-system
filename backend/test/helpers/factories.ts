import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../../src/models/User';
import { AUTH_COOKIE } from '../../src/middleware/auth';
import { jwtSecret } from '../../src/config/env';

// A saved user, as createUser returns it.
export type TestUser = InstanceType<typeof User>;

export const PASSWORD = 'password123';
// Hashed once with few rounds: the app's 12 rounds would make every test user take ~250 ms.
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

let seq = 0;

// A saved user. Pass role, permissions, costCenters, isActive... to override the defaults.
export async function createUser(overrides: Record<string, unknown> = {}): Promise<TestUser> {
  seq += 1;
  return User.create({
    userId: `user${seq}`,
    name: `Test User ${seq}`,
    passwordHash: PASSWORD_HASH,
    role: 'warehouse',
    costCenters: ['servitek'],
    ...overrides,
  });
}

// The Cookie header that signs `user` in, for supertest: request(app).get(...).set('Cookie', authCookie(user)).
export function authCookie(user: Pick<TestUser, 'id' | 'role'>) {
  const token = jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: '1h' });
  return `${AUTH_COOKIE}=${token}`;
}

