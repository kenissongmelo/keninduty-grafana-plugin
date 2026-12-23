import React, { useState } from 'react';
import { config as grafana, PluginPage } from '@grafana/runtime';
import { Alert, EmptyState, Input, LinkButton, Stack, Tab, TabsBar } from '@grafana/ui';
import { TeamFilter, useTeamFilter } from '../components/TeamFilter';
import { findTeams, inTeams } from '../teams';
import { api, errorText, PLUGIN_ID } from '../api';
import { draftAt, Draft } from '../periods';
import { Config, full, FullConfig, Shift } from '../types';
import Calendar from './oncall/Calendar';
import Day from './oncall/Day';
import PeriodEditor from './oncall/PeriodEditor';
import Periods from './oncall/Periods';
import { EditSlot } from './oncall/schedules';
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
  const [editing, setEditing] = useState<Draft | null>(null);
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

  const savePeriods = (shifts: Shift[]) => save({ ...data!, shifts });
  const editSlot: EditSlot | undefined =
    canEdit && data ? (team, day, x) => setEditing(draftAt(data.shifts, team, day, x.from, x.to, x.source)) : undefined;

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
          {tab !== 'sheets' && names.length > 0 && (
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
          {tab === 'day' && found.length > 0 && <Day teams={found} version={data.version} onEdit={editSlot} />}
          {tab === 'week' && found.length > 0 && <Week teams={found} version={data.version} onEdit={editSlot} />}
          {tab === 'calendar' && found.length > 0 && (
            <Calendar teams={found} version={data.version} onEdit={editSlot} />
          )}
          {tab === 'periods' && (
            <Periods
              config={data}
              shown={(team) => !team || (inTeams(selected, team) && (!search || found.includes(team)))}
              canEdit={canEdit}
              save={savePeriods}
              onEdit={setEditing}
            />
          )}
          {editing && (
            <PeriodEditor config={data} initial={editing} save={savePeriods} onClose={() => setEditing(null)} />
          )}
          {canEdit && (tab === 'day' || tab === 'week' || tab === 'calendar') && (
            <p>Click a time to change who is on call.</p>
          )}
          {tab === 'sheets' && <Sheets config={data} save={save} />}
        </>
      )}
    </PluginPage>
  );
}
