import { expect, test } from 'vitest';
import { buildApp } from './app.js';

test('GET /health reports ok', async () => {
  const app = buildApp();
  const response = await app.inject('/health');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
  await app.close();
});
