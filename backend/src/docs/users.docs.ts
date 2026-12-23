import { bool, endpoint, input, json, jsonBody, list, obj, oneOf, path, ref, str, type Paths } from './helpers';
import { ROLES, costCenter, permission } from './schemas';
import { NOW, USER_ID, user } from './samples';

const who = 'Admins only.';
const userParam = path('id', "The user's `_id` (not the username).", USER_ID);
const { sessionVersion: _sessionVersion, updatedAt: _updatedAt, ...row } = user;
const { lastLoginAt: _lastLoginAt, ...newUser } = user;
const badId = { 'Not a valid ID': 'User is not valid' };
const badLists = {
  'Unknown permission': 'Unknown permission: flyPlanes',
  'No cost center, or an unknown one':
    'Pick at least one cost center: Warehouse #1, Servitek (#2 - #7), Repair shop, Accessory shop, Carlota, Ryan Peddling, Tyrepro',
};

export const usersPaths: Paths = {
  '/api/users': {
    get: endpoint({
      tag: 'Users',
      id: 'listUsers',
      summary: 'List every account',
      who,
      about: 'Every account, disabled ones too, sorted by name. All of them come at once, with no pages. `lockedUntil` shows who is locked out by wrong passwords.',
      responses: {
        200: json('Every account.', obj({ users: list(ref('UserRow')) }), {
          users: [
            { ...row, lockedUntil: null },
            { ...row, _id: '6720a1b2c3d4e5f601234503', userId: 'sample.locked', name: 'Sample Locked User', lockedUntil: '2026-12-23T02:16:30.000Z' },
          ],
        }),
      },
    }),
    post: endpoint({
      tag: 'Users',
      id: 'createUser',
      summary: 'Add an account',
      who,
      about: `
Creates an account that can sign in at once.

- \`permissions\`: leave it out to use the role's defaults. Send \`[]\` for none.
- **Admins** can do everything in every cost center, so \`permissions\` and \`costCenters\` are ignored for them.
- The role can't be changed later.`,
      body: jsonBody(
        input(
          {
            userId: str('Username, 3 to 16 characters. Saved in lowercase. Must be unique.', { minLength: 3, maxLength: 16 }),
            name: str('Up to 80 characters.', { maxLength: 80 }),
            password: str('At least 8 characters.', { minLength: 8 }),
            role: oneOf(ROLES, 'Default: `warehouse`.'),
            costCenters: list(costCenter, 'At least one. Required unless the role is `admin`.'),
            permissions: list(permission),
          },
          ['userId', 'name', 'password'],
        ),
        {
          "With the role's default permissions": { userId: 'sample.clerk', name: 'Sample Clerk', password: 'a-long-password', role: 'warehouse', costCenters: ['servitek'] },
          'With chosen permissions': {
            userId: 'sample.clerk',
            name: 'Sample Clerk',
            password: 'a-long-password',
            role: 'warehouse',
            costCenters: ['servitek', 'carlota'],
            permissions: ['addItems', 'addTransactions', 'viewItems'],
          },
          'An admin': { userId: 'sample.admin', name: 'Sample Admin', password: 'a-long-password', role: 'admin' },
        },
      ),
      responses: { 201: json('The new account. The password is never sent back.', obj({ user: ref('User') }), { user: { ...newUser, updatedAt: NOW } }) },
      errors: {
        400: {
          'Something left blank': 'Enter an ID, name, and password',
          'Password too short': 'Password must be at least 8 characters',
          'Unknown role': 'Role must be one of: admin, warehouse, encoder, accounting, sales',
          ...badLists,
        },
        409: { 'Username taken': 'That ID is already taken' },
      },
    }),
  },
  '/api/users/{id}': {
    patch: endpoint({
      tag: 'Users',
      id: 'updateUser',
      summary: 'Edit an account',
      who,
      about: `
Send only what changes. It applies from the user's next request, so they don't need to sign in again.

- \`permissions\` and \`costCenters\` **replace** the whole list. Send every value the user should have.
- \`isActive: false\` disables the account and signs it out.
- Admins can be renamed or disabled, but have no permissions or cost centers to set.
- You can't disable your own account, so there is always an active admin.`,
      params: [userParam],
      body: jsonBody(
        input({
          name: str('Up to 80 characters.', { maxLength: 80 }),
          costCenters: list(costCenter, 'At least one.'),
          permissions: list(permission),
          isActive: bool(),
        }),
        {
          Rename: { name: 'Sample Clerk' },
          'Change access': { costCenters: ['servitek', 'carlota'], permissions: ['addItems', 'addTransactions', 'viewItems'] },
          'Disable the account': { isActive: false },
        },
      ),
      responses: { 200: json('The account after the change.', obj({ user: ref('User') }), { user }) },
      errors: {
        400: {
          ...badId,
          'Blank name': 'Enter a name',
          'Name too long': 'Name must be at most 80 characters',
          ...badLists,
          'permissions is not a list': 'permissions must be a list',
          'isActive is not true or false': 'isActive must be true or false',
        },
        404: { 'No such user': 'User not found' },
        409: {
          'Cost centers for an admin': 'Admins switch between every cost center, so they have none to set.',
          'Permissions for an admin': 'Admins can do everything, so they have no permissions to set.',
          'Disabling yourself': "You can't disable your own account.",
        },
      },
    }),
  },
  '/api/users/{id}/unlock': {
    post: endpoint({
      tag: 'Users',
      id: 'unlockUser',
      summary: 'Unlock an account after wrong passwords',
      who,
      about: `
Lets the user try again at once, with all 3 tries back. No body is needed.

It only unlocks the **username**. If their computer is also blocked (10 wrong passwords from one address), that block stays until it runs out.`,
      params: [userParam],
      responses: {
        200: json('Done. `unlocked` is false when the account wasn\'t locked.', obj({ unlocked: bool() }), { unlocked: true }),
      },
      errors: { 400: badId, 404: { 'No such user': 'User not found' } },
    }),
  },
};
