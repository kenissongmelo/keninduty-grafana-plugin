import React, { useCallback, useState } from 'react';
import { Badge, Button, Input, Stack } from '@grafana/ui';
import { api } from '../../api';
import { Panel } from '../../components/ui';
import { ScheduleDay } from '../../types';
import { LoadError, useLoad } from '../shared';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Every team side by side for seven days, each with its own escalation order. */
export default function Week({ teams }: { teams: string[] }) {
  const [first, setFirst] = useState(() => addDays(new Date(), 0));
  const [search, setSearch] = useState('');
  // teams is rebuilt on every render; only its names matter
  const names = teams.join('\n');
  const load = useCallback(
    () =>
      Promise.all(
        names.split('\n').map(async (team) => ({
          team,
          days: await api.get<ScheduleDay[]>(
            `/schedule?${new URLSearchParams({ team, tz: TZ, from: isoDay(first), days: '7' })}`
          ),
        }))
      ),
    [names, first]
  );
  const { data, error } = useLoad(load);
  const shown = (data ?? []).filter((t) =>
    `${t.team} ${t.days.flatMap((d) => d.segments.flatMap((x) => x.chain)).join(' ')}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return (
    <Panel
      title={`Next 7 days, ${shown.length} of ${teams.length} teams`}
      extra={
        <Stack direction="row" alignItems="center">
          <Input
            width={28}
            placeholder="Find team or person"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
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
                      <div key={x.from} title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody'}`}>
                        {d.segments.length > 1 && <small>{x.from} </small>}
                        {x.chain.length ? (
                          <Badge color={x.source === 'schedule' ? 'blue' : 'green'} text={x.chain[0]} />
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
      <p>Hover a name to see the full escalation order. Blue is a stand-by period, green is the team rotation.</p>
    </Panel>
  );
}
