require('dotenv').config({ quiet: true });

const required = ['MONGO_URI', 'JWT_SECRET'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing required env vars: ${missing.join(', ')}. Copy .env.example to .env.`);
  process.exit(1);
}

export const nodeEnv = process.env.NODE_ENV || 'development';

export const port = Number(process.env.PORT) || 5000;
// trace, debug, info, warn, error, fatal or silent.
export const logLevel = process.env.LOG_LEVEL || (nodeEnv === 'production' ? 'info' : 'debug');
// Both required: checked above, so they're set.
export const mongoUri = process.env.MONGO_URI as string;
export const mongoDbName = process.env.MONGO_DB_NAME || 'ebr_inventory';
export const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
export const jwtSecret = process.env.JWT_SECRET as string;
export const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '8h';

// How many proxies sit in front of the app, so req.ip is the user's computer and not the proxy.
// It decides the per-computer login lockout (services/loginThrottle.service.ts) and the address in
// the Activity log. Render puts one proxy in front, so production trusts 1 unless TRUST_PROXY says
// otherwise: a number of proxies, 0 or false for none, or addresses Express accepts ("loopback, 10.0.0.0/8").
// "true" is refused: it would trust every X-Forwarded-For entry, so anyone could pick their own address.
export function parseTrustProxy(value: string | undefined, env: string): number | string | false {
  const text = String(value ?? '').trim();
  if (!text) return env === 'production' ? 1 : false;
  if (text === 'false') return false;
  if (text === 'true') throw new Error('TRUST_PROXY=true would let anyone choose their own IP address. Set the number of proxies instead (Render: 1).');
  if (/^\d+$/.test(text)) return Number(text) || false;
  return text;
}

export const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, nodeEnv);
