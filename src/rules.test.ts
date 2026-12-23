import { catalog, choiceFor, setRule, teamsOf } from './rules';

const rules = [
  { alert: '', severity: '', team: '', call: false },
  { alert: 'Disk', severity: '', team: 'db', call: true },
];

describe('rules', () => {
  it('reads what is configured for one alert', () => {
    expect(choiceFor(rules, 'Disk')).toBe('team:db');
    expect(choiceFor(rules, 'Other')).toBe('default');
    expect(choiceFor(rules, '')).toBe('mute');
  });

  it('adds, replaces and removes the rule of an alert', () => {
    expect(choiceFor(setRule(rules, 'Other', 'mute'), 'Other')).toBe('mute');
    expect(setRule(rules, 'Disk', 'call')).toContainEqual({ alert: 'Disk', severity: '', team: '', call: true });
    expect(setRule(rules, 'Disk', 'default')).toEqual([rules[0]]);
  });

  it('lists every alert once, including Grafana rules that never fired', () => {
    const seen = [{ alert: 'Disk', team: 'infra', severity: 'critical', count: 3, lastAt: 'x' }];
    const grafana: Array<{ name: string; labels: Record<string, string> }> = [
      { name: 'Disk', labels: {} },
      { name: 'Never fired', labels: { team: 'db' } },
    ];
    expect(catalog(seen, grafana).map((a) => [a.alert, a.team, a.count])).toEqual([
      ['Disk', 'infra', 3],
      ['Never fired', 'db', 0],
    ]);
  });
});

describe('teamsOf', () => {
  it('splits a list of teams', () => {
    expect(teamsOf(' infra, db ,infra,')).toEqual(['infra', 'db']);
    expect(teamsOf('')).toEqual([]);
  });
});
