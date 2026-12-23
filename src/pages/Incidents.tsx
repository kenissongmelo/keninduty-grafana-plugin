import React, { useCallback, useMemo, useState } from 'react';
import { PluginPage } from '@grafana/runtime';
import {
  Alert,
  Badge,
  BadgeColor,
  Button,
  Combobox,
  EmptyState,
  Input,
  LinkButton,
  Pagination,
  Stack,
  Tab,
  TabsBar,
} from '@grafana/ui';
import { TeamFilter, useTeamFilter } from '../components/TeamFilter';
import { countCalls, describeCall } from '../calls';
import { inTeams } from '../teams';
import { api, PLUGIN_ID } from '../api';
import { Hero } from '../components/Hero';
import { OnCallCards } from '../components/OnCallCards';
import { DayBars, Grid, Panel, Stat } from '../components/ui';
import { Filters, NO_FILTERS, queryString, toCsv } from '../history';
import { History, Status } from '../types';
import Alerts from './alerts/Alerts';
import CallOuts from './alerts/CallOuts';
import { LoadError, useLoad } from './shared';

const STATES: Record<string, { label: string; color: BadgeColor; icon: 'clock-nine' | 'bell' | 'check' | 'times' }> = {
  pending: { label: 'Waiting', color: 'orange', icon: 'clock-nine' },
  calling: { label: 'Calling', color: 'blue', icon: 'bell' },
  delivered: { label: 'Call done', color: 'blue', icon: 'check' },
  acked: { label: 'Acknowledged', color: 'green', icon: 'check' },
  resolved: { label: 'Resolved', color: 'green', icon: 'check' },
  failed: { label: 'Failed', color: 'red', icon: 'times' },
  no_route: { label: 'No route', color: 'red', icon: 'times' },
  muted: { label: 'Not calling', color: 'purple', icon: 'times' },
};

