import { PLUGIN_ID, request } from './api';

export function webhookUrl(appUrl: string) {
  return `${appUrl.replace(/\/+$/, '')}/api/plugins/${PLUGIN_ID}/resources/ingest/grafana`;
}

/**
 * Creates an Editor service account, a token for it and a webhook contact point
 * that uses the token, with the permissions of the signed in admin. The token
 * goes straight into the contact point, where Grafana keeps it encrypted.
 */
export async function createContactPoint(url: string, send: typeof request = request) {
  const name = `keninduty-alerts-${Date.now()}`;
  const account = await send<{ id: number }>('/api/serviceaccounts', 'POST', { name, role: 'Editor' });
  const token = await send<{ key: string }>(`/api/serviceaccounts/${account.id}/tokens`, 'POST', { name });
  await send('/api/v1/provisioning/contact-points', 'POST', {
    name: 'KeninDuty',
    type: 'webhook',
    settings: { url, httpMethod: 'POST', authorization_scheme: 'Bearer', authorization_credentials: token.key },
    disableResolveMessage: false,
  });
  return name;
}
