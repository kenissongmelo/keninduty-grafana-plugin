import React, { useState } from 'react';
import { PluginPage } from '@grafana/runtime';
import { Alert, Button, Combobox, Field, Input, MultiCombobox, Stack, Tab, TabsBar, Pagination } from '@grafana/ui';
import { api, errorText } from '../api';
import { Panel } from '../components/ui';
import { findPeople, pageOf } from '../teams';
import { Config, LANGUAGES, Person, Team } from '../types';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Config>('/config');
/** An instant as the value of a datetime-local input. */
const toLocal = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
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
  const [tab, setTab] = useState<'teams' | 'people'>('teams');
  const [personSearch, setPersonSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [teamPage, setTeamPage] = useState(1);
  const [personPage, setPersonPage] = useState(1);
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

  // An unnamed team is one being typed: it stays visible.
  const paged = pageOf(
    teams
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !t.name || t.name.toLowerCase().includes(teamSearch.toLowerCase())),
    teamPage,
    10
  );

  const listed = pageOf(findPeople(people, teams, personSearch), personPage, 10);

  return (
    <>
      <p>
        Save before using Test call. Phones are shown masked. Alerts are routed by their &quot;team&quot; label.
        Renaming or removing a team or person also removes their scheduled periods.
      </p>
      {message && <Alert title={message.text} severity={message.severity} />}
      <TabsBar>
        <Tab label="Teams" counter={teams.length} active={tab === 'teams'} onChangeTab={() => setTab('teams')} />
        <Tab label="People" counter={people.length} active={tab === 'people'} onChangeTab={() => setTab('people')} />
      </TabsBar>
      <div hidden={tab !== 'people'}>
        <Panel
          title={`People (${people.length})`}
          extra={
            <Input
              width={32}
              placeholder="Find by person or team"
              value={personSearch}
              onChange={(e) => {
                setPersonSearch(e.currentTarget.value);
                setPersonPage(1);
              }}
            />
          }
        >
          {listed.items.map(({ person: p, index: i, teams: of }) => (
            <div key={p.id}>
              <Stack direction="row" alignItems="flex-end">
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
                <Field label="Teams">
                  <Input readOnly width={28} value={of.join(', ') || 'no team'} title={of.join(', ')} />
                </Field>
                <Field label="">
                  <Stack direction="row">
                    <Button variant="secondary" icon="bell" onClick={() => testCall(p.id)}>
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
            </div>
          ))}
          {listed.pages > 1 && (
            <Pagination currentPage={listed.page} numberOfPages={listed.pages} onNavigate={setPersonPage} />
          )}
          <Button
            variant="secondary"
            icon="plus"
            onClick={() => {
              setPersonSearch('');
              setPersonPage(Number.MAX_SAFE_INTEGER);
              setPeople([...people, { id: newId(), name: '', phone: '', language: 'pt-BR' }]);
            }}
          >
            Add person
          </Button>
        </Panel>
      </div>
      <div hidden={tab !== 'teams'}>
        <Panel
          title={`Teams and on-call rotations (${teams.length})`}
          extra={
            <Input
              width={32}
              placeholder="Find a team"
              value={teamSearch}
              onChange={(e) => {
                setTeamSearch(e.currentTarget.value);
                setTeamPage(1);
              }}
            />
          }
        >
          {paged.items.map(({ t, i }) => (
            <div key={i}>
              <Stack direction="row" alignItems="flex-end" wrap="wrap">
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
                {t.rotationHours > 0 && (
                  <Field label="First handover" description="Turns change from this moment">
                    <Input
                      type="datetime-local"
                      value={toLocal(t.rotationStart)}
                      onChange={(e) =>
                        e.currentTarget.value &&
                        team(i, { rotationStart: new Date(e.currentTarget.value).toISOString() })
                      }
                    />
                  </Field>
                )}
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
            </div>
          ))}
          {paged.pages > 1 && (
            <Pagination currentPage={paged.page} numberOfPages={paged.pages} onNavigate={setTeamPage} />
          )}
          <Button
            variant="secondary"
            icon="plus"
            onClick={() => {
              setTeamSearch('');
              setTeamPage(Number.MAX_SAFE_INTEGER);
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
              ]);
            }}
          >
            Add team
          </Button>
        </Panel>
      </div>
      <Button onClick={save} icon="save">
        Save changes
      </Button>
    </>
  );
}
