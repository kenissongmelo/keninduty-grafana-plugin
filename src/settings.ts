/** Secrets the admin can set. Values are write only. */
export const SECRET_FIELDS = [
  ['twilioAuthToken', 'Twilio auth token'],
  ['googleApiKey', 'Google Text-to-Speech API key'],
  ['googleServiceAccount', 'Google service account (paste the JSON key file)'],
  ['elevenApiKey', 'ElevenLabs API key'],
  ['bucketAccessKey', 'Bucket access key'],
  ['bucketSecretKey', 'Bucket secret key'],
  ['grafanaHmacSecret', 'Webhook HMAC secret'],
  ['postgresDsn', 'PostgreSQL connection string (high availability)'],
] as const;

/**
 * Only secrets typed now, or explicitly reset, are sent: Grafana overwrites any
 * key that is present, even with an empty string.
 */
export function secretsToSend(typed: Record<string, string>, reset: Record<string, boolean>) {
  const out: Record<string, string> = {};
  for (const [key] of SECRET_FIELDS) {
    if (typed[key]) {
      out[key] = typed[key].trim();
    } else if (reset[key]) {
      out[key] = '';
    }
  }
  return out;
}
