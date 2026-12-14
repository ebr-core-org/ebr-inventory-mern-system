import request from 'supertest';
import app from '../../src/app';
import { authCookie, type TestUser } from './factories';

// Requests to the API signed in as `user`, optionally in a cost center (X-Cost-Center):
//   const res = await as(admin, 'carlota').post('/api/transactions', body);
export function as(user: TestUser, costCenter?: string) {
  const send = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: string | object) => {
    let req = request(app)[method](path).set('Cookie', authCookie(user));
    if (costCenter) req = req.set('X-Cost-Center', costCenter);
    return body === undefined ? req : req.send(body);
  };
  return {
    get: (path: string) => send('get', path),
    post: (path: string, body?: string | object) => send('post', path, body),
    patch: (path: string, body?: string | object) => send('patch', path, body),
    delete: (path: string) => send('delete', path),
  };
}

