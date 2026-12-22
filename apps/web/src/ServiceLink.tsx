import { shortAddress } from './format';

export function ServiceLink({ address }: { address: string }) {
  const kind = address.startsWith('C') ? 'contract' : 'account';
  return (
    <a
      className="address"
      href={`https://stellar.expert/explorer/testnet/${kind}/${address}`}
      title={address}
      target="_blank"
      rel="noreferrer"
    >
      {shortAddress(address)}
    </a>
  );
}
