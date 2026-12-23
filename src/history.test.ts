import { NO_FILTERS, queryString, toCsv } from './history';
import { Incident } from './types';

describe('queryString', () => {
  it('sends only the filters that are set', () => {
    expect(queryString({ ...NO_FILTERS, teams: ['a b', 'db'] }, 2, 25, 'UTC')).toBe(
      'days=14&team=a+b&team=db&page=2&pageSize=25&tz=UTC'
    );
  });
});

describe('toCsv', () => {
  it('escapes quotes and neutralises spreadsheet formulas from alert text', () => {
    const incident: Incident = {
      id: '1',
      team: 'infra',
      state: 'failed',
      attempts: 2,
      createdAt: '2026-01-01T00:00:00Z',
      reason: 'say "no"',
      events: [],
      alerts: [{ name: '=HYPERLINK("x")', summary: '', severity: 'critical', source: 'grafana', status: 'firing' }],
    };
    const line = toCsv([incident]).split('\n')[1];
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain('"say ""no"""');
  });
});
