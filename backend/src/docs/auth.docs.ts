import { endpoint, input, int, json, jsonBody, jsonExamples, obj, ref, str, type Paths } from './helpers';
import { user } from './samples';

export const authPaths: Paths = {
  '/api/auth/login': {
    post: endpoint({
      tag: 'Sign-in',
      id: 'login',
      summary: 'Sign in',
      about: `
Checks the username and password, sets the \`ebr_token\` cookie and returns the user. The token is only in the cookie, never in the JSON.

**Wrong passwords:** after 3 for one username, or 10 from one computer, signing in is blocked for 1 minute. Each further block doubles the wait, up to 15 minutes. While blocked, even the right password is refused. A successful sign-in resets the count, and an admin can unlock a username with \`POST /api/users/{id}/unlock\`.

Wrong usernames and wrong passwords get the same answer, so it can't be used to find out which usernames exist. Every attempt goes in the Activity log.`,
      body: jsonBody(
        input({ userId: str('The username. Capital letters don\'t matter.'), password: str('Capital letters matter.') }, ['userId', 'password']),
        { 'Sign in': { userId: 'sample.clerk', password: 'your-password' } },
      ),
      responses: {
        200: {
          ...json('Signed in.', obj({ user: ref('User') }), { user }),
          headers: { 'Set-Cookie': { description: 'The session.', schema: { type: 'string' }, example: 'ebr_token=<token>; Path=/; HttpOnly; SameSite=Lax' } },
        },
        401: jsonExamples(
          'Wrong username or password.',
          obj({ message: str(), attemptsLeft: int('Tries left before having to wait.') }),
          {
            'Wrong password': { message: 'Incorrect username or password.', attemptsLeft: 2 },
            'Last try before waiting': { message: 'Incorrect username or password. 1 attempt left before you have to wait.', attemptsLeft: 1 },
          },
        ),
        429: {
          ...json('Blocked after too many wrong passwords.', obj({ message: str(), retryAfter: int('Seconds to wait.') }), {
            message: 'Too many failed login attempts. Please wait 1 minute before trying again.',
            retryAfter: 60,
          }),
          headers: { 'Retry-After': { description: 'Seconds to wait.', schema: { type: 'integer' }, example: 60 } },
        },
      },
      errors: {
        400: { 'Something left blank': 'Enter your username and password' },
        403: { 'Account disabled (only after the right password)': 'This account is disabled. Contact your administrator.' },
      },
    }),
  },
  '/api/auth/logout': {
    post: endpoint({
      tag: 'Sign-in',
      id: 'logout',
      summary: 'Sign out everywhere',
      about: `
Clears the cookie and ends the user's sessions on **every** computer, not only this one. Their live updates stop too.

It always succeeds, even with no session. An expired or already ended cookie is only cleared, so it can't end newer sessions.`,
      responses: { 204: { description: 'Signed out. There is no body.' } },
    }),
  },
  '/api/auth/me': {
    get: endpoint({
      tag: 'Sign-in',
      id: 'me',
      summary: 'Get the signed-in user',
      who: 'Anyone signed in.',
      about: 'The app calls this when it opens, to learn who is signed in, what they may do and which cost centers they have. A 401 means: show the sign-in page.',
      responses: { 200: json('The signed-in user.', obj({ user: ref('User') }), { user }) },
    }),
  },
};
