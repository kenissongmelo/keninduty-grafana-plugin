import React, { useCallback, useState } from 'react';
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
import { api, PLUGIN_ID } from '../api';
import { DayBars, Grid, Panel, Stat } from '../components/ui';
import { Filters, NO_FILTERS, queryString, toCsv } from '../history';
import { History, Status } from '../types';
import Alerts from './alerts/Alerts';
import CallOuts from './alerts/CallOuts';
import { LoadError, useLoad } from './shared';

const STATES: Record<string, { label: string; color: BadgeColor; icon: 'clock-nine' | 'bell' | 'check' | 'times' }> = {
  pending: { label: 'Waiting', color: 'orange', icon: 'clock-nine' },
  calling: { label: 'Calling', color: 'blue', icon: 'bell' },
  delivered: { label: 'Answered', color: 'green', icon: 'check' },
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
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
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
    setFilters({ ...filters, ...patch });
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
  const filtered = queryString(filters, 1, 1, '') !== queryString(NO_FILTERS, 1, 1, '');
  const teams = (onCall.data ?? []).filter((t) =>
    `${t.team} ${t.chain.join(' ')}`.toLowerCase().includes(teamSearch.toLowerCase())
  );

  const mode = status.data && (
    <Stack direction="row">
      {status.data.dryRun ? (
        <Badge text="Dry run: no calls are placed" color="orange" icon="exclamation-triangle" />
      ) : (
        <Badge text="Calling is live" color="green" icon="bell" />
      )}
      <LinkButton size="sm" variant="secondary" icon="cog" href={`/plugins/${PLUGIN_ID}`}>
        Configure
      </LinkButton>
    </Stack>
  );

  return (
    <PluginPage actions={mode}>
      <TabsBar>
        <Tab label="Overview" active={tab === 'history'} onChangeTab={() => setTab('history')} />
        <Tab label="Alerts and routing" active={tab === 'alerts'} onChangeTab={() => setTab('alerts')} />
        <Tab label="Call-outs" active={tab === 'calls'} onChangeTab={() => setTab('calls')} />
      </TabsBar>
      {tab === 'alerts' && <Alerts />}
      {tab === 'calls' && <CallOuts />}
      <div hidden={tab !== 'history'}>
        <LoadError error={error} />
        {status.data && !status.data.dryRun && !status.data.twilioConfigured && (
          <Alert title="Twilio is not configured, calls will fail" severity="error" />
        )}
        <Panel>
          <Stack direction="row" wrap="wrap" alignItems="center">
            <Combobox width={18} options={PERIODS} value={filters.days} onChange={(o) => filter({ days: o.value })} />
            <Combobox
              width={22}
              options={all('All teams', data?.teams)}
              value={filters.team}
              onChange={(o) => filter({ team: o.value })}
            />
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
          <Stat label="Open" value={stats?.open ?? '–'} />
          <Stat label="Answered" value={stats?.answered ?? '–'} />
          <Stat label="Failed or unrouted" value={stats?.problems ?? '–'} />
          <Stat label="Average time to answer" value={stats?.secondsToAnswer ? `${stats.secondsToAnswer}s` : '–'} />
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
              <div style={{ maxHeight: 150, overflow: 'auto' }}>
                <table className="filter-table">
                  <tbody>
                    {teams.map((t) => (
                      <tr key={t.team}>
                        <td>{t.team}</td>
                        <td>
                          <strong>{t.chain[0] ?? 'nobody'}</strong>
                        </td>
                        <td>{t.chain.slice(1).join(' → ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            <table className="filter-table">
              <thead>
                <tr>
                  <th>State</th>
                  <th>Alert</th>
                  <th>Team</th>
                  <th>When</th>
                  <th>Details</th>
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
                        <td>{i.alerts.map((a) => a.name).join(', ')}</td>
                        <td>{i.team || '(no team label)'}</td>
                        <td>{new Date(i.createdAt).toLocaleString()}</td>
                        <td>{i.reason}</td>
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
