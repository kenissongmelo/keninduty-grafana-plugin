import React, { useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Button, Input, Stack, useStyles2 } from '@grafana/ui';
import { Panel, Who } from '../../components/ui';
import { hourly } from '../../hours';
import { LoadError } from '../shared';
import { addDays, isoDay, useSchedules } from './schedules';

/** One day hour by hour, a column for each team. */
export default function Day({ teams }: { teams: string[] }) {
  const s = useStyles2(styles);
  const [day, setDay] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const { data, error } = useSchedules(teams, day, 1);
  const shown = (data ?? [])
    .map((t) => ({ team: t.team, hours: hourly(t.days[0]?.segments ?? []), segments: t.days[0]?.segments ?? [] }))
    .filter((t) =>
      `${t.team} ${t.segments.flatMap((x) => x.chain).join(' ')}`.toLowerCase().includes(search.toLowerCase())
    );
  const currentHour = isoDay(day) === isoDay(new Date()) ? new Date().getHours() : -1;

  return (
    <Panel
      title={day.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      extra={
        <Stack direction="row" alignItems="center">
          <Input
            width={28}
            placeholder="Find team or person"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          <Input
            type="date"
            width={20}
            value={isoDay(day)}
            onChange={(e) => e.currentTarget.value && setDay(new Date(`${e.currentTarget.value}T00:00:00`))}
          />
          <Button
            variant="secondary"
            icon="angle-left"
            aria-label="Previous day"
            onClick={() => setDay(addDays(day, -1))}
          />
          <Button variant="secondary" onClick={() => setDay(new Date())}>
            Today
          </Button>
          <Button
            variant="secondary"
            icon="angle-right"
            aria-label="Next day"
            onClick={() => setDay(addDays(day, 1))}
          />
        </Stack>
      }
    >
      <LoadError error={error} />
      <div className={s.scroll}>
        <table className="filter-table">
          <thead>
            <tr>
              <th className={s.hour}>Hour</th>
              {shown.map((t) => (
                <th key={t.team}>{t.team}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 24 }, (_, h) => (
              <tr key={h} className={cx(h === currentHour && s.now)} aria-current={h === currentHour || undefined}>
                <td className={s.hour}>{String(h).padStart(2, '0')}:00</td>
                {shown.map((t) => (
                  <td key={t.team}>
                    {t.hours[h].map((x) => (
                      <div key={x.from} title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody'}`}>
                        {t.hours[h].length > 1 && <small>{x.from} </small>}
                        {x.chain.length ? (
                          <Who name={x.chain[0]} size={22} note={x.source === 'schedule' ? 'stand-by' : undefined} />
                        ) : (
                          <Badge color="red" text="No coverage" />
                        )}
                        {x.chain.length > 1 && <small> then {x.chain.slice(1).join(', ')}</small>}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const styles = (theme: GrafanaTheme2) => ({
  scroll: css`
    overflow-x: auto;
  `,
  hour: css`
    width: 70px;
    font-variant-numeric: tabular-nums;
  `,
  now: css`
    outline: 2px solid ${theme.colors.primary.border};
    outline-offset: -2px;
  `,
});
