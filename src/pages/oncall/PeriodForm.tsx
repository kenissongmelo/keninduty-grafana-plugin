import React from 'react';
import { Combobox, Field, Input, MultiCombobox, Stack } from '@grafana/ui';
import { Draft, membersOnly, pickable } from '../../periods';
import { FullConfig, ShiftKind } from '../../types';

const KINDS: Array<{ value: ShiftKind; label: string }> = [
  { value: 'oncall', label: 'Stand-by (who is called)' },
  { value: 'absence', label: 'Absence (person unavailable)' },
  { value: 'nocoverage', label: 'No coverage (nobody is called)' },
];

/** The fields of a period, used to add and to change one. */
export default function PeriodForm({
  config,
  draft,
  onChange,
  children,
}: {
  config: FullConfig;
  draft: Draft;
  onChange: (draft: Draft) => void;
  children?: React.ReactNode;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const teams = config.teams.map((t) => ({ label: t.name, value: t.name }));

  return (
    <Stack direction="row" wrap="wrap" alignItems="flex-end">
      <Field label="Type">
        <Combobox width={32} options={KINDS} value={draft.kind} onChange={(o) => set({ kind: o.value, people: [] })} />
      </Field>
      <Field label="Team">
        <Combobox
          width={24}
          options={draft.kind === 'oncall' ? teams : [{ label: 'All teams', value: '' }, ...teams]}
          value={draft.kind === 'oncall' && !draft.team ? null : draft.team}
          onChange={(o) => set({ team: o.value, people: membersOnly(config, o.value, draft.people) })}
        />
      </Field>
      {draft.kind !== 'nocoverage' && (
        <Field
          label={draft.kind === 'oncall' ? 'People, in escalation order' : 'People'}
          description={
            draft.team && !pickable(config, draft.team, []).length
              ? 'This team has nobody. Add people to it in Teams & people.'
              : undefined
          }
        >
          <MultiCombobox
            width={40}
            options={pickable(config, draft.team, draft.people).map((p) => ({ label: p.name, value: p.id }))}
            value={draft.people}
            onChange={(o) => set({ people: o.map((v) => v.value) })}
          />
        </Field>
      )}
      <Field label="Starts">
        <Input type="datetime-local" value={draft.start} onChange={(e) => set({ start: e.currentTarget.value })} />
      </Field>
      <Field label="Ends">
        <Input type="datetime-local" value={draft.end} onChange={(e) => set({ end: e.currentTarget.value })} />
      </Field>
      <Field label="Note">
        <Input maxLength={200} value={draft.note} onChange={(e) => set({ note: e.currentTarget.value })} />
      </Field>
      {children}
    </Stack>
  );
}
