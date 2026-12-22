import type { FormEvent } from 'react';
import { agentPath, navigate } from './navigation';

export function AddressForm({ address = '' }: { address?: string }) {
  function openStatement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('address');
    if (typeof value === 'string' && value.trim()) navigate(agentPath(value.trim()));
  }

  return (
    <form className="address-form" role="search" onSubmit={openStatement}>
      <input
        // A new address in the URL replaces whatever was typed.
        key={address}
        name="address"
        defaultValue={address}
        aria-label="Agent address"
        placeholder="Agent address, G… or C…"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        required
      />
      <button type="submit">{address ? 'Open' : 'Open statement'}</button>
    </form>
  );
}
