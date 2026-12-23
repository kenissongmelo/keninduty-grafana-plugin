import React, { useState } from 'react';
import { PluginPage } from '@grafana/runtime';
import { Alert, Badge, BadgeColor, Button, EmptyState } from '@grafana/ui';
import { api } from '../api';
import { Incident, Status } from '../types';
import { LoadError, useLoad } from './shared';

const COLORS: Record<string, BadgeColor> = {
  pending: 'orange',
  calling: 'blue',
  delivered: 'green',
  acked: 'green',
  resolved: 'green',
  failed: 'red',
  no_route: 'red',
};

const loadIncidents = () => api.get<Incident[]>('/incidents');
const loadStatus = () => api.get<Status>('/status');

export default function Incidents() {
  const { data, error, reload } = useLoad(loadIncidents, 5000);
  const status = useLoad(loadStatus);
  const [open, setOpen] = useState('');

  const ack = (id: string) => api.post(`/incidents/${id}/ack`).then(reload);

  return (
    <PluginPage>
      <LoadError error={error} />
      {status.data?.dryRun && (
        <Alert title="Dry run is on: no phone calls are placed" severity="warning">
          Turn it off in the plugin configuration after testing.
        </Alert>
      )}
      {status.data && !status.data.dryRun && !status.data.twilioConfigured && (
        <Alert title="Twilio is not configured, calls will fail" severity="error" />
      )}
      {data?.length === 0 && <EmptyState variant="completed" message="No incidents yet" />}
      {!!data?.length && (
        <table className="filter-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Team</th>
              <th>Alerts</th>
              <th>State</th>
              <th>Details</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((i) => (
              <React.Fragment key={i.id}>
                <tr>
                  <td>{new Date(i.createdAt).toLocaleString()}</td>
                  <td>{i.team || '(no team label)'}</td>
                  <td>{i.alerts.map((a) => a.name).join(', ')}</td>
                  <td>
                    <Badge text={i.state} color={COLORS[i.state] ?? 'blue'} />
                  </td>
                  <td>{i.reason}</td>
                  <td>
                    <Button size="sm" variant="secondary" onClick={() => setOpen(open === i.id ? '' : i.id)}>
                      Timeline
                    </Button>{' '}
                    {i.state !== 'acked' && i.state !== 'resolved' && (
                      <Button size="sm" onClick={() => ack(i.id)}>
                        Acknowledge
                      </Button>
                    )}
                  </td>
                </tr>
                {open === i.id && (
                  <tr>
                    <td colSpan={6}>
                      {i.events.map((e, n) => (
                        <div key={n}>
                          {new Date(e.at).toLocaleTimeString()} {e.text}
                        </div>
                      ))}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      )}
    </PluginPage>
  );
}
