import React, { useState } from 'react';
import { Badge, Button, ConfirmButton, Field, Stack, Switch } from '@grafana/ui';
import { Panel } from '../../components/ui';
import { Draft, draftOf, EMPTY_DRAFT, isReady, saveDraft } from '../../periods';
import { formatDate } from '../../sheet';
import { FullConfig, Shift } from '../../types';
import PeriodForm from './PeriodForm';

const COLORS = { oncall: 'blue', absence: 'orange', nocoverage: 'red' } as const;
const NAMES = { oncall: 'Stand-by', absence: 'Absence', nocoverage: 'No coverage' };

interface Props {
  shown: (team: string) => boolean;
  config: FullConfig;
  canEdit: boolean;
  save: (shifts: Shift[]) => Promise<boolean>;
  onEdit: (draft: Draft) => void;
}

export default function Periods({ config, shown, canEdit, save, onEdit }: Props) {
  const [form, setForm] = useState(EMPTY_DRAFT);
  const [past, setPast] = useState(false);
  const name = (id: string) => config.people.find((p) => p.id === id)?.name ?? '';

  const add = async () => {
    if (await save(saveDraft(config.shifts, form))) {
      setForm({ ...EMPTY_DRAFT, kind: form.kind, team: form.team });
    }
  };

  const now = new Date().toISOString();
  const listed = config.shifts
    .filter((x) => (past || new Date(x.end).toISOString() > now) && shown(x.team))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.order - b.order);

  return (
    <>
      {canEdit && (
        <Panel title="New period">
          <PeriodForm config={config} draft={form} onChange={setForm}>
            <Field label="">
              <Button icon="plus" onClick={add} disabled={!isReady(form)}>
                Add period
              </Button>
            </Field>
          </PeriodForm>
        </Panel>
      )}
      <Panel
        title={`Scheduled periods (${listed.length})`}
        extra={
          <Stack direction="row" alignItems="center">
            <span>Show past</span>
            <Switch value={past} onChange={() => setPast(!past)} />
          </Stack>
        }
      >
        {listed.length === 0 ? (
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
              {listed.map((x) => (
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
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="pen"
                        aria-label="Edit period"
                        onClick={() => onEdit(draftOf(config.shifts, x))}
                      />
                    )}{' '}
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
