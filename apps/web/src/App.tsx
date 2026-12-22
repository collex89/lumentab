import { useEffect, type MouseEvent } from 'react';
import { AddressForm } from './AddressForm';
import { addressFromPath, agentPath, navigate, usePath } from './navigation';
import { StatementPage } from './StatementPage';
import { shortAddress } from './format';

const DEMO_AGENT = 'GC4MNLRDZ4NIA4JOCA3FRDH6NYOUVREUS54JUCMJH4TI73BR7ALS5CMQ';

export function App() {
  const address = addressFromPath(usePath());

  useEffect(() => {
    document.title = address ? `${shortAddress(address)} · LumenTab` : 'LumenTab';
  }, [address]);

  return (
    <>
      <header className="site-header">
        <InternalLink href="/" className="wordmark">
          <TallyMark />
          LumenTab
        </InternalLink>
        {address && <AddressForm address={address} />}
        <span className="network">Stellar testnet</span>
      </header>
      <main>{address ? <StatementPage key={address} address={address} /> : <HomePage />}</main>
    </>
  );
}

function HomePage() {
  return (
    <section className="home">
      <h1>See what any AI agent has paid for</h1>
      <p>
        Paste the address an agent pays from. You’ll get every x402 and MPP payment it made, by day,
        by service and by protocol.
      </p>
      <AddressForm />
      <p>
        No address to hand?{' '}
        <InternalLink href={agentPath(DEMO_AGENT)}>Open our demo agent</InternalLink>
      </p>
    </section>
  );
}

function InternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  function follow(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }
  return (
    <a href={href} className={className} onClick={follow}>
      {children}
    </a>
  );
}

/** Five tally strokes: how you keep a tab by hand. */
function TallyMark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M5 4v16M9.7 4v16M14.3 4v16M19 4v16M2 17 22 7" />
    </svg>
  );
}
