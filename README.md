# LumenTab

**Catch AI agents stuck paying in a loop.** LumenTab reads every USDC payment on Stellar testnet,
works out which ones AI agents made over [x402](https://www.x402.org) and [MPP](https://mpp.dev), and
warns when one keeps paying for the same thing. It works on any address, with nothing to install.

Stellar's public trackers don't cover x402 and MPP payments yet. LumenTab does, and goes one step
further: it tells you when an agent is stuck.

**Live: [lumentab.vercel.app](https://lumentab.vercel.app)**

![A LumenTab statement warning that an agent looks stuck in a loop and that 24 hours at this speed will cost 259.20 USDC](apps/web/public/caught.png)

## See it catch one

[Watch the 79-second demo](https://lumentab.vercel.app/demo.mp4), or
[the plain screen recording](https://lumentab.vercel.app/live-catch.mp4) of the catch in it, with the wait
sped up. Or try it yourself.

Press **Release a runaway agent** on the [home page](https://lumentab.vercel.app), or run this:

```sh
curl -X POST https://lumentab.vercel.app/api/demo/agents
```

It returns the `address` of a new testnet wallet. Open
`https://lumentab.vercel.app/agents/ADDRESS` and watch.

The agent behind it is really broken. It needs a price from a paid API that never sends one, so it
pays 0.01 USDC and asks again. LumenTab isn't told any of that. It only sees the payments, and the
warning appears about 50 seconds after you start. The agent holds 0.15 test USDC and stops when
that's gone.

The free server sleeps when nobody is using it, so the first visit can take a minute, and a little
longer for it to read the payments it missed. The page tells you when that's happening.

## Why it matters

Agents now hold wallets and pay for APIs themselves, a fraction of a cent at a time. Each payment
looks fine. An agent that misreads an answer and asks again can make hundreds of them,
and nobody is watching.

It already happens on testnet. In the week to 22 December 2026, LumenTab flagged 17 of the 1,712
agents that paid. [One](https://lumentab.vercel.app/agents/GBLEQYDUZMD7L3X5LKXRIBXBMXWTUYZD7OT5BCU2QYPZR6UKGSEMAEXY)
paid the same service 129 times in 72 minutes. [Another](https://lumentab.vercel.app/agents/GB5GLEJT7M7IQLETJ2AEELC734F2FELI2D6DKSNU37TOQGC7Q44UBAUY)
paid one 76 times in 27 minutes, a speed that costs 70 USDC a day. We can't know whether their owners
meant it. That's why they need to hear about it.

**Who it's for**

- **People running agents** find out while it's happening, not from an empty wallet.
- **People selling to agents** can see when a customer is stuck before the complaint arrives.
- **Agents** can check themselves and stop.

**How it differs from a spending limit.** A limit has to be set up in advance, inside the wallet, by
its owner, and it only stops the agent once the limit is spent. LumenTab needs no access to the wallet
and recognises the pattern after ten payments. Use both.

## How a loop is found

LumenTab flags an agent that pays **the same amount to the same service 10 times within 10 minutes**.
Its statement shows when that started, what it has spent, and what 24 hours would cost at the speed of
its last 10 payments. After 2 minutes without a payment the warning becomes a record of the loop. If
the agent starts again within 10 minutes, it counts as the same loop. The rule is in
[`apps/indexer/src/rules.ts`](apps/indexer/src/rules.ts).

**It can be wrong.** An agent that polls a paid API on purpose looks the same as a stuck one. A loop
slower than about one payment a minute isn't flagged, and neither is one whose price changes each
time.

## Get told about it

Turn on **Loop alerts** on an agent's statement with a Discord, Slack or any other webhook URL. You
get one message when a loop starts and one when it stops, never one per payment. A loop counts as
stopped after 10 minutes without a payment. Failed messages are tried again for about 15 minutes.

Webhooks must use HTTPS, and LumenTab won't call private addresses or follow redirects.

## Let an agent check itself

LumenTab is also an MCP server, with no key or setup:

```sh
claude mcp add --transport http lumentab https://lumentab.vercel.app/mcp
```

| Tool             | Tells the agent                                                                    |
| ---------------- | ---------------------------------------------------------------------------------- |
| `check_spending` | Whether it is looping now, what that has cost, and what 24 hours would cost        |
| `get_statement`  | Its totals by day, service and protocol, its past loops and its 10 newest payments |

In our test on 22 December 2026, the same broken agent made 20 payments when left alone, and stopped
itself after 11 when it checked after each one. The script is
[`demo/agent-runaway.ts`](demo/agent-runaway.ts).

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

## How to run

You need Node 22.12 or newer, [pnpm](https://pnpm.io) and a Postgres database. A free
[Neon](https://neon.com) one works, or with Docker:

```sh
docker run --name lumentab-db -e POSTGRES_PASSWORD=lumentab -p 5432:5432 -d postgres:17
```

Then:

```sh
git clone https://github.com/collex89/lumentab.git
cd lumentab
pnpm install
cp .env.example .env   # then set DATABASE_URL
pnpm dev
```

For the Docker database, `DATABASE_URL` is `postgres://postgres:lumentab@localhost:5432/postgres`.

That starts the indexer, the API on port 3001 and the web app at <http://localhost:5173>. The first
run reads about the last day of payments, which takes 5 to 10 minutes, and the home page fills up as it
goes. New loops show once it has caught up. After that it resumes where it stopped. No keys are needed for any of this.

Your copy reads the same public network as the live site. Once it has caught up, release an agent with
the `curl` command above and open its address on your own copy, and it will catch the agent too.

```sh
pnpm --filter @lumentab/indexer backfill   # load the last 7 days, all that RPC keeps
pnpm test                                  # needs no database, network or keys
```

The backfill can run beside the live indexer, and running it twice doesn't duplicate anything. The
tests check the tags against the real transactions below, using saved copies because RPC only keeps
about a week. `plain` transfers are over 90% of the traffic, so they are deleted after a day.

### Run the demo agents

The release button and the scripts below make real testnet payments, so they need a funded
`SELLER_SECRET_KEY`, a free
[OpenZeppelin Channels](https://channels.openzeppelin.com/testnet/gen) key in
`X402_FACILITATOR_API_KEY` and, for the scripts, a funded `AGENT_SECRET_KEY`. Without them, the
button is hidden and everything else works.

```sh
pnpm --filter @lumentab/demo runaway           # a broken agent, capped at 20 payments
pnpm --filter @lumentab/demo runaway:checked   # the same agent, checking itself over MCP
pnpm --filter @lumentab/demo x402              # one x402 payment
pnpm --filter @lumentab/demo mpp-charge        # one MPP charge
pnpm --filter @lumentab/demo mpp-session       # an MPP session: open, pay off-chain, close
```

To send alerts to a webhook on your own computer, set `ALLOW_LOCAL_WEBHOOKS=true` in `.env`.

### Host it

[`render.yaml`](render.yaml) runs the API and the indexer as one service on Render, and
[`apps/web/vercel.json`](apps/web/vercel.json) serves the web app from Vercel, with `apps/web` as the
root directory. On Render's free plan the service sleeps after 15 quiet minutes. It catches up when it
wakes, but it can't warn anyone while it's asleep, so use a paid plan if you depend on the alerts.

## API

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

## What's unfinished

Nothing is mocked: every payment on the site is a real testnet transaction, including the demo agents',
which are labelled as ours. These are the gaps:

- It covers testnet only.
- The live site is on free hosting, so while it sleeps it sends no alerts.
- Discord and Slack messages are covered by tests but haven't been tried in a real channel yet. Plain
  webhooks have been tried from start to finish.
- Alerts have no accounts. Anyone can set one on any address, and it can only be turned off from the
  browser that set it.
- Tags marked `likely` are inferred. [What the tags can't tell you](#what-the-tags-cant-tell-you) says how.

## On testnet

Every payment type LumenTab tags has a test against one of these real transactions, listed in full in
[`demo/hashes.json`](demo/hashes.json).

| Payment            | Amount    | Transaction                                                                                                                |
| ------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| x402               | 0.01 USDC | [`32a1fc61…`](https://stellar.expert/explorer/testnet/tx/32a1fc61b899ab1c6fe328f3481deb66503250f2f293e3dca0299530fa25b251) |
| x402               | 0.50 USDC | [`1cf4ce26…`](https://stellar.expert/explorer/testnet/tx/1cf4ce26e2008077911745d0fdea8ad56b3332fd7c4483c373521b2ecf30654b) |
| MPP charge         | 0.01 USDC | [`e86636e9…`](https://stellar.expert/explorer/testnet/tx/e86636e9d1d638b6359a3a146365d398ac340501788a5b92fc67fc55c98c1d96) |
| MPP session, open  | 0.10 USDC | [`8fee7ba6…`](https://stellar.expert/explorer/testnet/tx/8fee7ba66306f0ab3d183aed0bcd765b66a0e473d7733f638558c820bdd65700) |
| MPP session, close | 0.05 USDC | [`963b3689…`](https://stellar.expert/explorer/testnet/tx/963b3689e37d5a4422630a1feff1652afe9cfea0262ad89a17aee27bdc29664d) |
| MPP charge         | 0.01 USDC | [`6c3fa1d8…`](https://stellar.expert/explorer/testnet/tx/6c3fa1d8b69a80dbc6e5e3831a30bab850c10c27a7988fd2fc3e569bb60f3254) |

| What                            | Address                                                                                                                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| USDC contract                   | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Channel used by the MPP session | [`CB25XD6V7DWMLKR7TR7NWNBAKXPY64KMMNQQ55UJO5TLXYAFPVFMY2GL`](https://stellar.expert/explorer/testnet/contract/CB25XD6V7DWMLKR7TR7NWNBAKXPY64KMMNQQ55UJO5TLXYAFPVFMY2GL) |
| Demo agent                      | [`GC4MNLRDZ4NIA4JOCA3FRDH6NYOUVREUS54JUCMJH4TI73BR7ALS5CMQ`](https://stellar.expert/explorer/testnet/account/GC4MNLRDZ4NIA4JOCA3FRDH6NYOUVREUS54JUCMJH4TI73BR7ALS5CMQ)  |
| Demo seller                     | [`GD4FCMFRRRMZTJHVQUPNBW3PHAZ3QBWOK4S5VM6HXT5UNSVUH47O4BQI`](https://stellar.expert/explorer/testnet/account/GD4FCMFRRRMZTJHVQUPNBW3PHAZ3QBWOK4S5VM6HXT5UNSVUH47O4BQI)  |

## How it's built

```mermaid
flowchart LR
  RPC[Stellar RPC] -->|USDC transfers, channel events| Indexer
  Indexer -->|payments, loops| DB[(Postgres)]
  Indexer -->|loop started, stopped| Webhooks[Discord, Slack, webhooks]
  DB --> API
  API --> Web[Web app]
  API -->|MCP| Agents[AI agents]
```

- [`apps/indexer`](apps/indexer) reads the network, tags payments, finds loops and sends alerts.
- [`apps/api`](apps/api) serves statements, the MCP server and the demo agents.
- [`apps/web`](apps/web) is the site, in React.
- [`demo`](demo) holds the scripts that make real payments.

Payments are saved together with the indexer's place, so a crash can't skip or repeat one. If the
network or database fails, it tries again from the same ledger.

Built for Stellar Hacks: Full Orbit, December 2026. [MIT license](LICENSE).
