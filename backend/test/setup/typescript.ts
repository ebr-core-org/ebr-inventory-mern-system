// Runs before every test file. Tests load the app with Node's own require (createRequire), which
// can't read .ts files; tsx's require hook lets it, the same way `npm run dev` runs the sources.
// Registered once per worker: setup files run again for every test file.
import { register } from 'tsx/cjs/api';

const state = globalThis as { __tsxRegistered?: boolean };
if (!state.__tsxRegistered) {
  register();
  state.__tsxRegistered = true;
}
