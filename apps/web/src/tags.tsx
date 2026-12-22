import type { Tag } from '@lumentab/api/types';

/**
 * How each tag looks and reads. Colour shows the protocol; stripes show that we inferred it.
 * Listed in the order the chart stacks them.
 */
export const TAGS = [
  {
    protocol: 'x402',
    certainty: 'confirmed',
    name: 'x402',
    reason: 'Sent through a known x402 facilitator.',
  },
  {
    protocol: 'x402',
    certainty: 'likely',
    name: 'Likely x402',
    reason: 'Built like an x402 payment, but we don’t recognise who paid the network fee.',
  },
  {
    protocol: 'mpp_session',
    certainty: 'confirmed',
    name: 'MPP session',
    reason: 'Withdrawn by the service from a payment channel. One can cover many small payments.',
  },
  {
    protocol: 'mpp_charge',
    certainty: 'likely',
    name: 'Likely MPP charge',
    reason: 'A direct payment of 1 USDC or less. A person’s wallet can look the same.',
  },
] as const satisfies (Tag & { name: string; reason: string })[];

export const isTag = (a: Tag) => (b: Tag) =>
  a.protocol === b.protocol && a.certainty === b.certainty;

export const describeTag = (tag: Tag) => TAGS.find(isTag(tag));

export function TagLabel({ tag }: { tag: Tag }) {
  return (
    <span className="tag">
      <span className={`swatch ${tag.protocol} ${tag.certainty}`} aria-hidden="true" />
      {describeTag(tag)?.name ?? tag.protocol}
    </span>
  );
}
