import type { DayTotal, Statement } from '@lumentab/api/types';
import { axisTicks, daysBetween, formatDay, plural, usdc } from './format';
import { isTag, TagLabel, TAGS } from './tags';

const MAX_DAY_LABELS = 8;

/** What the agent paid each day the indexer covers, stacked by tag. The totals beside it name the colours. */
export function DayChart({
  byDay,
  coverage,
}: {
  byDay: DayTotal[];
  coverage: NonNullable<Statement['coverage']>;
}) {
  const totals = new Map(byDay.map((total) => [total.day, total]));
  const days = daysBetween(coverage.from, coverage.to);
  const ticks = axisTicks(Math.max(...byDay.map(({ amount }) => Number(amount))));
  const top = ticks.at(-1)!;
  const labelEvery = Math.ceil(days.length / MAX_DAY_LABELS);

  return (
    <div className="chart">
      <div className="chart-grid" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
            {tick.toLocaleString('en', { maximumFractionDigits: 7 })}
          </span>
        ))}
      </div>
      <ul className="chart-days">
        {days.map((day, index) => {
          const total = totals.get(day);
          const side = index < days.length / 2 ? 'start' : 'end';
          return (
            <li key={day}>
              {total ? (
                <div
                  className="chart-day"
                  tabIndex={0}
                  role="img"
                  aria-label={`${formatDay(day)}: ${usdc(total.amount)} USDC in ${plural(total.payments, 'payment')}`}
                >
                  <div className="chart-bar">
                    {TAGS.map((tag) => {
                      const part = total.tags.find(isTag(tag));
                      return (
                        part && (
                          <div
                            key={tag.name}
                            className={`segment ${tag.protocol} ${tag.certainty}`}
                            style={{ height: `${(Number(part.amount) / top) * 100}%` }}
                          />
                        )
                      );
                    })}
                  </div>
                  <DayTooltip total={total} side={side} />
                </div>
              ) : (
                <span className="visually-hidden">{formatDay(day)}: nothing paid</span>
              )}
              {index % labelEvery === 0 && (
                <span
                  // Every other label gives way on a phone.
                  className={(index / labelEvery) % 2 ? 'chart-label minor' : 'chart-label'}
                  aria-hidden="true"
                >
                  {formatDay(day)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DayTooltip({ total, side }: { total: DayTotal; side: 'start' | 'end' }) {
  return (
    <div className={`tooltip ${side}`} aria-hidden="true">
      <strong>
        {formatDay(total.day)}: {usdc(total.amount)} USDC
      </strong>
      {TAGS.map((tag) => {
        const part = total.tags.find(isTag(tag));
        return (
          part && (
            <div key={tag.name}>
              <TagLabel tag={tag} />
              <span>{usdc(part.amount)}</span>
            </div>
          )
        );
      })}
    </div>
  );
}
