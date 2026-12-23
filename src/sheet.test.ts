import { exportPeople, exportSchedule, importPeople, importSchedule, parseCsv } from './sheet';
import { FullConfig } from './types';

const config: FullConfig = {
  version: 1,
  people: [{ id: 'a', name: 'Ana; "A"', phone: '+5511999999999', language: 'pt-BR' }],
  teams: [{ name: 'infra', members: ['a'], rotationHours: 0, rotationStart: '', maxAttempts: 0, retrySeconds: 30 }],
  rules: [],
  shifts: [
    {
      id: 's',
      kind: 'oncall',
      team: 'infra',
      personId: 'a',
      order: 1,
      start: new Date(2026, 11, 24, 18).toISOString(),
      end: new Date(2026, 11, 25, 8).toISOString(),
      note: '=1+1',
    },
  ],
};

describe('parseCsv', () => {
  it('reads Excel files with BOM, semicolons, quotes and CRLF', () => {
    expect(parseCsv('\ufeffa;b\r\n"x;y";"say ""hi"""\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['x;y', 'say "hi"'],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('spreadsheets', () => {
  it('round trips people and teams, keeping ids', () => {
    const got = importPeople(exportPeople(config), config);
    expect(got.errors).toEqual([]);
    expect(got.config.people).toEqual(config.people);
    expect(got.config.teams).toEqual(config.teams);
  });

  it('round trips the schedule and keeps formulas as text', () => {
    const csv = exportSchedule(config);
    expect(csv).toContain("'=1+1");
    const got = importSchedule(csv, config, () => 'new');
    expect(got.errors).toEqual([]);
    expect(got.shifts).toEqual([{ ...config.shifts[0], id: 'new' }]);
  });

  it('accepts Portuguese values and reports bad lines by number', () => {
    const csv =
      'type;team;person;start;end\nsem cobertura;;;25/12/2026;26/12/2026\nsobreaviso;infra;Nobody;24/12/2026 18:00;nope';
    const got = importSchedule(csv, config, () => 'x');
    expect(got.shifts[0].kind).toBe('nocoverage');
    expect(got.errors).toEqual(['line 3: unknown person "Nobody"', 'line 3: invalid date "nope"']);
  });

  it('adds new people and teams from a sheet, accepting phones without tel:', () => {
    const got = importPeople(
      'team;order;name;phone;language\ndb;2;Bia;5511977777777;\ndb;1;Caio;+55 (11) 96666-6666;en-US',
      config
    );
    const db = got.config.teams.find((t) => t.name === 'db')!;
    expect(db.members.map((id) => got.config.people.find((p) => p.id === id)!.name)).toEqual(['Caio', 'Bia']);
    expect(got.config.people.find((p) => p.name === 'Bia')!.phone).toBe('+5511977777777');
  });
});
