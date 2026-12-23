import { byPerson, findTeams, inTeams, pageOf } from './teams';

const members = { infra: ['Ana', 'Bia'], db: ['Caio'], api: [] };

describe('team filter', () => {
  it('keeps everything when nothing is selected', () => {
    expect(inTeams([], 'db')).toBe(true);
    expect(inTeams(['infra'], 'db')).toBe(false);
  });
  it('narrows by selection, then by team or member name', () => {
    expect(findTeams(members, [], '')).toEqual(['api', 'db', 'infra']);
    expect(findTeams(members, ['db', 'infra'], 'bia')).toEqual(['infra']);
    expect(findTeams(members, ['gone'], '')).toEqual(['api', 'db', 'infra']);
  });
  it('pages and never points past the end', () => {
    expect(pageOf([1, 2, 3, 4, 5], 2, 2)).toEqual({ items: [3, 4], page: 2, pages: 3 });
    expect(pageOf([1], 9, 2)).toEqual({ items: [1], page: 1, pages: 1 });
  });
});

describe('byPerson', () => {
  it('counts only the calls given, most called first', () => {
    const calls = [
      { person: 'Ana', result: 'answered' },
      { person: 'Bia', result: 'call no-answer' },
      { person: 'Bia', result: 'acknowledged' },
    ];
    expect(byPerson(calls)).toEqual([
      { person: 'Bia', calls: 2, answered: 1 },
      { person: 'Ana', calls: 1, answered: 1 },
    ]);
  });
});
