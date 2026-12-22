import { usdc } from './format';

export const decimalsIn = (amounts: string[]) =>
  Math.max(2, ...amounts.map((amount) => amount.split('.')[1]?.length ?? 0));

/** An amount padded with faint zeros, so the decimal points in a column line up. */
export function Amount({ value, decimals }: { value: string; decimals: number }) {
  const text = usdc(value);
  const padding = decimals - (text.split('.')[1]?.length ?? 0);
  return (
    <span className="amount">
      {text}
      {padding > 0 && <span aria-hidden="true">{'0'.repeat(padding)}</span>}
    </span>
  );
}
