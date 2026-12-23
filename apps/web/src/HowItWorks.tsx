import { InternalLink } from './InternalLink';
import { TagLabel, TAGS } from './tags';

export function HowItWorksPage() {
  return (
    <article className="sheet guide">
      <header>
        <h1>How LumenTab works</h1>
        <p>
          AI agents now hold wallets and pay for things themselves. When one gets stuck, it can pay
          for the same thing all night before anyone notices. Payments on Stellar are public, so
          LumenTab can notice first, without any help from the agent.
        </p>
      </header>

      <ol>
        <li>
          <h2>It reads every USDC payment</h2>
          <p>
            Stellar records a new batch of payments about every 5 seconds. LumenTab reads each one
            on testnet as it appears, so there’s nothing to install and any address works.
          </p>
        </li>
        <li>
          <h2>It works out which ones agents made</h2>
          <p>
            Agents mostly pay over two protocols, x402 and MPP, and each leaves a different trace.
            Solid colours are confirmed. Stripes mean the payment fits, but something else could
            look the same.
          </p>
          <ul className="protocols">
            {TAGS.map((tag) => (
              <li key={`${tag.certainty} ${tag.protocol}`}>
                <TagLabel tag={tag} />
                <p>{tag.reason}</p>
              </li>
            ))}
          </ul>
        </li>
        <li>
          <h2>It looks for loops</h2>
          <p>
            An agent looks stuck when it pays{' '}
            <strong>the same amount to the same service 10 times within 10 minutes</strong>.
            LumenTab then works out what 24 hours would cost at the speed of its last 10 payments.
          </p>
        </li>
        <li>
          <h2>It tells you, or the agent</h2>
          <p>
            The warning goes at the top of the agent’s statement. From there you can also send it to
            Discord, Slack or any webhook: one message when a loop starts and one when it stops.
          </p>
          <p>An agent can check itself too, and stop on its own, by connecting over MCP:</p>
          <pre tabIndex={0}>
            <code>claude mcp add --transport http lumentab {window.location.origin}/mcp</code>
          </pre>
        </li>
      </ol>

      <section aria-labelledby="limits">
        <h2 id="limits">What it can’t tell</h2>
        <ul className="limits">
          <li>
            Whether a loop is a mistake. An agent that checks something often on purpose looks the
            same.
          </li>
          <li>
            Loops slower than about one payment a minute, or where the price changes every time.
          </li>
          <li>
            Each payment inside an MPP session. Those happen off the network, so only the total
            shows when the service withdraws it.
          </li>
        </ul>
      </section>

      <footer>
        <InternalLink href="/">Release a runaway agent</InternalLink> to see it work, or read{' '}
        <a href="https://github.com/collex89/lumentab">the code and the exact rules</a>.
      </footer>
    </article>
  );
}
