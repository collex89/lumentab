# LumenTab

A public tracker of what AI agents pay for on Stellar testnet, over [x402](https://www.x402.org) and
[MPP](https://mpp.dev). Paste an agent's address and get a statement of what it paid, to which
service, over which protocol, with a warning when it looks stuck paying in a loop.

**Status:** in progress for Stellar Hacks: Full Orbit. The indexer, the agent statement, loop detection,
alerts and the MCP server work. A hosted version comes next.

## Catching a runaway agent

LumenTab flags an agent that pays **the same amount to the same service 10 times within 10 minutes**.
Its statement then shows when the loop started, what it has spent, and what 24 hours would cost at
the speed of its last 10 payments. The warning turns into a record of
the loop after 2 minutes without a payment. If the agent starts again within 10 minutes, it counts as
the same loop. The rule is in
[`apps/indexer/src/loops.ts`](apps/indexer/src/loops.ts).

In the week to 22 December 2026 it flagged 17 of the 1,712 agents that paid on testnet.

To see it work, press **Release a runaway agent** on the home page. LumenTab creates a new testnet
wallet and lets loose an agent that needs a price from an API that never sends one, so it pays 0.01
USDC and asks again. The warning appears after about 50 seconds. The agent holds only 0.15 USDC and
stops when that's gone. The USDC goes to the account that funds the next agent.

The same thing from a terminal, with `pnpm dev` running:

```sh
pnpm --filter @lumentab/demo runaway
```

This one pays once at a time from the demo account and stops after 20 payments. On 22 December 2026
LumenTab caught it 2.7 seconds after the tenth payment. Both need the seller account and
facilitator key listed in `.env.example`.

**It can be wrong.** An agent that polls a paid API on purpose looks the same as a stuck one, and a
loop slower than one payment a minute isn't flagged. Neither is one whose price changes each time.

### Get told about it

Turn on **Loop alerts** on an agent's statement with a Discord, Slack or any other webhook URL. You
get one message when a loop starts and one when it stops, never one per payment. A loop counts as
stopped after 10 minutes without a payment. Failed messages are tried again for about 15 minutes.

Webhooks must use HTTPS, and LumenTab won't call private addresses or follow redirects. To try it
with a webhook on your own computer, set `ALLOW_LOCAL_WEBHOOKS=true` in `.env`.

### Let an agent check itself

LumenTab is also an MCP server, at `/mcp` on the API, with no key or setup:

```sh
claude mcp add --transport http lumentab http://localhost:3001/mcp
```

| Tool             | Tells the agent                                                                    |
| ---------------- | ---------------------------------------------------------------------------------- |
| `check_spending` | Whether it is looping now, what that has cost, and what 24 hours would cost        |
| `get_statement`  | Its totals by day, service and protocol, its past loops and its 10 newest payments |

The same broken agent, checking itself after each payment, stops on its own:

```sh
pnpm --filter @lumentab/demo runaway:checked
```

## How payments are tagged

The indexer reads every testnet USDC transfer from Stellar RPC, along with the events of
[one-way channel](https://github.com/stellar-experimental/one-way-channel) contracts. The rules are
in [`apps/indexer/src/classify.ts`](apps/indexer/src/classify.ts).

| Tag                 | Rule                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mpp_session`       | The transfer matches an `open`, `withdraw` or `refund` event from a contract whose storage shows it is a one-way channel.                                                |
| `x402`              | The transaction is a single `transfer` call. The sender signed an authorization for it, another account submitted it, and a known x402 facilitator paid the network fee. |
| `likely_x402`       | The same, but we don't recognise the account that paid the fee.                                                                                                          |
| `likely_mpp_charge` | The transaction is a single `transfer` call that the sender submitted and paid the fee for, with no memo, for 1 USDC or less, expiring within 5 minutes.                 |
| `plain`             | Any other USDC transfer.                                                                                                                                                 |

In a session, only `withdraw` counts as spending. `open` is a deposit, and `refund` returns what the
agent didn't use.

### What the tags can't tell you

- **An MPP charge leaves no mark on-chain.** A wallet that calls `transfer` directly looks the same,
  so `likely_mpp_charge` can include small wallet transfers. The 1 USDC limit removes most of them:
  in a 90-minute sample on 22 December 2026, 48 of 55 matches were bigger than that. It also means
  a real MPP charge over 1 USDC is tagged `plain`.
- **`likely_x402` can include sponsored MPP charges**, which have the same shape.
- **The facilitator list is short.** It holds the one account that pays fees for OpenZeppelin
  Channels on testnet. All of its last 800 transactions on 22 December 2026 had the x402 shape.
- **Payments inside a session are off-chain.** We see the total when the seller withdraws, not each
  payment.

## Run it

You need Node 22.12 or newer, pnpm and a Postgres database.

```sh
pnpm install
cp .env.example .env   # then set DATABASE_URL
pnpm dev
```

That starts the indexer, the API on port 3001 and the web app at <http://localhost:5173>. Open the
demo agent from the home page, or paste any testnet address.

The first run starts about a day back (`INDEXER_LOOKBACK_LEDGERS`). After that it resumes where it
stopped.

```sh
pnpm --filter @lumentab/indexer once       # catch up, then exit
pnpm --filter @lumentab/indexer backfill   # load the last 7 days, all that RPC keeps
```

The backfill can run beside the live indexer, and running it twice doesn't duplicate anything.
`plain` transfers are over 90% of the traffic, so they are deleted after a day. Everything else is
kept.

### API

| Endpoint                               | Returns                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `GET /agents/:address/statement`       | Totals by day, service and protocol, and the 50 newest payments            |
| `GET /agents/:address/payments?before` | Older payments. Pass the last page's `nextBefore` as `before`              |
| `GET /overview`                        | Loops running now, recent loops and totals by protocol, across every agent |
| `POST /demo/agents`                    | Releases a runaway demo agent and returns its `address`                    |
| `POST /agents/:address/watches`        | Turns on alerts for `{ "webhookUrl": "https://…" }` and returns an `id`    |
| `DELETE /watches/:id`                  | Turns them off                                                             |
| `GET /agents/:address/statement.csv`   | Every payment as a CSV file                                                |

Days are UTC. Amounts are USDC, sent as strings so no digits are lost. Each payment is `confirmed` or
`likely`, following the table above.

## Host it

[`render.yaml`](render.yaml) runs the API and the indexer as one service on Render. On the free
plan it sleeps after 15 quiet minutes. It catches up when it wakes, but it can't warn anyone while it's asleep,
so use a paid plan if you depend on the alerts. [`apps/web/vercel.json`](apps/web/vercel.json)
serves the web app from Vercel, with `apps/web` as the root directory, and passes `/api` and `/mcp` on
to Render.

## Tests

Run the tests with `pnpm test`. They need no database or network. They check the tags against the real transactions in
[`demo/hashes.json`](demo/hashes.json), using saved copies because RPC only keeps about a week.
