# KeninDuty

Phone calls for your Grafana alerts. KeninDuty speaks the alert to whoever is on call and escalates until someone answers.

## What you get

- Calls through your own Twilio account, in English, Portuguese or Spanish.
- Teams matched by the `team` alert label, with rotation and escalation order.
- Panel with incidents, timeline, who is on call, received payloads and audit log.
- External JSON webhooks next to Grafana Alerting.
- Optional Google Cloud or ElevenLabs voices, and "press 1 to acknowledge".

## Getting started

1. **Configure.** Enter your Twilio account SID, auth token and phone number, then select **Save and enable**. Dry run is on, so nothing is called yet.
2. **Add people and teams** in *Teams & people*. The team name must equal the `team` label of your alerts.
3. **Connect alerting.** In *Sources*, select **Create contact point**, then use the `KeninDuty` contact point in a notification policy.
4. **Test.** Fire a test alert and follow it in *Incidents*. When it looks right, turn dry run off.

## How calls behave

| Event | Result |
|---|---|
| Firing alert, new | One call per team for the notification |
| Same alert sent again | Ignored |
| Resolved | Incident closed, pending calls cancelled |
| Busy, no answer, voicemail | Next person, until the maximum number of calls |
| No `team` label or unknown team | Recorded as `no_route`, nobody is called |

## Permissions

| Action | Basic role |
|---|---|
| See incidents and on call | Viewer |
| Acknowledge, edit teams, test call | Editor |
| Audit log and configuration | Admin |

Service accounts may deliver alerts with the Viewer role. Grafana Enterprise and Cloud can assign the plugin roles individually.

## Voices

Twilio speaks by default and needs nothing else. Google Cloud and ElevenLabs need their API key and an S3 compatible bucket that Twilio can download from through a short lived signed URL. Add a lifecycle rule that expires `keninduty/` objects. If synthesis fails, Twilio speaks.

## Press 1 to acknowledge

Deploy `twilio-function/ack.protected.js` from the repository as a Twilio Function, set its `SYNC_SERVICE_SID` variable to a Twilio Sync service, and enter the function URL and the service SID in the configuration.

## Data and security

- Keys are stored by Grafana as secure settings and are never returned to the browser.
- Phone numbers are masked in the panel and in logs. **Export** includes them, and requires edit permission.
- Data lives in SQLite in the Grafana data directory. For several Grafana replicas, set a PostgreSQL connection string.
- No telemetry.

## Limits

- Pending calls resume after a Grafana restart once the plugin receives a request: an alert, a page view or a health check.
- External senders must be able to set an `Authorization` header.
