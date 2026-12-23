import { Shift, ShiftKind } from './types';

/** A period being written: one escalation is one period, however many people. */
export interface Draft {
  /** Periods being replaced; empty for a new one. */
  ids: string[];
  kind: ShiftKind;
  team: string;
  people: string[];
  /** Local time, as a datetime-local input writes it. */
  start: string;
  end: string;
  note: string;
}

export const EMPTY_DRAFT: Draft = { ids: [], kind: 'oncall', team: '', people: [], start: '', end: '', note: '' };

const pad = (n: number) => String(n).padStart(2, '0');
const toLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const newId = () => Math.random().toString(36).slice(2, 10);

export const isReady = (d: Draft) =>
  !!(
    d.start &&
    d.end &&
    d.end > d.start &&
    (d.kind !== 'oncall' || d.team) &&
    (d.kind === 'nocoverage' || d.people.length)
  );

export function draftOf(shifts: Shift[], one: Shift): Draft {
  const group = shifts
    .filter((x) => x.kind === one.kind && x.team === one.team && x.start === one.start && x.end === one.end)
    .sort((a, b) => a.order - b.order);
  return {
    ids: group.map((x) => x.id),
    kind: one.kind,
    team: one.team,
    people: group.map((x) => x.personId).filter(Boolean),
    start: toLocal(new Date(one.start)),
    end: toLocal(new Date(one.end)),
    note: one.note ?? '',
  };
}

/** What a click on a slot of the schedule opens. */
export function draftAt(shifts: Shift[], team: string, day: string, from: string, to: string, source: string): Draft {
  const start = new Date(`${day}T${from}`);
  // "24:00" is the next midnight
  const end = new Date(`${day}T00:00`);
  end.setHours(Number(to.slice(0, 2)), Number(to.slice(3)));
  const overlaps = (x: Shift) => new Date(x.start) < end && new Date(x.end) > start;
  const behind = shifts.find(
    (x) =>
      overlaps(x) &&
      ((source === 'schedule' && x.kind === 'oncall' && x.team === team) ||
        (source === 'uncovered' && x.kind === 'nocoverage' && (!x.team || x.team === team)))
  );
  return behind ? draftOf(shifts, behind) : { ...EMPTY_DRAFT, team, start: toLocal(start), end: toLocal(end) };
}

export const removeDraft = (shifts: Shift[], d: Draft) => shifts.filter((x) => !d.ids.includes(x.id));

export function saveDraft(shifts: Shift[], d: Draft, id = newId): Shift[] {
  const people = d.kind === 'nocoverage' ? [''] : d.people;
  return [
    ...removeDraft(shifts, d),
    ...people.map((personId, i) => ({
      id: id(),
      kind: d.kind,
      team: d.team,
      personId,
      order: i + 1,
      start: new Date(d.start).toISOString(),
      end: new Date(d.end).toISOString(),
      note: d.note,
    })),
  ];
}

type Roster = { people: Array<{ id: string; name: string }>; teams: Array<{ name: string; members: string[] }> };

const belongs = (config: Roster, team: string, id: string) =>
  !team || !!config.teams.find((t) => t.name === team)?.members.includes(id);

/** Who can be chosen for a period: the team's members, plus whoever is already chosen. */
export const pickable = (config: Roster, team: string, picked: string[]) =>
  config.people.filter((p) => picked.includes(p.id) || belongs(config, team, p.id));

export const membersOnly = (config: Roster, team: string, picked: string[]) =>
  picked.filter((id) => belongs(config, team, id));
