import { StrKey } from '@stellar/stellar-sdk';
import Fastify from 'fastify';
import { toCsv } from './csv.js';
import type { Database } from './database.js';

const PAGE_SIZE = 50;

interface AgentRoute {
  Params: { address: string };
}

export function buildApp({ database, logger = false }: { database: Database; logger?: boolean }) {
  const app = Fastify({ logger });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: error.message });
    request.log.error(error);
    return reply.code(500).send({ error: 'The statement could not be loaded. Try again shortly.' });
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.register(async (agents) => {
    agents.addHook<AgentRoute>('preHandler', async (request, reply) => {
      const { address } = request.params;
      if (StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address)) return;
      return reply.code(400).send({
        error: 'That is not a valid Stellar address. Addresses start with G or C and are 56 long.',
      });
    });

    agents.get<AgentRoute>('/agents/:address/statement', ({ params }) =>
      database.readStatement(params.address, PAGE_SIZE),
    );

    agents.get<AgentRoute & { Querystring: { before?: string } }>(
      '/agents/:address/payments',
      {
        schema: {
          querystring: {
            type: 'object',
            properties: { before: { type: 'string', maxLength: 64 } },
          },
        },
      },
      ({ params, query }) => database.readPayments(params.address, PAGE_SIZE, query.before),
    );

    agents.get<AgentRoute>('/agents/:address/statement.csv', async ({ params }, reply) => {
      const payments = await database.readAllPayments(params.address);
      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="lumentab-${params.address}.csv"`)
        .send(toCsv(payments));
    });
  });

  return app;
}