const PAGE_SIZE = 25;
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const PERIODS = [
  { value: 1, label: 'Today' },
  { value: 7, label: 'Last 7 days' },
  { value: 14, label: 'Last 14 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
];
const all = (label: string, values: string[] = []) => [
  { value: '', label },
  ...values.map((v) => ({ value: v, label: v })),
];
const loadStatus = () => api.get<Status>('/status');
const loadOnCall = () => api.get<Array<{ team: string; chain: string[] }>>('/oncall');
const to = (page: string) => `/a/${PLUGIN_ID}/${page}`;

export default function Incidents() {
  const [others, setFilters] = useState<Filters>(NO_FILTERS);
  const [selected, setSelected] = useTeamFilter();
  const filters = useMemo(() => ({ ...others, teams: selected }), [others, selected]);
  const [page, setPage] = useState(1);
  const load = useCallback(
    () => api.get<History>(`/incidents?${queryString(filters, page, PAGE_SIZE, TZ)}`),
    [filters, page]
  );
  const { data, error, reload } = useLoad(load, 10000);
  const status = useLoad(loadStatus);
  const onCall = useLoad(loadOnCall, 30000);
  const [open, setOpen] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [tab, setTab] = useState<'history' | 'alerts' | 'calls'>('history');

  const ack = (id: string) => api.post(`/incidents/${id}/ack`).then(reload);
  const filter = (patch: Partial<Filters>) => {
    setFilters({ ...others, ...patch });
    setPage(1);
  };
  const follow = (teams: string[]) => {
    setSelected(teams);
    setPage(1);
  };
  const download = async () => {
    const full = await api.get<History>(`/incidents?${queryString(filters, 1, 5000, TZ)}`);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([toCsv(full.items)], { type: 'text/csv' }));
    link.download = 'keninduty-incidents.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const shown = data?.items ?? [];
  const stats = data?.stats;
  const filtered = queryString(others, 1, 1, '') !== queryString(NO_FILTERS, 1, 1, '');
  const teams = (onCall.data ?? []).filter(
    (t) =>
      inTeams(selected, t.team) && `${t.team} ${t.chain.join(' ')}`.toLowerCase().includes(teamSearch.toLowerCase())
  );
  const allTeams = [...new Set([...(onCall.data ?? []).map((t) => t.team), ...(data?.teams ?? [])])].filter(Boolean);

  return (
    <PluginPage>
      <Hero open={stats?.open} dryRun={status.data?.dryRun}>
        <Stack direction="row">
          <LinkButton variant="secondary" icon="users-alt" href={to('oncall')}>
            Schedules
          </LinkButton>
          <LinkButton variant="secondary" icon="cog" href={`/plugins/${PLUGIN_ID}`}>
            Configure
          </LinkButton>
        </Stack>
      </Hero>
      <TabsBar>
        <Tab label="Overview" active={tab === 'history'} onChangeTab={() => setTab('history')} />
        <Tab label="Alerts and routing" active={tab === 'alerts'} onChangeTab={() => setTab('alerts')} />
        <Tab label="Call-outs" active={tab === 'calls'} onChangeTab={() => setTab('calls')} />
      </TabsBar>
      <div style={{ margin: '12px 0' }}>
        <TeamFilter teams={allTeams} selected={selected} onChange={follow} />
      </div>
      {tab === 'alerts' && <Alerts selected={selected} />}
      {tab === 'calls' && <CallOuts selected={selected} />}
      <div hidden={tab !== 'history'}>
        <LoadError error={error} />
        {status.data && !status.data.dryRun && !status.data.twilioConfigured && (
          <Alert title="Twilio is not configured, calls will fail" severity="error" />
        )}
        <Panel>
          <Stack direction="row" wrap="wrap" alignItems="center">
            <Combobox width={18} options={PERIODS} value={filters.days} onChange={(o) => filter({ days: o.value })} />

            <Combobox
              width={20}
              options={[
                { label: 'All states', value: '' },
                ...Object.entries(STATES).map(([value, s]) => ({ value, label: s.label })),
              ]}
              value={filters.state}
              onChange={(o) => filter({ state: o.value })}
            />
            <Combobox
              width={22}
              options={all('All severities', data?.severities)}
              value={filters.severity}
              onChange={(o) => filter({ severity: o.value })}
            />
            <Combobox
              width={20}
              options={all('All sources', data?.sources)}
              value={filters.source}
              onChange={(o) => filter({ source: o.value })}
            />
            <Input
              width={32}
              prefix="⌕"
              placeholder="Search alert, team or detail"
              value={filters.q}
              onChange={(e) => filter({ q: e.currentTarget.value })}
            />
            {filtered && (
              <Button variant="secondary" icon="times" onClick={() => filter(NO_FILTERS)}>
                Clear
              </Button>
            )}
          </Stack>
        </Panel>
        <Grid>
          <Stat label="Open" icon="exclamation-triangle" accent="orange" value={stats?.open ?? '–'} />
          <Stat label="Picked up" icon="check" accent="green" value={stats?.answered ?? '–'} />
          <Stat label="Failed or unrouted" icon="times" accent="red" value={stats?.problems ?? '–'} />
          <Stat
            label="Time to answer"
            icon="clock-nine"
            accent="purple"
            value={stats?.secondsToAnswer ? `${stats.secondsToAnswer}s` : '–'}
          />
        </Grid>
        <Grid min={360}>
          <Panel title="Incidents per day">
            {!!data?.perDay.length && (
              <DayBars days={data.perDay.map((d) => ({ date: new Date(`${d.day}T00:00:00`), count: d.count }))} />
            )}
          </Panel>
          <Panel
            title={`On call now (${teams.length})`}
            extra={
              <Stack direction="row">
                <Input
                  width={20}
                  placeholder="Find team or person"
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.currentTarget.value)}
                />
                <LinkButton size="md" variant="secondary" href={to('teams')}>
                  Manage
                </LinkButton>
              </Stack>
            }
          >
            {teams.length ? (
              <>
                <OnCallCards teams={teams.slice(0, 12)} />
                {teams.length > 12 && <p>{teams.length - 12} more. Filter the teams above to see them.</p>}
              </>
            ) : (
              <p>{teamSearch ? 'No match' : 'No teams yet. Add people and a team to start routing alerts.'}</p>
            )}
          </Panel>
        </Grid>
        <Panel
          title={`History (${data?.total ?? 0})`}
          extra={
            <Button size="sm" variant="secondary" icon="download-alt" onClick={download} disabled={!data?.total}>
              Export CSV
            </Button>
          }
        >
          {data && shown.length === 0 && (
            <EmptyState variant="completed" message={filtered ? 'Nothing matches these filters' : 'No incidents yet'}>
              {!filtered && (
                <LinkButton variant="secondary" href={to('sources')}>
                  Connect Grafana Alerting
                </LinkButton>
              )}
            </EmptyState>
          )}
          {shown.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table className="filter-table">
                <thead>
                  <tr>
                    <th>State</th>
                    <th>Call</th>
                    <th>Alert</th>
                    <th>Team</th>
                    <th>When</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((i) => {
                    const s = STATES[i.state] ?? STATES.pending;
                    return (
                      <React.Fragment key={i.id}>
                        <tr>
                          <td>
                            <Badge text={s.label} color={s.color} icon={s.icon} />
                          </td>
                          <td>
                            <strong>{countCalls(i.calls ?? [])}</strong>
                            {i.calls?.map((c, n) => {
                              const look = describeCall(c.result, !!status.data?.pressOne);
                              return (
                                <div key={n} style={{ marginTop: 4, whiteSpace: 'nowrap' }}>
                                  <Badge text={look.text} color={look.color} icon={look.icon} />
                                  <div style={{ opacity: 0.65, fontSize: 12 }}>
                                    {c.person} · {new Date(c.at).toLocaleTimeString()}
                                  </div>
                                </div>
                              );
                            })}
                          </td>
                          <td>
                            <strong>{i.alerts.map((a) => a.name).join(', ')}</strong>
                            <div style={{ opacity: 0.65, fontSize: 12 }}>{i.alerts[0]?.summary}</div>
                            {i.reason && <div style={{ fontSize: 12 }}>{i.reason}</div>}
                          </td>
                          <td>{i.team || '(no team label)'}</td>
                          <td>{new Date(i.createdAt).toLocaleString()}</td>
                          <td>
                            <Stack direction="row" justifyContent="flex-end">
                              <Button size="sm" variant="secondary" onClick={() => setOpen(open === i.id ? '' : i.id)}>
                                Timeline
                              </Button>
                              {i.state !== 'acked' && i.state !== 'resolved' && (
                                <Button size="sm" onClick={() => ack(i.id)}>
                                  Acknowledge
                                </Button>
                              )}
                            </Stack>
                          </td>
                        </tr>
                        {open === i.id && (
                          <tr>
                            <td colSpan={6}>
                              {i.alerts.map((a, n) => a.summary && <p key={n}>{a.summary}</p>)}
                              {i.events.map((e, n) => (
                                <div key={n}>
                                  {new Date(e.at).toLocaleTimeString()} · {e.text}
                                </div>
                              ))}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {(data?.total ?? 0) > PAGE_SIZE && (
            <Pagination
              currentPage={page}
              numberOfPages={Math.ceil((data?.total ?? 0) / PAGE_SIZE)}
              onNavigate={setPage}
            />
          )}
        </Panel>
      </div>
    </PluginPage>
  );
}
