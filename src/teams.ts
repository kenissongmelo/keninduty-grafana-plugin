/** True when the team passes the filter. No selection means every team. */
export const inTeams = (selected: string[], team: string) => !selected.length || selected.includes(team);

/** Team names, narrowed by the selection and by a text matching the team or a member. */
export function findTeams(members: Record<string, string[]>, selected: string[], text: string) {
  // A selection made only of teams that no longer exist would hide everything.
  const known = selected.filter((t) => t in members);
  const wanted = text.toLowerCase();
  return Object.keys(members)
    .filter((t) => inTeams(known, t) && `${t} ${members[t].join(' ')}`.toLowerCase().includes(wanted))
    .sort((a, b) => a.localeCompare(b));
}

export function pageOf<T>(list: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(page, 1), pages);
  return { items: list.slice((current - 1) * size, current * size), page: current, pages };
}

/** Calls and answers of each person, most called first. */
export function byPerson(list: Array<{ person: string; result: string }>) {
  const counts = new Map<string, { person: string; calls: number; answered: number }>();
  for (const c of list) {
    const p = counts.get(c.person) ?? { person: c.person, calls: 0, answered: 0 };
    p.calls++;
    p.answered += c.result === 'answered' || c.result === 'acknowledged' ? 1 : 0;
    counts.set(c.person, p);
  }
  return [...counts.values()].sort((a, b) => b.calls - a.calls || a.person.localeCompare(b.person));
}

/** People matching a name or a team, each with the teams they belong to. */
export function findPeople<P extends { id: string; name: string }>(
  people: P[],
  teams: Array<{ name: string; members: string[] }>,
  text: string
) {
  const wanted = text.toLowerCase();
  return (
    people
      .map((person, index) => ({
        person,
        index,
        teams: teams.filter((t) => t.name && t.members.includes(person.id)).map((t) => t.name),
      }))
      // An unnamed person is one being typed: they stay visible.
      .filter((x) => !x.person.name || `${x.person.name} ${x.teams.join(' ')}`.toLowerCase().includes(wanted))
  );
}
