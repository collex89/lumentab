import type { AgentLoop } from '@lumentab/api/types';
import { formatMinute, roughUsdc, shortAddress, usdc } from './format';
import { InternalLink } from './InternalLink';
import { agentPath } from './navigation';

/** Loops across every agent, each linking to that agent's statement. */
export function LoopTable({ loops }: { loops: AgentLoop[] }) {
  return (
    <table role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">Agent</th>
          <th role="columnheader">Payments</th>
          <th role="columnheader">Started (UTC)</th>
          <th role="columnheader" className="number">
            Spent, USDC
          </th>
          <th role="columnheader" className="number">
            24 hours at that speed
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {loops.map((loop) => (
          <tr key={`${loop.agent} ${loop.service} ${loop.amount} ${loop.startedAt}`} role="row">
            <td role="cell" className="cell-service">
              <InternalLink href={agentPath(loop.agent)} className="address">
                {shortAddress(loop.agent)}
              </InternalLink>
              {loop.isDemo && <span className="demo-mark">Our demo</span>}
            </td>
            <td role="cell" className="cell-tag">
              {loop.payments} × {usdc(loop.amount)}
            </td>
            <td role="cell" className="cell-time">
              {formatMinute(loop.startedAt)}
            </td>
            <td role="cell" className="cell-count number">
              {usdc(loop.spent)}
              <span className="narrow-only"> USDC spent</span>
            </td>
            <td role="cell" className="cell-amount number">
              {roughUsdc(loop.dailyCost)}
              <span className="narrow-only"> USDC a day</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
