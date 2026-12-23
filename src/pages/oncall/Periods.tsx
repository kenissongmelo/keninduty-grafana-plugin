import React, { useState } from 'react';
import { Badge, Button, Combobox, ConfirmButton, Field, Input, MultiCombobox, Stack, Switch } from '@grafana/ui';
import { Panel } from '../../components/ui';
import { formatDate } from '../../sheet';
import { FullConfig, Shift, ShiftKind } from '../../types';

const KINDS: Array<{ value: ShiftKind; label: string }> = [
  { value: 'oncall', label: 'Stand-by (who is called)' },
  { value: 'absence', label: 'Absence (person unavailable)' },
  { value: 'nocoverage', label: 'No coverage (nobody is called)' },
];
const COLORS = { oncall: 'blue', absence: 'orange', nocoverage: 'red' } as const;
const NAMES = { oncall: 'Stand-by', absence: 'Absence', nocoverage: 'No coverage' };
const newId = () => Math.random().toString(36).slice(2, 10);
const EMPTY = { kind: 'oncall' as ShiftKind, team: '', people: [] as string[], start: '', end: '', note: '' };

interface Props {
  config: FullConfig;
  canEdit: boolean;
  save: (shifts: Shift[]) => Promise<boolean>;
}

export default function Periods({ config, canEdit, save }: Props) {
  const [form, setForm] = useState(EMPTY);
  const [team, setTeam] = useState('');
  const [past, setPast] = useState(false);
  const set = (patch: Partial<typeof EMPTY>) => setForm({ ...form, ...patch });
  const name = (id: string) => config.people.find((p) => p.id === id)?.name ?? '';
  const teamOptions = config.teams.map((t) => ({ label: t.name, value: t.name }));
  const people = config.people.map((p) => ({ label: p.name, value: p.id }));

  const ready =
    form.start &&
    form.end &&
    form.end > form.start &&
    (form.kind !== 'oncall' || form.team) &&
    (form.kind === 'nocoverage' || form.people.length);

  const add = async () => {
    const chosen = form.kind === 'nocoverage' ? [''] : form.people;
    const shifts = chosen.map((personId, i) => ({
      id: newId(),
      kind: form.kind,
      team: form.team,
      personId,
      order: i + 1,
      start: new Date(form.start).toISOString(),
      end: new Date(form.end).toISOString(),
      note: form.note,
    }));
    if (await save([...config.shifts, ...shifts])) {
      setForm({ ...EMPTY, kind: form.kind, team: form.team });
    }
  };

  const now = new Date().toISOString();
  const shown = config.shifts
    .filter((x) => (past || new Date(x.end).toISOString() > now) && (!team || !x.team || x.team === team))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.order - b.order);

  return (
    <>
      {canEdit && (
        <Panel title="New period">
          <Stack direction="row" wrap="wrap" alignItems="flex-end">
            <Field label="Type">
              <Combobox
                width={32}
                options={KINDS}
                value={form.kind}
                onChange={(o) => set({ kind: o.value, people: [] })}
              />
            </Field>
            <Field label="Team">
              <Combobox
                width={24}
                options={form.kind === 'oncall' ? teamOptions : [{ label: 'All teams', value: '' }, ...teamOptions]}
                value={form.kind === 'oncall' && !form.team ? null : form.team}
                onChange={(o) => set({ team: o.value })}
              />
            </Field>
            {form.kind !== 'nocoverage' && (
              <Field label={form.kind === 'oncall' ? 'People, in escalation order' : 'People'}>
                <MultiCombobox
                  width={40}
                  options={people}
                  value={form.people}
                  onChange={(o) => set({ people: o.map((v) => v.value) })}
                />
              </Field>
            )}
            <Field label="Starts">
              <Input type="datetime-local" value={form.start} onChange={(e) => set({ start: e.currentTarget.value })} />
            </Field>
            <Field label="Ends">
              <Input type="datetime-local" value={form.end} onChange={(e) => set({ end: e.currentTarget.value })} />
            </Field>
            <Field label="Note">
              <Input maxLength={200} value={form.note} onChange={(e) => set({ note: e.currentTarget.value })} />
            </Field>
            <Field label="">
              <Button icon="plus" onClick={add} disabled={!ready}>
                Add period
              </Button>
            </Field>
          </Stack>
        </Panel>
      )}
      <Panel
        title={`Scheduled periods (${shown.length})`}
        extra={
          <Stack direction="row" alignItems="center">
            <Combobox
              width={24}
              options={[{ label: 'All teams', value: '' }, ...teamOptions]}
              value={team}
              onChange={(o) => setTeam(o.value)}
            />
            <span>Show past</span>
            <Switch value={past} onChange={() => setPast(!past)} />
          </Stack>
        }
      >
        {shown.length === 0 ? (
          <p>Nothing scheduled. Without periods, each team follows its member rotation.</p>
        ) : (
          <table className="filter-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Team</th>
                <th>Person</th>
                <th>Order</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.id}>
                  <td>
                    <Badge color={COLORS[x.kind]} text={NAMES[x.kind]} />
                  </td>
                  <td>{x.team || 'All teams'}</td>
                  <td>{name(x.personId)}</td>
                  <td>{x.kind === 'oncall' ? x.order : ''}</td>
                  <td>{formatDate(x.start)}</td>
                  <td>{formatDate(x.end)}</td>
                  <td>{x.note}</td>
                  <td>
                    {canEdit && (
                      <ConfirmButton
                        confirmText="Delete"
                        confirmVariant="destructive"
                        onConfirm={() => save(config.shifts.filter((o) => o.id !== x.id))}
                      >
                        <Button size="sm" variant="secondary" icon="trash-alt" aria-label="Delete period" />
                      </ConfirmButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
