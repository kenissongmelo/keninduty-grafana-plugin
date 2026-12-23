import React, { useState } from 'react';
import { config as grafana, PluginPage } from '@grafana/runtime';
import { Alert, EmptyState, LinkButton, Tab, TabsBar } from '@grafana/ui';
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
          {tab === 'day' && data.teams.length > 0 && <Day teams={data.teams.map((t) => t.name)} />}
          {tab === 'week' && data.teams.length > 0 && <Week teams={data.teams.map((t) => t.name)} />}
          {tab === 'calendar' && data.teams.length > 0 && (
            <Calendar teams={data.teams.map((t) => t.name)} version={data.version} />
          )}
          {tab === 'periods' && (
            <Periods config={data} canEdit={canEdit} save={(shifts) => save({ ...data, shifts })} />
          )}
          {tab === 'sheets' && <Sheets config={data} save={save} />}
        </>
      )}
    </PluginPage>
  );
}
