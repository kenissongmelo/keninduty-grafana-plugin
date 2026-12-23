# KeninDuty

Phone calls for your Grafana alerts. KeninDuty speaks the alert to whoever is on call and escalates until someone answers.

## What you get

- Calls through your own Twilio account, in English, Portuguese or Spanish.
- Teams matched by the `team` alert label, with rotation and escalation order. One alert can call several teams (`team="infra,database"`, or a rule), each escalating on its own.
- Stand-by periods, absences and uncovered periods, with hour, week and month views and CSV import/export.
- A rule per alert: call the team, call another team, or do not call.
- Panel with incidents, timeline, who is on call, received payloads and audit log.
- External JSON webhooks next to Grafana Alerting.
- Optional Google Cloud or ElevenLabs voices, and "press 1 to acknowledge".

## Compatibility

Grafana 11.6 or newer and a PostgreSQL database. Tested on 11.6.0, 12.0.0 and 13.4.1.

## Getting started

1. **Configure.** Enter the PostgreSQL connection string, your Twilio account SID, auth token and phone number, then select **Save and enable**. Dry run is on, so alerts call nobody yet. **Test call** still rings, to check your setup.
2. **Add people and teams** in _Teams & people_. The team name must equal the `team` label of your alerts.
3. **Connect alerting.** In _Sources_, select **Create contact point**, then use the `KeninDuty` contact point in a notification policy.
4. **Test.** Fire a test alert and follow it in _Incidents_. When it looks right, turn dry run off.

## How calls behave

| Event                           | Result                                         |
| ------------------------------- | ---------------------------------------------- |
| Firing alert, new               | One call per team for the notification         |
| Same alert sent again           | Ignored                                        |
| Resolved                        | Incident closed, pending calls cancelled       |
| Busy, no answer, voicemail      | Next person, until the maximum number of calls |
| No `team` label or unknown team | Recorded as `no_route`, nobody is called       |

## Permissions

| Action                                             | Basic role |
| -------------------------------------------------- | ---------- |
| See incidents and on call                          | Viewer     |
| Acknowledge, edit teams, test call, deliver alerts | Editor     |
| Audit log and configuration                        | Admin      |

External senders need a service account token with the Editor role. Grafana Enterprise and Cloud can assign the plugin roles individually.

## Voices

Twilio speaks by default and needs nothing else. Google Cloud accepts a service account key (which also hosts the audio in a Cloud Storage bucket) or an API key with an S3 compatible bucket. ElevenLabs needs its API key and an S3 compatible bucket. Add a lifecycle rule that expires `keninduty/` objects. If synthesis fails, Twilio speaks.

## Press 1 to acknowledge

Deploy `twilio-function/ack.protected.js` from the repository as a Twilio Function, set its `SYNC_SERVICE_SID` variable to a Twilio Sync service, and enter the function URL and the service SID in the configuration.

## Data and security

- Keys are stored by Grafana as secure settings and are never returned to the browser.
- Phone numbers are masked in the panel and in logs. **Export** includes them, and requires edit permission.
- Data lives in your PostgreSQL database, which several Grafana replicas can share. The plugin reads no files and no environment variables. Use a database user of its own.
- No telemetry.

## Limits

- After a Grafana restart or failover, pending calls resume only once the plugin receives a request. Point an uptime check at `/api/plugins/kenissonmelo-keninduty-app/health` so this happens within seconds.
- Disable the plugin from its **Configuration** tab. The **Disable** button of the Grafana plugin page does not stop calls that are already pending; turn on dry run first.
- With an HMAC secret, use the header `X-Grafana-Alerting-Signature` and, if signing a timestamp, `X-Grafana-Alerting-Timestamp`.
- External senders must be able to set an `Authorization` header.
