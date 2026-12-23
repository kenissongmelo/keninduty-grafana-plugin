import React from 'react';
import { PluginPage } from '@grafana/runtime';
import { api } from '../api';
import { LoadError, useLoad } from './shared';

const load = () => api.get<Array<{ at: string; user: string; action: string }>>('/audit');

export default function Audit() {
  const { data, error } = useLoad(load);
  return (
    <PluginPage>
      <LoadError error={error} />
      <table className="filter-table">
        <thead>
          <tr>
            <th>When</th>
            <th>User</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {data?.map((a, i) => (
            <tr key={i}>
              <td>{new Date(a.at).toLocaleString()}</td>
              <td>{a.user}</td>
              <td>{a.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PluginPage>
  );
}
