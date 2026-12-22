const UNITS_PER_USDC = 10_000_000n;

/** Formats base units as USDC without rounding or trailing zeros: 5800000n becomes "0.58". */
export function toUsdc(units: bigint): string {
  const fraction = String(units % UNITS_PER_USDC)
    .padStart(7, '0')
    .replace(/0+$/, '');
  const whole = String(units / UNITS_PER_USDC);
  return fraction ? `${whole}.${fraction}` : whole;
}
