import { FullConfig, Person, Shift, ShiftKind, Team } from './types';

const PEOPLE = ['team', 'order', 'name', 'phone', 'language'];
const SCHEDULE = ['type', 'team', 'person', 'start', 'end', 'order', 'note'];
const KINDS: Record<string, ShiftKind> = {
  oncall: 'oncall',
  sobreaviso: 'oncall',
  plantao: 'oncall',
  absence: 'absence',
  ausencia: 'absence',
  ferias: 'absence',
  nocoverage: 'nocoverage',
  semcobertura: 'nocoverage',
};

const newId = () => Math.random().toString(36).slice(2, 10);
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s_-]/g, '')
    .toLowerCase();

export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\ufeff/, '');
  const head = body.split('\n', 1)[0];
  const separator = head.includes(';') ? ';' : head.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === separator) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  rows.push([...row, cell.replace(/\r$/, '')]);
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// Cells a spreadsheet would run as a formula are written as text.
export const writeCsv = (rows: Array<Array<string | number>>) =>
  '\ufeff' +
  rows
    .map((r) =>
      r
        .map((v) => {
          const text = String(v);
          const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
          return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(';')
    )
    .join('\r\n');

/** Rows of a sheet as objects keyed by the header, whatever the column order. */
function records(text: string, required: string[]) {
  const [header = [], ...rows] = parseCsv(text);
  const columns = header.map(plain);
  const missing = required.filter((c) => !columns.includes(c));
  const list = rows.map((r, i) => ({
    line: i + 2,
    get: (c: string) => (r[columns.indexOf(c)] ?? '').trim().replace(/^'(?=[=+\-@])/, ''),
  }));
  return { list: missing.length ? [] : list, errors: missing.length ? [`missing columns: ${missing.join(', ')}`] : [] };
}

// Excel drops the "+" of a bare number, so phones are exported as "tel:+55…".
function phone(value: string) {
  if (value.startsWith('***') || value === '') {
    return value;
  }
  const digits = value.replace(/\D/g, '');
  return digits ? `+${digits}` : value;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDate(iso: string) {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local time written as "24/12/2026 18:00" or "2026-12-24 18:00". */
export function parseDate(value: string): string | undefined {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(value);
  const parts = br ? [br[3], br[2], br[1], br[4], br[5]] : iso?.slice(1);
  if (!parts) {
    return undefined;
  }
  const [year, month, day, hour, minute] = parts.map((p) => Number(p ?? 0));
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getDate() === day && date.getMonth() === month - 1 ? date.toISOString() : undefined;
}

export function exportPeople(config: FullConfig) {
  const row = (team: string, order: number | string, p: Person) => [
    team,
    order,
    p.name,
    p.phone ? `tel:${p.phone}` : '',
    p.language,
  ];
  const listed = new Set<string>();
  const rows = config.teams.flatMap((t) =>
    t.members.flatMap((id, i) => {
      const p = config.people.find((x) => x.id === id);
      listed.add(id);
      return p ? [row(t.name, i + 1, p)] : [];
    })
  );
  return writeCsv([PEOPLE, ...rows, ...config.people.filter((p) => !listed.has(p.id)).map((p) => row('', '', p))]);
}

/** Adds and updates people and teams by name. Nothing is removed. */
export function importPeople(text: string, config: FullConfig) {
  const { list, errors } = records(text, ['name', 'phone']);
  const people = config.people.map((p) => ({ ...p }));
  const teams: Team[] = config.teams.map((t) => ({ ...t }));
  const members = new Map<string, Array<{ id: string; order: number }>>();
  for (const r of list) {
    const name = r.get('name');
    if (!name) {
      errors.push(`line ${r.line}: name is empty`);
      continue;
    }
    let person = people.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!person) {
      person = { id: newId(), name, phone: '', language: 'pt-BR' };
      people.push(person);
    }
    person.phone = phone(r.get('phone').replace(/^tel:/i, '')) || person.phone;
    person.language = r.get('language') || person.language;
    const team = r.get('team');
    if (team) {
      const chain = members.get(team) ?? [];
      chain.push({ id: person.id, order: Number(r.get('order')) || chain.length + 1 });
      members.set(team, chain);
    }
  }
  for (const [name, chain] of members) {
    const ids = [...new Set(chain.sort((a, b) => a.order - b.order).map((m) => m.id))];
    const team = teams.find((t) => t.name === name);
    if (team) {
      team.members = ids;
    } else {
      teams.push({
        name,
        members: ids,
        rotationHours: 0,
        rotationStart: new Date().toISOString(),
        maxAttempts: 0,
        retrySeconds: 30,
      });
    }
  }
  return { config: { ...config, people, teams }, errors };
}

export function exportSchedule(config: FullConfig) {
  const name = (id: string) => config.people.find((p) => p.id === id)?.name ?? '';
  return writeCsv([
    SCHEDULE,
    ...config.shifts.map((s) => [
      s.kind,
      s.team,
      name(s.personId),
      formatDate(s.start),
      formatDate(s.end),
      s.order,
      s.note ?? '',
    ]),
  ]);
}

/** The periods of a sheet. The caller decides whether they add to or replace the schedule. */
export function importSchedule(text: string, config: FullConfig, id: () => string = newId) {
  const { list, errors } = records(text, ['type', 'start', 'end']);
  const shifts: Shift[] = [];
  for (const r of list) {
    const problems: string[] = [];
    const kind = KINDS[plain(r.get('type'))];
    const team = r.get('team');
    const personName = r.get('person');
    const person = config.people.find((p) => p.name.toLowerCase() === personName.toLowerCase());
    if (!kind) {
      problems.push(`unknown type "${r.get('type')}"`);
    }
    if (team ? !config.teams.some((t) => t.name === team) : kind === 'oncall') {
      problems.push(`unknown team "${team}"`);
    }
    if (personName ? !person : kind !== 'nocoverage') {
      problems.push(`unknown person "${personName}"`);
    }
    const [start, end] = [r.get('start'), r.get('end')].map((v) => {
      const date = parseDate(v);
      if (!date) {
        problems.push(`invalid date "${v}"`);
      }
      return date ?? '';
    });
    if (start && end && end <= start) {
      problems.push('end must be after start');
    }
    errors.push(...problems.map((p) => `line ${r.line}: ${p}`));
    if (!problems.length) {
      const note = r.get('note');
      shifts.push({
        id: id(),
        kind,
        team,
        personId: person?.id ?? '',
        order: Number(r.get('order')) || 1,
        start,
        end,
        ...(note && { note }),
      });
    }
  }
  return { shifts, errors };
}
