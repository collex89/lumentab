# Working on LumenTab

LumenTab reads USDC payments on Stellar testnet, works out which ones AI agents made, and warns when
an agent looks stuck paying in a loop. Read [`README.md`](README.md) first for what it does.

## Where things are

| Path           | What it does                                                                       |
| -------------- | ---------------------------------------------------------------------------------- |
| `apps/indexer` | Reads Stellar RPC, tags payments, finds loops, sends alerts, writes to Postgres    |
| `apps/api`     | Fastify API, MCP server, and the demo agents behind the home page's button         |
| `apps/web`     | React and Vite                                                                     |
| `demo`         | Scripts that make real testnet payments, and the hashes of those the tests rely on |

- Tagging rules: `apps/indexer/src/classify.ts`
- Loop rule: `apps/indexer/src/rules.ts`, applied in `loops.ts`
- Tables: `SCHEMA` in `store.ts`, `loops.ts` and `alerts.ts`, created when the indexer starts

## Before you finish

```sh
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @lumentab/api check-build   # the built server starts
```

The tests need no database, network or keys.

## Rules

- Testnet only.
- Never commit a secret key or API key. They go in `.env`; `.env.example` keeps their values blank.
- Every payment type we tag has a test against a real transaction in `demo/hashes.json`.
- Amounts are integers in USDC base units (10,000,000 to one USDC) until they are shown. Never use
  floating point for money.
- Say `likely` when a tag is inferred. Never present a guess as confirmed.
- `demo` stays on `@stellar/stellar-sdk` 16.4.1, because `@stellar/mpp` 0.7.1 breaks on 17.
