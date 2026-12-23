import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import logo from '../img/logo.svg';

/** The state of the service at a glance. */
export function Hero({ open, dryRun, children }: { open?: number; dryRun?: boolean; children?: React.ReactNode }) {
  const s = useStyles2(styles);
  const busy = !!open;
  return (
    <div className={s.hero}>
      <img src={logo} alt="" className={s.logo} />
      <div className={s.text}>
        <div className={s.title}>
          <span className={busy ? s.alarm : s.calm} />
          {open === undefined
            ? 'Loading'
            : busy
              ? `${open} open ${open === 1 ? 'incident' : 'incidents'}`
              : 'All quiet'}
        </div>
        <div className={s.sub}>
          {dryRun === undefined ? ' ' : dryRun ? 'Dry run: no phone calls are placed' : 'Phone calls are live'}
        </div>
      </div>
      {children}
    </div>
  );
}

const styles = (theme: GrafanaTheme2) => {
  const dot = (color: string) => css`
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: ${color};
    box-shadow: 0 0 0 5px ${color}33;
  `;
  return {
    hero: css`
      display: flex;
      align-items: center;
      gap: ${theme.spacing(2)};
      flex-wrap: wrap;
      padding: ${theme.spacing(2.5)};
      margin-bottom: ${theme.spacing(2)};
      border-radius: 14px;
      border: 1px solid ${theme.colors.border.weak};
      background:
        linear-gradient(110deg, rgba(244, 83, 31, 0.2), rgba(217, 30, 107, 0.08) 45%, transparent 75%),
        ${theme.colors.background.primary};
    `,
    logo: css`
      width: 64px;
      height: 64px;
    `,
    text: css`
      flex: 1;
      min-width: 220px;
    `,
    title: css`
      display: flex;
      align-items: center;
      gap: ${theme.spacing(2)};
      font-size: 28px;
      font-weight: ${theme.typography.fontWeightBold};
    `,
    sub: css`
      color: ${theme.colors.text.secondary};
    `,
    calm: dot(theme.visualization.getColorByName('green')),
    alarm: dot(theme.visualization.getColorByName('red')),
  };
};
