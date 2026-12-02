const request = require('supertest');
const app = require('../../src/app');
const { authCookie } = require('./factories');

// Requests to the API signed in as `user`, optionally in a cost center (X-Cost-Center):
//   const res = await as(admin, 'carlota').post('/api/transactions', body);
function as(user, costCenter) {
  const send = (method, path, body) => {
    let req = request(app)[method](path).set('Cookie', authCookie(user));
    if (costCenter) req = req.set('X-Cost-Center', costCenter);
    return body === undefined ? req : req.send(body);
  };
  return {
    get: (path) => send('get', path),
    post: (path, body) => send('post', path, body),
    patch: (path, body) => send('patch', path, body),
    delete: (path) => send('delete', path),
  };
}

module.exports = { as };
