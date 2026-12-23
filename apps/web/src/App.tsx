import { useEffect } from 'react';
import { AddressForm } from './AddressForm';
import { HomePage } from './HomePage';
import { HowItWorksPage } from './HowItWorks';
import { InternalLink } from './InternalLink';
import { addressFromPath, HOW_IT_WORKS, usePath } from './navigation';
import { StatementPage } from './StatementPage';
import { shortAddress } from './format';

export function App() {
  const path = usePath();
  const address = addressFromPath(path);
  const isGuide = path === HOW_IT_WORKS;

  useEffect(() => {
    const title = address ? shortAddress(address) : isGuide ? 'How it works' : null;
    document.title = title ? `${title} · LumenTab` : 'LumenTab';
  }, [address, isGuide]);

  return (
    <>
      <header className="site-header">
        <InternalLink href="/" className="wordmark">
          <TallyMark />
          LumenTab
        </InternalLink>
        {address && <AddressForm address={address} />}
        <nav>
          <InternalLink href={HOW_IT_WORKS} isCurrent={isGuide}>
            How it works
          </InternalLink>
        </nav>
        <span className="network">
          <span className="wide-only">Stellar </span>testnet
        </span>
      </header>
      <main>
        {address ? (
          <StatementPage key={address} address={address} />
        ) : isGuide ? (
          <HowItWorksPage />
        ) : (
          <HomePage />
        )}
      </main>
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
