import React, { useState } from 'react';
import { config as grafana, getBackendSrv } from '@grafana/runtime';
import { Alert, Badge, Combobox, Input, Pagination } from '@grafana/ui';
import { inTeams } from '../../teams';
import { api, errorText } from '../../api';
import { Panel } from '../../components/ui';
import { catalog, choiceFor, setRule } from '../../rules';
import { Activations, AlertRule, Config, full } from '../../types';
import { LoadError, useLoad } from '../shared';

interface RulesResponse {
  data?: { groups?: Array<{ rules?: Array<{ name: string; type?: string; labels?: Record<string, string> }> }> };
}

const PAGE = 25;
const loadSeen = () => api.get<Activations>('/activations?days=90');
const loadConfig = () => api.get<Config>('/config').then(full);
// The viewer's own session lists only the alert rules they may see.
const loadGrafana = () =>
  getBackendSrv()
    .get<RulesResponse>('/api/prometheus/grafana/api/v1/rules', undefined, undefined, { showErrorAlert: false })
    .then((r) => (r.data?.groups ?? []).flatMap((g) => g.rules ?? []).filter((x) => x.type !== 'recording'));

/** Every alert, with one choice each: who is called, or nobody. */
export default function Alerts({ selected }: { selected: string[] }) {
  const seen = useLoad(loadSeen, 30000);
  const rulesOfGrafana = useLoad(loadGrafana);
  const settings = useLoad(loadConfig);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [failure, setFailure] = useState('');
  const canEdit = grafana.bootData.user.orgRole !== 'Viewer';
  const config = settings.data;

  const save = async (rules: AlertRule[]) => {
    try {
      await api.saveConfig({ ...config!, rules });
      setFailure('');
    } catch (e) {
      setFailure(errorText(e));
    }
    await settings.reload();
  };

  const options = [
    { value: 'default', label: 'Default' },
    { value: 'mute', label: 'Do not call' },
    { value: 'call', label: 'Call the team of its label' },
    ...(config?.teams ?? []).map((t) => ({ value: `team:${t.name}`, label: `Call team ${t.name}` })),
  ];
  const catchAll = config ? choiceFor(config.rules, '') : 'default';
  const list = catalog(seen.data?.alerts ?? [], rulesOfGrafana.data ?? []).filter((a) => {
    // An alert belongs to the team it is routed to, or else to its label.
    const own = config ? choiceFor(config.rules, a.alert) : 'default';
    const team = own.startsWith('team:') ? own.slice(5) : a.team;
    return inTeams(selected, team) && `${a.alert} ${a.team} ${a.severity}`.toLowerCase().includes(search.toLowerCase());
  });

  /** What happens to an alert today. */
  const outcome = (alert: string, team: string) => {
    const own = config ? choiceFor(config.rules, alert) : 'default';
    const choice = own === 'default' ? catchAll : own;
    if (choice === 'mute') {
      return <Badge color="orange" text="Does not call" />;
    }
    const target = choice.startsWith('team:') ? choice.slice(5) : team;
    return config?.teams.some((t) => t.name === target && t.members.length) ? (
      <Badge color="green" text={`Calls ${target}`} />
    ) : (
      <Badge color="red" text="Nobody to call" />
    );
  };

  return (
    <>
      <LoadError error={seen.error || settings.error} />
      {failure && <Alert title={failure} severity="error" />}
      {rulesOfGrafana.error && (
        <Alert
          title="Could not list the Grafana alert rules: only alerts that already arrived are shown"
          severity="info"
        />
      )}
      <Panel title="Default for alerts without their own choice">
        <Combobox
          width={48}
          disabled={!canEdit || !config}
          options={[
            { value: 'default', label: 'Call the team of its label' },
            { value: 'mute', label: 'Do not call (only the chosen ones call)' },
          ]}
          value={catchAll === 'mute' ? 'mute' : 'default'}
          onChange={(o) => save(setRule(config!.rules, '', o.value))}
        />
      </Panel>
      <Panel
        title={`Alerts (${list.length})`}
        extra={
          <Input
            width={32}
            placeholder="Find alert, team or severity"
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setPage(1);
            }}
          />
        }
      >
        {/* The choice stays visible however long the alert names are. */}
        <table className="filter-table" style={{ tableLayout: 'fixed', width: '100%' }}>
          <thead>
            <tr>
              <th>Alert</th>
              <th style={{ width: 170 }}>Received (90 days)</th>
              <th style={{ width: 140 }}>Today</th>
              <th style={{ width: 290 }}>When it fires</th>
            </tr>
          </thead>
          <tbody>
            {list.slice((page - 1) * PAGE, page * PAGE).map((a) => (
              <tr key={`${a.alert}|${a.team}`}>
                <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                  <strong>{a.alert}</strong>
                  <div style={{ opacity: 0.65, fontSize: 12 }}>
                    {[a.team && `team: ${a.team}`, a.severity].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td style={{ whiteSpace: 'normal' }}>
                  {a.count || 'never'}
                  <div style={{ opacity: 0.65, fontSize: 12 }}>{a.lastAt && new Date(a.lastAt).toLocaleString()}</div>
                </td>
                <td>{outcome(a.alert, a.team)}</td>
                <td>
                  <Combobox
                    width={34}
                    disabled={!canEdit || !config}
                    options={options}
                    value={config ? choiceFor(config.rules, a.alert) : 'default'}
                    onChange={(o) => save(setRule(config!.rules, a.alert, o.value))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length > PAGE && (
          <Pagination currentPage={page} numberOfPages={Math.ceil(list.length / PAGE)} onNavigate={setPage} />
        )}
        <small>
          A choice applies to every alert with that name, from the next time it arrives. Only alerts that Grafana sends
          to the KeninDuty contact point can call: see Sources.
        </small>
      </Panel>
    </>
  );
}
