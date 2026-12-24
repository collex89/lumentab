import type { TagTotal } from '@lumentab/api/types';
import type { ReactNode } from 'react';
import { plural } from './format';
import { describeTag, TagLabel } from './tags';

/** What was paid over each protocol, and how we can tell. */
export function ProtocolTotals({
  byTag,
  showAmount,
}: {
  byTag: TagTotal[];
  showAmount: (amount: string) => ReactNode;
}) {
  return (
    <ul className="protocols">
      {byTag.map((tag) => (
        <li key={`${tag.certainty} ${tag.protocol}`}>
          <TagLabel tag={tag} />
          {showAmount(tag.amount)}
          <p>
            {plural(tag.payments, 'payment')}. {describeTag(tag)?.reason}
          </p>
        </li>
      ))}
    </ul>
  );
}
