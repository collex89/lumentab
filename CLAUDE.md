# LumenTab

A public tracker of what AI agents pay for on Stellar testnet, over x402 and MPP.
Paste an agent's address and get a statement of what it paid, to which service,
over which protocol, day by day, with a flag when its spending jumps.

Hackathon: Stellar Hacks: Full Orbit on DoraHacks. Deadline Tue Dec 29, 20:00 UTC.
Judging: working product 30, innovation 25, market fit 25, code quality 20.
Only work from Dec 14 counts.

## Stack
- Node 22.12+, TypeScript, pnpm workspaces
- apps/web: React + Vite
- apps/api: Fastify, reads Postgres
- apps/indexer: worker that reads Stellar RPC getEvents and writes to Postgres
- demo/: x402 paid API, agent payer script, MPP charge and session scripts
- @stellar/stellar-sdk 17.4.0, Stellar CLI 30.0.1, testnet only
- demo/ pins @stellar/stellar-sdk 16.4.1: @stellar/mpp 0.7.1 breaks on 17, and 15 (its stated
  version) can't read current testnet ledgers. Try 17 when a newer @stellar/mpp is published.

## Facts
- Testnet USDC issuer: GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
- Testnet USDC contract: CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
- x402 facilitator: OpenZeppelin Channels, https://channels.openzeppelin.com/x402/testnet
- MPP sessions use the one-way-channel contract from stellar-experimental
- Stellar RPC keeps only about a week of events

## Rules
- Never commit secret keys, seed phrases or API keys. Keep them in .env,
  list .env in .gitignore, and keep a .env.example with blank values.
- Every payment type we tag has a test against a real testnet hash in demo/hashes.json.
- One feature at a time, small commits with clear messages.
- Run a step and show me the output before saying it works.
