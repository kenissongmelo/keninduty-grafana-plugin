import React, { useState } from 'react';
import { Badge, Button, Pagination, Stack } from '@grafana/ui';
import { Panel, Who } from '../../components/ui';
import { pageOf } from '../../teams';
import { LoadError } from '../shared';
import { addDays, EditSlot, useSchedules } from './schedules';

/** Every team side by side for seven days, each with its own escalation order. */
export default function Week({ teams, version, onEdit }: { teams: string[]; version: number; onEdit?: EditSlot }) {
  const [first, setFirst] = useState(() => addDays(new Date(), 0));
  const [wanted, setPage] = useState(1);
  const { items, page, pages } = pageOf(teams, wanted, 15);
  const { data, error } = useSchedules(items, first, 7, version);
  const shown = data ?? [];

  return (
    <Panel
      title={`7 days, ${teams.length} teams`}
      extra={
        <Stack direction="row" alignItems="center">
          <Button
            variant="secondary"
            icon="angle-left"
            aria-label="Previous week"
            onClick={() => setFirst(addDays(first, -7))}
          />
          <Button
            variant="secondary"
            icon="angle-right"
            aria-label="Next week"
            onClick={() => setFirst(addDays(first, 7))}
          />
        </Stack>
      }
    >
      <LoadError error={error} />
      <div style={{ overflowX: 'auto' }}>
        <table className="filter-table">
          <thead>
            <tr>
              <th>Team</th>
              {shown[0]?.days.map((d) => (
                <th key={d.day}>
                  {new Date(`${d.day}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.team}>
                <td>
                  <strong>{t.team}</strong>
                </td>
                {t.days.map((d) => (
                  <td key={d.day}>
                    {d.segments.map((x) => (
                      <div
                        key={x.from}
                        style={{ cursor: onEdit && 'pointer' }}
                        onClick={() => onEdit?.(t.team, d.day, x)}
                        title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody'}`}
                      >
                        {d.segments.length > 1 && <small>{x.from} </small>}
                        {x.chain.length ? (
                          <Who name={x.chain[0]} size={24} note={x.source === 'schedule' ? 'stand-by' : undefined} />
                        ) : (
                          <Badge color="red" text="No coverage" />
                        )}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && <Pagination currentPage={page} numberOfPages={pages} onNavigate={setPage} />}
      <p>Hover a name to see the full escalation order. Blue is a stand-by period, green is the team rotation.</p>
    </Panel>
  );
}
