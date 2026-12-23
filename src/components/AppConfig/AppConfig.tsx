import React, { useState } from 'react';
import { AppPluginMeta, PluginConfigPageProps } from '@grafana/data';
import {
  Alert,
  Button,
  Combobox,
  Field,
  FieldSet,
  InlineSwitch,
  Input,
  SecretInput,
  Stack,
  TextArea,
} from '@grafana/ui';
import { errorText, request } from '../../api';
import { SECRET_FIELDS, secretsToSend } from '../../settings';

type JsonData = Record<string, any>;

export interface AppConfigProps extends PluginConfigPageProps<AppPluginMeta<JsonData>> {}

const TEXT_FIELDS: Array<[string, string, string?]> = [
  ['twilioAccountSid', 'Twilio account SID'],
  ['twilioFrom', 'Twilio phone number', 'Number that places the calls'],
  ['googleVoice', 'Google voice name', 'Optional'],
  ['elevenVoiceId', 'ElevenLabs voice ID'],
  ['bucketEndpoint', 'Audio bucket endpoint', 'S3 compatible host, for google and elevenlabs'],
  ['bucketRegion', 'Audio bucket region'],
  ['bucketName', 'Audio bucket name'],
  ['ackUrl', 'Press 1 function URL', 'Optional, see the README'],
  ['syncServiceSid', 'Twilio Sync service SID', 'Required with press 1'],
];

const CHOICES: Array<[string, string, string[]]> = [
  ['defaultLanguage', 'Default call language', ['pt-BR', 'en-US', 'es-ES']],
  ['voiceProvider', 'Voice provider', ['twilio', 'google', 'elevenlabs']],
];

const AppConfig = ({ plugin }: AppConfigProps) => {
  const { enabled, pinned, jsonData = {}, secureJsonFields = {} } = plugin.meta;
  const [data, setData] = useState<JsonData>({ dryRun: true, dailyCallLimit: 50, retentionDays: 90, ...jsonData });
  const [prefixes, setPrefixes] = useState((data.allowedPrefixes ?? []).join(', '));
  const [sources, setSources] = useState(JSON.stringify(data.sources ?? [], null, 2));
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [reset, setReset] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');

  const save = async (nextEnabled: boolean) => {
    try {
      if (!nextEnabled) {
        await request(`/api/plugins/${plugin.meta.id}/resources/stop`, 'POST', {});
      }
      const next = {
        ...data,
        allowedPrefixes: prefixes
          .split(',')
          .map((p: string) => p.trim())
          .filter(Boolean),
        sources: JSON.parse(sources || '[]'),
      };
      await request(`/api/plugins/${plugin.meta.id}/settings`, 'POST', {
        enabled: nextEnabled,
        pinned: nextEnabled ? true : pinned,
        jsonData: next,
        secureJsonData: secretsToSend(secrets, reset),
      });
      // Grafana applies new settings on the next backend request.
      if (nextEnabled) {
        await request(`/api/plugins/${plugin.meta.id}/resources/status`);
      }
      window.location.reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const set = (key: string, value: unknown) => setData({ ...data, [key]: value });

  return (
    <div>
      {error && <Alert title={error} severity="error" />}
      <FieldSet label="Safety">
        <Field label="Dry run" description="Alerts are recorded without calling. Test call still rings.">
          <InlineSwitch value={data.dryRun} onChange={(e) => set('dryRun', e.currentTarget.checked)} />
        </Field>
        <Field label="Daily call limit">
          <Input
            type="number"
            width={20}
            value={data.dailyCallLimit}
            onChange={(e) => set('dailyCallLimit', Number(e.currentTarget.value))}
          />
        </Field>
        <Field label="Allowed phone prefixes" description="Comma separated, such as +55, +1. Empty allows any.">
          <Input width={40} value={prefixes} onChange={(e) => setPrefixes(e.currentTarget.value)} />
        </Field>
        <Field label="History retention (days)">
          <Input
            type="number"
            width={20}
            value={data.retentionDays}
            onChange={(e) => set('retentionDays', Number(e.currentTarget.value))}
          />
        </Field>
      </FieldSet>
      <FieldSet label="Providers">
        {CHOICES.map(([key, label, options]) => (
          <Field key={key} label={label}>
            <Combobox
              width={30}
              options={options.map((value) => ({ label: value, value }))}
              value={data[key] ?? options[0]}
              onChange={(o) => set(key, o.value)}
            />
          </Field>
        ))}
        {TEXT_FIELDS.map(([key, label, help]) => (
          <Field key={key} label={label} description={help}>
            <Input width={60} value={data[key] ?? ''} onChange={(e) => set(key, e.currentTarget.value.trim())} />
          </Field>
        ))}
      </FieldSet>
      <FieldSet label="Secrets">
        {SECRET_FIELDS.map(([key, label]) => (
          <Field key={key} label={label}>
            <SecretInput
              width={60}
              aria-label={label}
              isConfigured={Boolean(secureJsonFields?.[key]) && !reset[key]}
              value={secrets[key] ?? ''}
              onChange={(e) => setSecrets({ ...secrets, [key]: e.currentTarget.value })}
              onReset={() => setReset({ ...reset, [key]: true })}
            />
          </Field>
        ))}
      </FieldSet>
      <FieldSet label="External sources">
        <Field
          label="Sources (JSON)"
          description='[{"name":"zabbix","fields":{"team":"host.group","name":"subject","status":"state"}}]'
        >
          <TextArea rows={6} value={sources} onChange={(e) => setSources(e.currentTarget.value)} />
        </Field>
      </FieldSet>
      <Stack direction="row">
        <Button onClick={() => save(true)}>{enabled ? 'Save' : 'Save and enable'}</Button>
        {enabled && (
          <Button variant="destructive" onClick={() => save(false)}>
            Disable
          </Button>
        )}
      </Stack>
    </div>
  );
};

export default AppConfig;
