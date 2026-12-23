import React, { useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Button, Input, Pagination, Stack, useStyles2 } from '@grafana/ui';
import { Panel, Who } from '../../components/ui';
import { hourly, hourSlot } from '../../hours';
import { pageOf } from '../../teams';
import { LoadError } from '../shared';
import { addDays, isoDay, EditSlot, useSchedules } from './schedules';

/** One day hour by hour, a column for each team. */
export default function Day({ teams, version, onEdit }: { teams: string[]; version: number; onEdit?: EditSlot }) {
  const s = useStyles2(styles);
  const [day, setDay] = useState(() => new Date());
  const [wanted, setPage] = useState(1);
  // Only the teams on screen are loaded: there may be hundreds.
  const { items, page, pages } = pageOf(teams, wanted, 6);
  const { data, error } = useSchedules(items, day, 1, version);
  const shown = (data ?? []).map((t) => ({
    team: t.team,
    hours: hourly(t.days[0]?.segments ?? []),
    segments: t.days[0]?.segments ?? [],
  }));
  const currentHour = isoDay(day) === isoDay(new Date()) ? new Date().getHours() : -1;

  return (
    <Panel
      title={day.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      extra={
        <Stack direction="row" alignItems="center">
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
                      <div
                        key={x.from}
                        className={cx(onEdit && s.editable)}
                        onClick={() => onEdit?.(t.team, isoDay(day), { ...x, ...hourSlot(x, h) })}
                        title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody'}`}
                      >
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
      {pages > 1 && <Pagination currentPage={page} numberOfPages={pages} onNavigate={setPage} />}
    </Panel>
  );
}

const styles = (theme: GrafanaTheme2) => ({
  scroll: css`
    overflow-x: auto;
  `,
  editable: css`
    cursor: pointer;
    &:hover {
      background: ${theme.colors.action.hover};
    }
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
