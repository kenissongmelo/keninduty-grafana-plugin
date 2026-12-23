import React, { useState } from 'react';
import { PluginPage } from '@grafana/runtime';
import { EmptyState, Input } from '@grafana/ui';
import { Panel } from '../components/ui';
import { api } from '../api';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Array<{ team: string; chain: string[] }>>('/oncall');

export default function OnCall() {
  const { data, error } = useLoad(load, 30000);
  const [search, setSearch] = useState('');
  const shown = (data ?? []).filter((t) =>
    `${t.team} ${t.chain.join(' ')}`.toLowerCase().includes(search.toLowerCase())
  );
  return (
    <PluginPage>
      <LoadError error={error} />
      {data?.length === 0 && <EmptyState variant="call-to-action" message="Add a team in Teams & people" />}
      {!!data?.length && (
        <Panel
          title={`${shown.length} of ${data.length} teams`}
          extra={
            <Input
              width={32}
              placeholder="Find team or person"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
          }
        >
          <table className="filter-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>On call now</th>
                <th>Escalation order</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.team}>
                  <td>{t.team}</td>
                  <td>{t.chain[0] ?? 'nobody'}</td>
                  <td>{t.chain.join(' → ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </PluginPage>
  );
}
