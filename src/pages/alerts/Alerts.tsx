import React, { useState } from 'react';
import { config as grafana, getBackendSrv } from '@grafana/runtime';
import { Alert, Badge, Combobox, Input, MultiCombobox, Pagination, Stack } from '@grafana/ui';
import { api, errorText } from '../../api';
import { Panel } from '../../components/ui';
import { catalog, choiceFor, setRule, teamsOf } from '../../rules';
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
  // Alerts whose teams are being picked and are not saved yet
  const [picking, setPicking] = useState<Record<string, boolean>>({});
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
    { value: 'teams', label: 'Call chosen teams' },
  ];
  const catchAll = config ? choiceFor(config.rules, '') : 'default';
  const list = catalog(seen.data?.alerts ?? [], rulesOfGrafana.data ?? []).filter((a) => {
    // An alert belongs to the team it is routed to, or else to its label.
    const own = config ? choiceFor(config.rules, a.alert) : 'default';
    const teams = teamsOf(own.startsWith('team:') ? own.slice(5) : a.team);
    return (
      (!selected.length || teams.some((t) => selected.includes(t))) &&
      `${a.alert} ${a.team} ${a.severity}`.toLowerCase().includes(search.toLowerCase())
    );
  });

  /** What happens to an alert today. */
  const outcome = (alert: string, team: string) => {
    const own = config ? choiceFor(config.rules, alert) : 'default';
    const choice = own === 'default' ? catchAll : own;
    if (choice === 'mute') {
      return <Badge color="orange" text="Does not call" />;
    }
    const teams = teamsOf(choice.startsWith('team:') ? choice.slice(5) : team);
    if (!teams.length) {
      return <Badge color="red" text="Nobody to call" />;
    }
    return (
      <Stack direction="row" wrap="wrap">
        {teams.map((name) =>
          config?.teams.some((t) => t.name === name && t.members.length) ? (
            <Badge key={name} color="green" text={`Calls ${name}`} />
          ) : (
            <Badge key={name} color="red" text={`Nobody in ${name}`} />
          )
        )}
      </Stack>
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
            {list.slice((page - 1) * PAGE, page * PAGE).map((a) => {
              const choice = config ? choiceFor(config.rules, a.alert) : 'default';
              const chosen = choice.startsWith('team:') ? teamsOf(choice.slice(5)) : [];
              const byTeams = picking[a.alert] || chosen.length > 0;
              return (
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
                      value={byTeams ? 'teams' : choice}
                      onChange={(o) => {
                        setPicking({ ...picking, [a.alert]: o.value === 'teams' });
                        if (o.value !== 'teams') {
                          save(setRule(config!.rules, a.alert, o.value));
                        }
                      }}
                    />
                    {byTeams && (
                      <MultiCombobox
                        width={34}
                        disabled={!canEdit || !config}
                        enableAllOption={false}
                        placeholder="Choose one or more teams"
                        options={(config?.teams ?? []).map((t) => ({ label: t.name, value: t.name }))}
                        value={chosen}
                        onChange={(o) => {
                          setPicking({ ...picking, [a.alert]: true });
                          const names = o.map((x) => x.value).join(',');
                          save(setRule(config!.rules, a.alert, names ? `team:${names}` : 'default'));
                        }}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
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
