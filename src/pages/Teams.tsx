import React, { useState } from 'react';
import { PluginPage } from '@grafana/runtime';
import { Alert, Button, Combobox, Field, FieldSet, Input, MultiCombobox, Stack } from '@grafana/ui';
import { api, errorText } from '../api';
import { Config, LANGUAGES, Person, Team } from '../types';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Config>('/config');
const newId = () => Math.random().toString(36).slice(2, 10);

export default function Teams() {
  const { data, error } = useLoad(load);
  return (
    <PluginPage>
      <LoadError error={error} />
      {data && <Editor initial={data} />}
    </PluginPage>
  );
}

function Editor({ initial }: { initial: Config }) {
  const [people, setPeople] = useState<Person[]>(initial.people ?? []);
  const [teams, setTeams] = useState<Team[]>(initial.teams ?? []);
  const [version, setVersion] = useState(initial.version ?? 0);
  const [message, setMessage] = useState<{ text: string; severity: 'success' | 'error' }>();

  const run = async (action: () => Promise<string>) => {
    try {
      setMessage({ text: await action(), severity: 'success' });
    } catch (e) {
      setMessage({ text: errorText(e), severity: 'error' });
    }
  };
  const save = () =>
    run(async () => {
      const saved = await api.saveConfig({ version, people, teams });
      setPeople(saved.people ?? []);
      setVersion(saved.version);
      return 'Saved';
    });
  const testCall = (personId: string) =>
    run(async () => (await api.post<{ result: string }>('/test-call', { personId })).result);

  const person = (i: number, patch: Partial<Person>) =>
    setPeople(people.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const team = (i: number, patch: Partial<Team>) => setTeams(teams.map((t, n) => (n === i ? { ...t, ...patch } : t)));

  return (
    <>
      {message && <Alert title={message.text} severity={message.severity} />}
      <FieldSet label="People">
        {people.map((p, i) => (
          <Stack key={p.id} direction="row" alignItems="flex-end">
            <Field label="Name">
              <Input value={p.name} onChange={(e) => person(i, { name: e.currentTarget.value })} />
            </Field>
            <Field label="Phone" description="+5511999999999">
              <Input value={p.phone} onChange={(e) => person(i, { phone: e.currentTarget.value })} />
            </Field>
            <Field label="Call language">
              <Combobox
                width={16}
                options={LANGUAGES.map((l) => ({ label: l, value: l }))}
                value={p.language || null}
                onChange={(o) => person(i, { language: o.value })}
              />
            </Field>
            <Field label="">
              <Stack direction="row">
                <Button variant="secondary" onClick={() => testCall(p.id)} tooltip="Save before testing">
                  Test call
                </Button>
                <Button
                  variant="destructive"
                  icon="trash-alt"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => {
                    setPeople(people.filter((_, n) => n !== i));
                    setTeams(teams.map((t) => ({ ...t, members: t.members.filter((m) => m !== p.id) })));
                  }}
                />
              </Stack>
            </Field>
          </Stack>
        ))}
        <Button
          variant="secondary"
          icon="plus"
          onClick={() => setPeople([...people, { id: newId(), name: '', phone: '', language: 'pt-BR' }])}
        >
          Add person
        </Button>
      </FieldSet>

      <FieldSet label="Teams">
        {teams.map((t, i) => (
          <Stack key={i} direction="row" alignItems="flex-end" wrap="wrap">
            <Field label="Team" description='Matches the "team" alert label'>
              <Input value={t.name} onChange={(e) => team(i, { name: e.currentTarget.value })} />
            </Field>
            <Field label="Members, in escalation order">
              <MultiCombobox
                width={40}
                options={people.map((p) => ({ label: p.name || p.id, value: p.id }))}
                value={t.members}
                onChange={(o) => team(i, { members: o.map((v) => v.value) })}
              />
            </Field>
            <Field label="Rotation (hours)" description="0 = no rotation">
              <Input
                type="number"
                width={14}
                value={t.rotationHours}
                onChange={(e) => team(i, { rotationHours: Number(e.currentTarget.value) })}
              />
            </Field>
            <Field label="Max calls" description="0 = one per member">
              <Input
                type="number"
                width={14}
                value={t.maxAttempts}
                onChange={(e) => team(i, { maxAttempts: Number(e.currentTarget.value) })}
              />
            </Field>
            <Field label="Retry after (s)">
              <Input
                type="number"
                width={14}
                value={t.retrySeconds}
                onChange={(e) => team(i, { retrySeconds: Number(e.currentTarget.value) })}
              />
            </Field>
            <Field label="">
              <Button
                variant="destructive"
                icon="trash-alt"
                aria-label={`Remove team ${t.name}`}
                onClick={() => setTeams(teams.filter((_, n) => n !== i))}
              />
            </Field>
          </Stack>
        ))}
        <Button
          variant="secondary"
          icon="plus"
          onClick={() =>
            setTeams([
              ...teams,
              {
                name: '',
                members: [],
                rotationHours: 168,
                rotationStart: new Date().toISOString(),
                maxAttempts: 0,
                retrySeconds: 30,
              },
            ])
          }
        >
          Add team
        </Button>
      </FieldSet>
      <Button onClick={save}>Save</Button>
    </>
  );
}
