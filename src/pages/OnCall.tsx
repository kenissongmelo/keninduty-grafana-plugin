import React, { useState } from 'react';
import { config as grafana, PluginPage } from '@grafana/runtime';
import { Alert, EmptyState, Input, LinkButton, Stack, Tab, TabsBar } from '@grafana/ui';
import { TeamFilter, useTeamFilter } from '../components/TeamFilter';
import { findTeams, inTeams } from '../teams';
import { api, errorText, PLUGIN_ID } from '../api';
import { Config, full, FullConfig } from '../types';
import Calendar from './oncall/Calendar';
import Day from './oncall/Day';
import Periods from './oncall/Periods';
import Sheets from './oncall/Sheets';
import Week from './oncall/Week';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Config>('/config').then(full);

export default function OnCall() {
  const { data, error, reload } = useLoad(load);
  const [tab, setTab] = useState<'day' | 'week' | 'calendar' | 'periods' | 'sheets'>('day');
  const [failure, setFailure] = useState('');
  const [selected, setSelected] = useTeamFilter();
  const [search, setSearch] = useState('');
  // The server enforces permissions; this only hides what would be refused.
  const canEdit = grafana.bootData.user.orgRole !== 'Viewer';

  const save = async (next: FullConfig) => {
    try {
      await api.saveConfig(next);
      setFailure('');
      await reload();
      return true;
    } catch (e) {
      setFailure(errorText(e));
      await reload();
      return false;
    }
  };

  const names = data?.teams.map((t) => t.name) ?? [];
  const members = Object.fromEntries(
    (data?.teams ?? []).map((t) => [t.name, t.members.map((id) => data?.people.find((p) => p.id === id)?.name ?? id)])
  );
  const found = findTeams(members, selected, search);

  return (
    <PluginPage>
      <LoadError error={error} />
      {failure && <Alert title={failure} severity="error" />}
      {data?.teams.length === 0 && (
        <EmptyState variant="call-to-action" message="Create a team to start a schedule">
          <LinkButton href={`/a/${PLUGIN_ID}/teams`}>Teams &amp; people</LinkButton>
        </EmptyState>
      )}
      {data && (
        <>
          <TabsBar>
            <Tab label="Hour by hour" active={tab === 'day'} onChangeTab={() => setTab('day')} />
            <Tab label="Week" active={tab === 'week'} onChangeTab={() => setTab('week')} />
            <Tab label="Calendar by hour" active={tab === 'calendar'} onChangeTab={() => setTab('calendar')} />
            <Tab
              label="Stand-by and absences"
              counter={data.shifts.length}
              active={tab === 'periods'}
              onChangeTab={() => setTab('periods')}
            />
            {canEdit && <Tab label="Import / export" active={tab === 'sheets'} onChangeTab={() => setTab('sheets')} />}
          </TabsBar>
          {tab !== 'sheets' && names.length > 1 && (
            <Stack direction="row" wrap="wrap">
              <TeamFilter teams={names} selected={selected} onChange={setSelected} />
              <Input
                width={32}
                placeholder="Find team or person"
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
              />
            </Stack>
          )}
          {names.length > 0 && found.length === 0 && tab !== 'periods' && tab !== 'sheets' && <p>No team matches.</p>}
          {tab === 'day' && found.length > 0 && <Day teams={found} />}
          {tab === 'week' && found.length > 0 && <Week teams={found} />}
          {tab === 'calendar' && found.length > 0 && <Calendar teams={found} version={data.version} />}
          {tab === 'periods' && (
            <Periods
              config={data}
              shown={(team) => !team || (inTeams(selected, team) && (!search || found.includes(team)))}
              canEdit={canEdit}
              save={(shifts) => save({ ...data, shifts })}
            />
          )}
          {tab === 'sheets' && <Sheets config={data} save={save} />}
        </>
      )}
    </PluginPage>
  );
}
