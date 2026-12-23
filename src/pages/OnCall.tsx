import React from 'react';
import { PluginPage } from '@grafana/runtime';
import { EmptyState } from '@grafana/ui';
import { api } from '../api';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Array<{ team: string; chain: string[] }>>('/oncall');

export default function OnCall() {
  const { data, error } = useLoad(load, 30000);
  return (
    <PluginPage>
      <LoadError error={error} />
      {data?.length === 0 && <EmptyState variant="call-to-action" message="Add a team in Teams & people" />}
      {!!data?.length && (
        <table className="filter-table">
          <thead>
            <tr>
              <th>Team</th>
              <th>On call now</th>
              <th>Escalation order</th>
            </tr>
          </thead>
          <tbody>
            {data.map((t) => (
              <tr key={t.team}>
                <td>{t.team}</td>
                <td>{t.chain[0] ?? 'nobody'}</td>
                <td>{t.chain.join(' → ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PluginPage>
  );
}
