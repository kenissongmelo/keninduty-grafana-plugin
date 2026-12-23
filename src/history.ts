import { Incident } from './types';

export interface Filters {
  days: number;
  state: string;
  teams: string[];
  severity: string;
  source: string;
  q: string;
}

export const NO_FILTERS: Filters = { days: 14, state: '', teams: [], severity: '', source: '', q: '' };

export function queryString(f: Filters, page: number, pageSize: number, tz: string) {
  const params = new URLSearchParams();
  Object.entries({ ...f, page, pageSize, tz }).forEach(([k, v]) => {
    if (Array.isArray(v)) {
      v.forEach((team) => params.append('team', team));
    } else if (v !== '') {
      params.set(k, String(v));
    }
  });
  return params.toString();
}

/** CSV of incidents. Cells that a spreadsheet would run as a formula are quoted as text. */
export function toCsv(list: Incident[]) {
  const cell = (v: unknown) => {
    const text = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const rows = list.map((i) => [
    i.createdAt,
    i.state,
    i.team,
    i.alerts.map((a) => a.name).join('; '),
    i.alerts.map((a) => a.severity).join('; '),
    i.attempts,
    i.reason,
  ]);
  return [['created', 'state', 'team', 'alerts', 'severity', 'calls', 'details'], ...rows]
    .map((r) => r.map(cell).join(','))
    .join('\n');
}
