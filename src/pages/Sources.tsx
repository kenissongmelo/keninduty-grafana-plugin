import React, { useState } from 'react';
import { config, PluginPage } from '@grafana/runtime';
import { Alert, Button, Field, FieldSet, Input } from '@grafana/ui';
import { api, errorText, PLUGIN_ID } from '../api';
import { createContactPoint, webhookUrl } from '../contactPoint';
import { Status } from '../types';
import { LoadError, useLoad } from './shared';

const loadStatus = () => api.get<Status>('/status');
const loadPayloads = () => api.get<Array<{ at: string; source: string; body: string; error?: string }>>('/payloads');

export default function Sources() {
  const status = useLoad(loadStatus);
  const payloads = useLoad(loadPayloads, 10000);
  const [url, setUrl] = useState(webhookUrl(config.appUrl));
  const [message, setMessage] = useState<{ text: string; severity: 'success' | 'error' }>();

  const create = async () => {
    try {
      await createContactPoint(url);
      setMessage({
        text: 'Contact point "KeninDuty" created. Now use it in a notification policy.',
        severity: 'success',
      });
    } catch (e) {
      setMessage({ text: errorText(e), severity: 'error' });
    }
  };

  return (
    <PluginPage>
      {message && <Alert title={message.text} severity={message.severity} />}
      <FieldSet label="Grafana Alerting">
        {status.data?.hmac && (
          <Alert title="An HMAC secret is configured" severity="warning">
            After creating the contact point, set the same secret in its HMAC signature settings, otherwise every alert
            is rejected.
          </Alert>
        )}
        <Field label="Webhook URL" description="Grafana calls this address itself">
          <Input value={url} onChange={(e) => setUrl(e.currentTarget.value)} />
        </Field>
        <Button
          onClick={create}
          disabled={!config.bootData.user.isGrafanaAdmin && config.bootData.user.orgRole !== 'Admin'}
        >
          Create contact point
        </Button>
      </FieldSet>
      <FieldSet label="External webhooks">
        <p>
          Send a POST with a JSON body and the header <code>Authorization: Bearer &lt;service account token&gt;</code>.
          Sources and field mappings are defined in the plugin configuration.
        </p>
        {status.data?.sources.map((s) => (
          <div key={s}>
            <code>{`${config.appUrl}api/plugins/${PLUGIN_ID}/resources/ingest/external/${s}`}</code>
          </div>
        ))}
      </FieldSet>
      <FieldSet label="Latest received payloads">
        <LoadError error={payloads.error} />
        {payloads.data?.map((p, i) => (
          <details key={i}>
            <summary>
              {new Date(p.at).toLocaleString()} · {p.source} {p.error && `· ${p.error}`}
            </summary>
            <pre>{p.body}</pre>
          </details>
        ))}
      </FieldSet>
    </PluginPage>
  );
}
