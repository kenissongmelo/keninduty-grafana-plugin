import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, IconName, useStyles2, useTheme2 } from '@grafana/ui';

export type Accent = 'orange' | 'green' | 'red' | 'blue' | 'purple';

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
          <h4 className={s.title}>{title}</h4>
          {extra}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat(props: { label: string; value: React.ReactNode; icon?: IconName; accent?: Accent }) {
  const s = useStyles2(styles);
  const theme = useTheme2();
  const color = theme.visualization.getColorByName(props.accent ?? 'blue');
  return (
    <section className={s.stat} style={{ borderTopColor: color }}>
      <div>
        <div className={s.label}>{props.label}</div>
        <div className={s.value}>{props.value}</div>
      </div>
      {props.icon && (
        <div className={s.bubble} style={{ color, background: `${color}26` }}>
          <Icon name={props.icon} size="xl" />
        </div>
      )}
    </section>
  );
}

// No red: it means that nobody is covering.
const HUES = ['blue', 'purple', 'green', 'orange', 'yellow'];

/** A colour that is always the same for a name. */
export function personColor(theme: GrafanaTheme2, name: string) {
  const hash = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return theme.visualization.getColorByName(HUES[hash % HUES.length]);
}

/** Initials of a person on a colour that is always the same for that name. */
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const s = useStyles2(styles);
  const theme = useTheme2();
  const words = name.trim().split(/\s+/);
  const initials = (words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '');
  const background = personColor(theme, name);
  return (
    <span
      className={s.avatar}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background,
        color: theme.colors.getContrastText(background),
      }}
      aria-hidden
    >
      {initials.toUpperCase()}
    </span>
  );
}

/** A person with their avatar. */
export function Who({ name, note, size }: { name: string; note?: React.ReactNode; size?: number }) {
  const s = useStyles2(styles);
  return (
    <span className={s.who}>
      <Avatar name={name} size={size} />
      <span>
        <span className={s.name}>{name}</span>
        {note && <span className={s.note}>{note}</span>}
      </span>
    </span>
  );
}

export function Grid({ min = 220, children }: { min?: number; children: React.ReactNode }) {
  const s = useStyles2(styles);
  return (
    <div className={s.grid} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))` }}>
      {children}
    </div>
  );
}

/** Single series daily bars; each column has a tooltip with its value. */
export function DayBars({ days }: { days: Array<{ date: Date; count: number }> }) {
  const s = useStyles2(styles);
  const max = Math.max(1, ...days.map((d) => d.count));
  const label = (d: Date) => d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
  return (
    <div>
      <div className={s.note}>peak {max}</div>
      <div className={s.plot} role="img" aria-label="Incidents per day">
        {days.map((d) => (
          <div key={d.date.toISOString()} className={s.column} title={`${label(d.date)}: ${d.count}`}>
            <div className={s.bar} style={{ height: d.count ? `${Math.max(3, (d.count / max) * 100)}%` : 0 }} />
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

const styles = (theme: GrafanaTheme2) => {
  const card = `
    background: ${theme.colors.background.primary};
    border: 1px solid ${theme.colors.border.weak};
    border-radius: 12px;
    box-shadow: ${theme.shadows.z1};
    margin-bottom: ${theme.spacing(2)};
  `;
  return {
    panel: css`
      ${card}
      padding: ${theme.spacing(2.5)};
    `,
    stat: css`
      ${card}
      border-top: 3px solid;
      padding: ${theme.spacing(2)} ${theme.spacing(2.5)};
      display: flex;
      align-items: center;
      justify-content: space-between;
    `,
    bubble: css`
      width: 48px;
      height: 48px;
      border-radius: 50%;
      display: grid;
      place-items: center;
    `,
    header: css`
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: ${theme.spacing(2)};
      flex-wrap: wrap;
      margin-bottom: ${theme.spacing(2)};
    `,
    title: css`
      margin: 0;
    `,
    grid: css`
      display: grid;
      column-gap: ${theme.spacing(2)};
    `,
    label: css`
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
      text-transform: uppercase;
      letter-spacing: 0.06em;
    `,
    value: css`
      font-size: 36px;
      line-height: 1.25;
      font-weight: ${theme.typography.fontWeightBold};
    `,
    avatar: css`
      display: inline-grid;
      place-items: center;
      flex: none;
      border-radius: 50%;
      font-weight: ${theme.typography.fontWeightBold};
    `,
    who: css`
      display: inline-flex;
      align-items: center;
      gap: ${theme.spacing(1)};
      white-space: nowrap;
    `,
    name: css`
      display: block;
      font-weight: ${theme.typography.fontWeightMedium};
      line-height: 1.2;
    `,
    note: css`
      display: block;
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    plot: css`
      display: flex;
      align-items: flex-end;
      gap: 2px;
      height: 160px;
      border-bottom: 1px solid ${theme.colors.border.medium};
    `,
    column: css`
      flex: 1;
      height: 100%;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      border-radius: 4px 4px 0 0;
      &:hover {
        background: ${theme.colors.action.hover};
      }
    `,
    bar: css`
      width: 100%;
      max-width: 24px;
      background: linear-gradient(180deg, #ff9a1f, #f4531f);
      border-radius: 4px 4px 0 0;
    `,
    axis: css`
      display: flex;
      justify-content: space-between;
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
  };
};
