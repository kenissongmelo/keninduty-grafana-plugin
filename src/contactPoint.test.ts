import { createContactPoint, webhookUrl } from './contactPoint';

jest.mock('@grafana/runtime', () => ({ getBackendSrv: jest.fn() }));

describe('contact point assistant', () => {
  it('builds the ingest url', () => {
    expect(webhookUrl('https://g.example.com/grafana/')).toBe(
      'https://g.example.com/grafana/api/plugins/kenissonmelo-keninduty-app/resources/ingest/grafana'
    );
  });

  it('creates an editor account and never returns the token', async () => {
    const send = jest
      .fn()
      .mockResolvedValueOnce({ id: 7 })
      .mockResolvedValueOnce({ key: 'glsa_secret' })
      .mockResolvedValue({});
    const result = await createContactPoint('http://g/x', send);

    expect(send.mock.calls[0][2]).toMatchObject({ role: 'Editor' });
    expect(send.mock.calls[1][0]).toBe('/api/serviceaccounts/7/tokens');
    expect(send.mock.calls[2][2].settings.authorization_credentials).toBe('glsa_secret');
    expect(result).not.toContain('glsa_secret');
  });
});
