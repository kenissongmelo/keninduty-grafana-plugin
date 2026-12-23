import { firstValueFrom } from 'rxjs';
import { getBackendSrv } from '@grafana/runtime';
import pluginJson from './plugin.json';
import { Config } from './types';

export const PLUGIN_ID = pluginJson.id;
const BASE = `/api/plugins/${PLUGIN_ID}/resources`;

export async function request<T>(url: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await firstValueFrom(getBackendSrv().fetch<T>({ url, method, data, showErrorAlert: method !== 'GET' }));
  return res.data;
}

export const api = {
  get: <T>(path: string) => request<T>(BASE + path),
  post: <T>(path: string, data?: unknown) => request<T>(BASE + path, 'POST', data ?? {}),
  saveConfig: (config: Config) => request<Config>(`${BASE}/config`, 'PUT', config),
};

/** Text of an error returned by the backend. */
export function errorText(e: unknown): string {
  const data = (e as { data?: unknown })?.data;
  if (typeof data === 'string') {
    return data;
  }
  return (data as { message?: string })?.message ?? (e as Error)?.message ?? 'request failed';
}
