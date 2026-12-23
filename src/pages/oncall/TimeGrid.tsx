import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2, useTheme2 } from '@grafana/ui';
import { personColor } from '../../components/ui';
import { block, hourSlot } from '../../hours';
import { ScheduleDay } from '../../types';
import { isoDay } from './schedules';

const HOUR = 30;

/** Several days side by side, hour by hour, for one team. */
export default function TimeGrid({
  days,
  onPick,
}: {
  days: ScheduleDay[];
  onPick?: (day: string, slot: ScheduleDay['segments'][number]) => void;
}) {
  const s = useStyles2(styles);
  const theme = useTheme2();
  const now = new Date();
  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR;

  return (
    <div className={s.scroll}>
      <div className={s.grid} style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(110px, 1fr))` }}>
        <div />
        {days.map((d) => (
          <div key={d.day} className={cx(s.head, d.day === isoDay(now) && s.today)}>
            {new Date(`${d.day}T00:00:00`).toLocaleDateString('en-US', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })}
          </div>
        ))}
        <div className={s.hours}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} style={{ height: HOUR }}>
              {String(h).padStart(2, '0')}:00
            </div>
          ))}
        </div>
        {days.map((d) => (
          <div key={d.day} className={s.column} style={{ height: HOUR * 24 }}>
            {d.segments.map((x) => {
              const color = x.chain.length ? personColor(theme, x.chain[0]) : theme.visualization.getColorByName('red');
              return (
                <div
                  key={x.from}
                  className={s.block}
                  onClick={(e) => {
                    const top = e.currentTarget.parentElement!.getBoundingClientRect().top;
                    const h = Math.min(23, Math.max(0, Math.floor((e.clientY - top) / HOUR)));
                    onPick?.(d.day, { ...x, ...hourSlot(x, h) });
                  }}
                  style={{
                    ...block(x, HOUR),
                    cursor: onPick && 'pointer',
                    borderLeftColor: color,
                    background: `${color}${x.chain.length ? '33' : '22'}`,
                  }}
                  title={`${x.from}–${x.to}: ${x.chain.join(' → ') || 'nobody is called'}`}
                >
                  <strong>{x.chain[0] ?? 'No coverage'}</strong>
                  {x.chain.length > 1 && <div>then {x.chain.slice(1).join(', ')}</div>}
                  <div className={s.time}>
                    {x.from}–{x.to}
                    {x.source === 'schedule' && ' · stand-by'}
                  </div>
                </div>
              );
            })}
            {d.day === isoDay(now) && <div className={s.now} style={{ top: nowTop }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

const styles = (theme: GrafanaTheme2) => ({
  scroll: css`
    overflow: auto;
    max-height: 70vh;
    margin-bottom: ${theme.spacing(1)};
  `,
  grid: css`
    display: grid;
    column-gap: 4px;
  `,
  head: css`
    position: sticky;
    top: 0;
    z-index: 2;
    padding: ${theme.spacing(0.5)} 0;
    text-align: center;
    background: ${theme.colors.background.primary};
    font-weight: ${theme.typography.fontWeightMedium};
    white-space: nowrap;
  `,
  today: css`
    color: ${theme.colors.primary.text};
    border-bottom: 2px solid ${theme.colors.primary.border};
  `,
  hours: css`
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
    font-variant-numeric: tabular-nums;
  `,
  column: css`
    position: relative;
    background: repeating-linear-gradient(to bottom, ${theme.colors.border.weak} 0 1px, transparent 1px ${HOUR}px);
  `,
  block: css`
    position: absolute;
    left: 0;
    right: 0;
    overflow: hidden;
    border-left: 3px solid;
    border-radius: 6px;
    border-bottom: 1px solid ${theme.colors.background.primary};
    padding: 2px ${theme.spacing(0.75)};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  time: css`
    color: ${theme.colors.text.secondary};
  `,
  now: css`
    position: absolute;
    left: 0;
    right: 0;
    border-top: 2px solid ${theme.visualization.getColorByName('red')};
  `,
});
