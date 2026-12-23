import { useEffect } from 'react';
import { AddressForm } from './AddressForm';
import { HomePage } from './HomePage';
import { InternalLink } from './InternalLink';
import { addressFromPath, usePath } from './navigation';
import { StatementPage } from './StatementPage';
import { shortAddress } from './format';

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

/** Five tally strokes: how you keep a tab by hand. */
function TallyMark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M5 4v16M9.7 4v16M14.3 4v16M19 4v16M2 17 22 7" />
    </svg>
  );
}
