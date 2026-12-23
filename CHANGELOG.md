# Changelog

## 1.0.0 (Unreleased)

Initial release.

- Phone calls for Grafana alerts through Twilio, with escalation per team.
- Several teams per alert, rotation, stand-by periods and absences.
- History, call-outs, rules per alert and a team filter.
- Optional Google Cloud and ElevenLabs voices.
- Data in PostgreSQL.
- The history shows how many times each incident called and what happened to each call.
- A click on an hour of the schedule edits that hour; only members of the team can be picked.
- Test call rings in dry run, to check the setup before alerts call anybody.
