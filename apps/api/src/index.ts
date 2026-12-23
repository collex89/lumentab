import { buildApp } from './app.js';
import { Database } from './database.js';

const { DATABASE_URL, PORT = '3001' } = process.env;
if (!DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

const app = buildApp({
  database: new Database(DATABASE_URL),
  logger: true,
  allowLocalWebhooks: process.env.ALLOW_LOCAL_WEBHOOKS === 'true',
});
await app.listen({ port: Number(PORT), host: '0.0.0.0' });
