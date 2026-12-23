import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { INVALID_ADDRESS, isAddress } from './address.js';
import { toCsv } from './csv.js';
import type { Database } from './database.js';
import { TooManyAgentsError, type RunawayAgents } from './demo/runaway.js';
import { buildMcpHandler } from './mcp.js';
import type { Overview, ReleasedAgent, Watch } from './types.js';

const PAGE_SIZE = 50;

interface AgentRoute {
  Params: { address: string };
}

export interface AppOptions {
  database: Database;
  logger?: boolean;
  /** Allows webhooks on this computer. */
  allowLocalWebhooks?: boolean;
  /** Set when running behind a proxy, so limits apply to each visitor and not to the proxy. */
  trustProxy?: boolean;
  /** The demo behind the home page's button, and the address its agents pay. */
  demo?: { agents: Pick<RunawayAgents, 'release'>; service: string };
}

const perMinute = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

export function buildApp({
  database,
  logger = false,
  allowLocalWebhooks = false,
  trustProxy = false,
  demo,
}: AppOptions) {
  const app = Fastify({ logger, trustProxy });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: error.message });
    request.log.error(error);
    return reply
      .code(500)
      .send({ error: 'LumenTab could not do that right now. Try again shortly.' });
  });

  // An open statement asks 12 times a minute, so this leaves room for a shared connection.
  app.register(rateLimit, perMinute(300).rateLimit);

  app.register(async (routes) => {
    routes.get('/health', async () => ({ status: 'ok' }));

    routes.get('/overview', async (): Promise<Overview> => {
      const overview = await database.readOverview(demo?.service);
      return { ...overview, canRelease: demo !== undefined };
    });

    const handleMcp = buildMcpHandler(database);
    routes.all('/mcp', async (request, reply) => {
      reply.hijack();
      await handleMcp(request.raw, reply.raw, request.body);
    });

    if (demo) {
      routes.post('/demo/agents', { config: perMinute(2) }, async (_request, reply) => {
        try {
          const address = await demo.agents.release();
          return await reply.code(201).send({ address } satisfies ReleasedAgent);
        } catch (error) {
          if (!(error instanceof TooManyAgentsError)) throw error;
          return reply.code(429).send({ error: error.message });
        }
      });
    }

    routes.delete<{ Params: { id: string } }>(
      '/watches/:id',
      {
        schema: {
          params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
        },
      },
      async ({ params }, reply) =>
        (await database.removeWatch(params.id))
          ? reply.code(204).send()
          : reply.code(404).send({ error: 'That alert is already off.' }),
    );
  });

  app.register(async (agents) => {
    agents.addHook<AgentRoute>('preHandler', async (request, reply) => {
      if (isAddress(request.params.address)) return;
      return reply.code(400).send({ error: INVALID_ADDRESS });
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

    agents.post<AgentRoute & { Body: { webhookUrl: string } }>(
      '/agents/:address/watches',
      {
        config: perMinute(30),
        schema: {
          body: {
            type: 'object',
            required: ['webhookUrl'],
            properties: { webhookUrl: { type: 'string', maxLength: 500 } },
          },
        },
      },
      async ({ params, body }, reply) => {
        const url = URL.parse(body.webhookUrl);
        const isAllowed =
          url?.protocol === 'https:' || (allowLocalWebhooks && url?.protocol === 'http:');
        if (!url || !isAllowed) {
          return reply
            .code(400)
            .send({ error: 'The webhook must be a URL starting with https://.' });
        }
        const id = await database.addWatch(params.address, url.href);
        if (!id) return reply.code(409).send({ error: 'This agent has too many alerts already.' });
        return reply.code(201).send({ id } satisfies Watch);
      },
    );
  });

  return app;
}
