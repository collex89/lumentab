import type { DayTotal, ServiceTotal, Statement, Tag, Total } from './types.js';
import { toUsdc } from './usdc.js';

/** The indexer's tags for agent payments. It also stores `plain` transfers, which we leave out. */
export type PaymentType = 'x402' | 'likely_x402' | 'likely_mpp_charge' | 'mpp_session';

const TAGS: Record<PaymentType, Tag> = {
  x402: { protocol: 'x402', certainty: 'confirmed' },
  likely_x402: { protocol: 'x402', certainty: 'likely' },
  likely_mpp_charge: { protocol: 'mpp_charge', certainty: 'likely' },
  mpp_session: { protocol: 'mpp_session', certainty: 'confirmed' },
};

export const toTag = (type: PaymentType): Tag => TAGS[type];

/** One agent's payments to one service on one day, all with the same tag. */
export interface SpendingGroup {
  day: string;
  type: PaymentType;
  service: string;
  payments: number;
  units: bigint;
  firstPaidAt: Date;
  lastPaidAt: Date;
}

/** Every total comes from the same groups, so they always add up to each other. */
export function summarize(
  groups: SpendingGroup[],
): Pick<Statement, 'total' | 'firstPaidAt' | 'lastPaidAt' | 'byDay' | 'byService' | 'byTag'> {
  const byDay = [...Map.groupBy(groups, ({ day }) => day)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, dayGroups]): DayTotal => ({ day, ...add(dayGroups), tags: totalByTag(dayGroups) }));

  const byService = largestFirst(Map.groupBy(groups, ({ service }) => service)).map(
    ([address, serviceGroups]): ServiceTotal => ({
      address,
      ...add(serviceGroups),
      tags: totalByTag(serviceGroups).map(({ protocol, certainty }) => ({ protocol, certainty })),
      lastPaidAt: latest(serviceGroups)!,
    }),
  );

  return {
    total: add(groups),
    firstPaidAt: earliest(groups),
    lastPaidAt: latest(groups),
    byDay,
    byService,
    byTag: totalByTag(groups),
  };
}

const sum = (groups: SpendingGroup[]) => groups.reduce((total, { units }) => total + units, 0n);

const add = (groups: SpendingGroup[]): Total => ({
  amount: toUsdc(sum(groups)),
  payments: groups.reduce((total, { payments }) => total + payments, 0),
});

const totalByTag = (groups: SpendingGroup[]) =>
  largestFirst(Map.groupBy(groups, ({ type }) => type)).map(([type, typeGroups]) => ({
    ...toTag(type),
    ...add(typeGroups),
  }));

const largestFirst = <Key>(grouped: Map<Key, SpendingGroup[]>) =>
  [...grouped].sort(([, a], [, b]) => {
    const difference = sum(b) - sum(a);
    return difference > 0n ? 1 : difference < 0n ? -1 : 0;
  });

const earliest = (groups: SpendingGroup[]) =>
  groups.length === 0
    ? null
    : new Date(Math.min(...groups.map((group) => group.firstPaidAt.getTime()))).toISOString();

const latest = (groups: SpendingGroup[]) =>
  groups.length === 0
    ? null
    : new Date(Math.max(...groups.map((group) => group.lastPaidAt.getTime()))).toISOString();
