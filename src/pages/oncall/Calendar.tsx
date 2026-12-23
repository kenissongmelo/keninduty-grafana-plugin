import React, { useCallback, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Button, Combobox, Stack, useStyles2 } from '@grafana/ui';
import { api } from '../../api';
import { Panel } from '../../components/ui';
import { ScheduleDay } from '../../types';
import { LoadError, useLoad } from '../shared';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function Calendar({ teams, version }: { teams: string[]; version: number }) {
  const s = useStyles2(styles);
  const [team, setTeam] = useState(teams[0] ?? '');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  // version: reload after the schedule changes
  const load = useCallback(
    () =>
      api.get<ScheduleDay[]>(
        `/schedule?${new URLSearchParams({ team, tz: TZ, from: isoDay(month), days: String(days), v: String(version) })}`
      ),
    [team, month, days, version]
  );
  const { data, error } = useLoad(load, 60000);
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const uncovered = (data ?? []).filter((d) => d.segments.some((x) => x.chain.length === 0)).length;

  return (
    <Panel
      title={month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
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
          <Button variant="secondary" icon="angle-left" aria-label="Previous month" onClick={() => move(-1)} />
          <Button variant="secondary" icon="angle-right" aria-label="Next month" onClick={() => move(1)} />
        </Stack>
      }
    >
      <LoadError error={error} />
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
      <Stack direction="row">
        <Badge color="blue" text="Stand-by period" />
        <Badge color="green" text="Team rotation" />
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
