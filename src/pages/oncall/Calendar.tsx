import React, { useCallback, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Button, Combobox, Stack, useStyles2 } from '@grafana/ui';
import { api } from '../../api';
import { Panel } from '../../components/ui';
import { ScheduleDay } from '../../types';
import TimeGrid from './TimeGrid';
import { EditSlot, addDays } from './schedules';
import { LoadError, useLoad } from '../shared';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function Calendar({ teams, version, onEdit }: { teams: string[]; version: number; onEdit?: EditSlot }) {
  const s = useStyles2(styles);
  const [picked, setTeam] = useState(teams[0] ?? '');
  // The filter above may have removed the team that was picked.
  const team = teams.includes(picked) ? picked : (teams[0] ?? '');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  // 0 means the whole month; otherwise that many days, hour by hour
  const [span, setSpan] = useState(7);
  const [start, setStart] = useState(() => new Date());
  const first = span ? start : month;
  const days = span || new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  // version: reload after the schedule changes
  const load = useCallback(
    () =>
      api.get<ScheduleDay[]>(
        `/schedule?${new URLSearchParams({ team, tz: TZ, from: isoDay(first), days: String(days), v: String(version) })}`
      ),
    [team, first, days, version]
  );
  const { data, error } = useLoad(load, 60000);
  const move = (n: number) =>
    span ? setStart(addDays(start, n * span)) : setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const uncovered = (data ?? []).filter((d) => d.segments.some((x) => x.chain.length === 0)).length;

  return (
    <Panel
      title={
        span
          ? `${first.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} – ${addDays(first, span - 1).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`
          : month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      }
      extra={
        <Stack direction="row" alignItems="center">
          {uncovered > 0 && (
            <Badge color="red" icon="exclamation-triangle" text={`${uncovered} days with uncovered time`} />
          )}
          <Combobox
            width={24}
            options={teams.map((t) => ({ label: t, value: t }))}
            value={team}
            onChange={(o) => setTeam(o.value)}
          />
          <Combobox
            width={20}
            options={[
              { label: '1 day', value: 1 },
              { label: '3 days', value: 3 },
              { label: '7 days', value: 7 },
              { label: '14 days', value: 14 },
              { label: 'Month', value: 0 },
            ]}
            value={span}
            onChange={(o) => setSpan(o.value)}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setStart(new Date());
              setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
            }}
          >
            Today
          </Button>
          <Button variant="secondary" icon="angle-left" aria-label="Previous" onClick={() => move(-1)} />
          <Button variant="secondary" icon="angle-right" aria-label="Next" onClick={() => move(1)} />
        </Stack>
      }
    >
      <LoadError error={error} />
      {span ? (
        <TimeGrid days={data ?? []} onPick={onEdit && ((day, slot) => onEdit(team, day, slot))} />
      ) : (
        <div className={s.grid}>
          {WEEKDAYS.map((d) => (
            <div key={d} className={s.weekday}>
              {d}
            </div>
          ))}
          {Array.from({ length: (month.getDay() + 6) % 7 }, (_, i) => (
            <div key={`blank${i}`} />
          ))}
          {data?.map((d) => (
            <div key={d.day} className={d.day === isoDay(new Date()) ? s.today : s.day}>
              <div className={s.number}>{Number(d.day.slice(8))}</div>
              {d.segments.map((x) => (
                <div
                  key={x.from}
                  className={x.chain.length === 0 ? s.gap : x.source === 'schedule' ? s.standby : s.rotation}
                  title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody'}`}
                >
                  {d.segments.length > 1 && <span>{x.from} </span>}
                  {x.chain.length === 0 ? 'No coverage' : x.chain[0]}
                  {x.chain.length > 1 && <span> +{x.chain.length - 1}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <Stack direction="row">
        {!span && <Badge color="blue" text="Stand-by period" />}
        {!span && <Badge color="green" text="Team rotation" />}
        {span > 0 && <Badge color="purple" text="One colour for each person" />}
        <Badge color="red" text="No coverage: nobody is called" />
      </Stack>
    </Panel>
  );
}

const styles = (theme: GrafanaTheme2) => {
  const chip = (name: string) => css`
    border-left: 3px solid ${theme.visualization.getColorByName(name)};
    background: ${theme.colors.background.secondary};
    border-radius: ${theme.shape.radius.default};
    padding: 0 ${theme.spacing(0.5)};
    margin-top: 2px;
    font-size: ${theme.typography.bodySmall.fontSize};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  `;
  const day = css`
    min-height: 74px;
    min-width: 0;
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(0.5)};
  `;
  return {
    grid: css`
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 4px;
      margin-bottom: ${theme.spacing(1)};
    `,
    weekday: css`
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    day,
    today: css`
      ${day};
      border-color: ${theme.colors.primary.border};
    `,
    number: css`
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    standby: chip('blue'),
    rotation: chip('green'),
    gap: chip('red'),
  };
};
