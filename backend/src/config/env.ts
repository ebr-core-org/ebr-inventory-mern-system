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
