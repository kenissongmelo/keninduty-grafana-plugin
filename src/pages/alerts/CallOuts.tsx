import React, { useCallback, useState } from 'react';
import { Badge, Button, Combobox, Input, Stack } from '@grafana/ui';
import { byPerson, inTeams } from '../../teams';
import { api } from '../../api';
import { Grid, Panel, Stat, Who } from '../../components/ui';
import { writeCsv } from '../../sheet';
import { Activations } from '../../types';
import { LoadError, useLoad } from '../shared';

const ANSWERED = ['answered', 'acknowledged'];

/** Who was called, when, for what and how it ended. */
export default function CallOuts({ selected }: { selected: string[] }) {
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState('');
  const load = useCallback(() => api.get<Activations>(`/activations?days=${days}`), [days]);
  const { data, error } = useLoad(load, 10000);
  const calls = (data?.calls ?? []).filter(
    (c) =>
      inTeams(selected, c.team) &&
      `${c.person} ${c.team} ${c.alert} ${c.result}`.toLowerCase().includes(search.toLowerCase())
  );

  const download = () => {
    const csv = writeCsv([
      ['when', 'person', 'team', 'alert', 'result'],
      ...calls.map((c) => [c.at, c.person, c.team, c.alert, c.result]),
    ]);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = 'keninduty-call-outs.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <LoadError error={error} />
      <Grid>
        <Stat label="Calls" icon="bell" accent="orange" value={calls.length} />
        <Stat
          label="Answered"
          icon="check"
          accent="green"
          value={calls.filter((c) => ANSWERED.includes(c.result)).length}
        />
        <Stat label="People called" icon="users-alt" accent="blue" value={new Set(calls.map((c) => c.person)).size} />
      </Grid>
      <Panel title="By person">
        <table className="filter-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Calls</th>
              <th>Answered</th>
            </tr>
          </thead>
          <tbody>
            {byPerson((data?.calls ?? []).filter((c) => inTeams(selected, c.team))).map((p) => (
              <tr key={p.person}>
                <td>
                  <Who name={p.person} />
                </td>
                <td>{p.calls}</td>
                <td>{p.answered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel
        title={`Call-outs (${calls.length})`}
        extra={
          <Stack direction="row">
            <Combobox
              width={20}
              options={[1, 7, 30, 90].map((d) => ({ value: d, label: d === 1 ? 'Last 24 hours' : `Last ${d} days` }))}
              value={days}
              onChange={(o) => setDays(o.value)}
            />
            <Input
              width={32}
              placeholder="Find person, team or alert"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
            <Button variant="secondary" icon="download-alt" onClick={download} disabled={!calls.length}>
              Export CSV
            </Button>
          </Stack>
        }
      >
        {calls.length === 0 ? (
          <p>Nobody was called in this period.</p>
        ) : (
          <table className="filter-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Person</th>
                <th>Team</th>
                <th>Alert</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {calls.slice(0, 200).map((c) => (
                <tr key={c.incident + c.at}>
                  <td>{new Date(c.at).toLocaleString()}</td>
                  <td>
                    <Who name={c.person} size={26} />
                  </td>
                  <td>{c.team}</td>
                  <td>{c.alert}</td>
                  <td>
                    <Badge
                      color={ANSWERED.includes(c.result) ? 'green' : c.result === 'simulated' ? 'blue' : 'orange'}
                      text={c.result === 'simulated' ? 'Simulated (dry run)' : c.result}
                    />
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
