import { AlertRule, SeenAlert } from './types';

/** The teams of a list such as "infra, db". */
export const teamsOf = (list: string) => [
  ...new Set(
    list
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  ),
];

/** "default" (no rule), "mute", "call" or "team:<name>". */
export function choiceFor(rules: AlertRule[], alert: string) {
  const rule = rules.find((r) => r.alert === alert && !r.severity);
  if (!rule) {
    return 'default';
  }
  return !rule.call ? 'mute' : rule.team ? `team:${rule.team}` : 'call';
}

export function setRule(rules: AlertRule[], alert: string, choice: string): AlertRule[] {
  const others = rules.filter((r) => r.alert !== alert || r.severity);
  if (choice === 'default') {
    return others;
  }
  const team = choice.startsWith('team:') ? choice.slice(5) : '';
  return [...others, { alert, severity: '', team, call: choice !== 'mute' }];
}

/** Alerts that arrived plus the alert rules of Grafana that never did. */
export function catalog(seen: SeenAlert[], grafana: Array<{ name: string; labels?: Record<string, string> }>) {
  const names = new Set(seen.map((a) => a.alert));
  const silent = grafana.flatMap((r) => {
    if (names.has(r.name)) {
      return [];
    }
    names.add(r.name);
    return [{ alert: r.name, team: r.labels?.team ?? '', severity: r.labels?.severity ?? '', count: 0, lastAt: '' }];
  });
  return [...seen, ...silent];
}
