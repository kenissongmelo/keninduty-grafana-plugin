import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { Avatar } from './ui';

/** One card per team: who answers first and who comes next. */
export function OnCallCards({ teams }: { teams: Array<{ team: string; chain: string[] }> }) {
  const s = useStyles2(styles);
  return (
    <div className={s.grid}>
      {teams.map((t) => (
        <div key={t.team} className={t.chain.length ? s.card : s.empty} title={t.chain.join(' → ')}>
          <div className={s.team}>{t.team}</div>
          <div className={s.first}>
            <Avatar name={t.chain[0] ?? '!'} size={40} />
            <strong>{t.chain[0] ?? 'Nobody on call'}</strong>
          </div>
          <div className={s.next}>
            {t.chain.length > 1 ? (
              <>
                then
                {t.chain.slice(1, 5).map((n) => (
                  <Avatar key={n} name={n} size={22} />
                ))}
                {t.chain.length > 5 && <span>+{t.chain.length - 5}</span>}
              </>
            ) : (
              'no one to escalate to'
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

const styles = (theme: GrafanaTheme2) => {
  const card = css`
    border: 1px solid ${theme.colors.border.weak};
    background: ${theme.colors.background.secondary};
    border-radius: 10px;
    padding: ${theme.spacing(1.5)};
    min-width: 0;
  `;
  return {
    grid: css`
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
      gap: ${theme.spacing(1.5)};
      max-height: 280px;
      overflow: auto;
    `,
    card,
    empty: css`
      ${card};
      border-color: ${theme.colors.error.border};
    `,
    team: css`
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: ${theme.spacing(1)};
    `,
    first: css`
      display: flex;
      align-items: center;
      gap: ${theme.spacing(1)};
      font-size: ${theme.typography.h5.fontSize};
    `,
    next: css`
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 22px;
      margin-top: ${theme.spacing(1)};
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
  };
};
