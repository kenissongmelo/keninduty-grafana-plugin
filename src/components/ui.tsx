import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';

export function Panel({
  title,
  extra,
  children,
}: {
  title?: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const s = useStyles2(styles);
  return (
    <section className={s.panel}>
      {(title || extra) && (
        <header className={s.header}>
          <h5>{title}</h5>
          {extra}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  const s = useStyles2(styles);
  return (
    <Panel>
      <div className={s.label}>{label}</div>
      <div className={s.value}>{value}</div>
      {hint && <div className={s.label}>{hint}</div>}
    </Panel>
  );
}

export function Grid({ min = 220, children }: { min?: number; children: React.ReactNode }) {
  const s = useStyles2(styles);
  return (
    <div className={s.grid} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
      {children}
    </div>
  );
}

/** Single series daily bars; each column has a tooltip with its value. */
export function DayBars({ days }: { days: Array<{ date: Date; count: number }> }) {
  const s = useStyles2(styles);
  const max = Math.max(1, ...days.map((d) => d.count));
  const label = (d: Date) => d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' });
  return (
    <div>
      <div className={s.max}>{max}</div>
      <div className={s.plot} role="img" aria-label="Incidents per day">
        {days.map((d) => (
          <div key={d.date.toISOString()} className={s.column} title={`${label(d.date)}: ${d.count}`}>
            <div className={s.bar} style={{ height: `${(d.count / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className={s.axis}>
        <span>{label(days[0].date)}</span>
        <span>{label(days[days.length - 1].date)}</span>
      </div>
    </div>
  );
}

const styles = (theme: GrafanaTheme2) => ({
  panel: css`
    background: ${theme.colors.background.primary};
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(2)};
    margin-bottom: ${theme.spacing(2)};
  `,
  header: css`
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: ${theme.spacing(2)};
    flex-wrap: wrap;
    margin-bottom: ${theme.spacing(1)};
  `,
  grid: css`
    display: grid;
    column-gap: ${theme.spacing(2)};
  `,
  label: css`
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  value: css`
    font-size: 32px;
    line-height: 1.3;
    font-weight: ${theme.typography.fontWeightMedium};
  `,
  plot: css`
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 120px;
    border-bottom: 1px solid ${theme.colors.border.medium};
  `,
  column: css`
    flex: 1;
    height: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    &:hover {
      background: ${theme.colors.action.hover};
    }
  `,
  bar: css`
    width: 100%;
    max-width: 24px;
    background: ${theme.visualization.getColorByName('blue')};
    border-radius: 4px 4px 0 0;
  `,
  max: css`
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  axis: css`
    display: flex;
    justify-content: space-between;
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
});
