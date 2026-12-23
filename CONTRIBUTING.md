# Contributing

Requirements: Go (see go.mod), Node 24, Mage, and Docker or a local Grafana.

    npm install --legacy-peer-deps
    npm run build && mage -v
    go test -race ./pkg/... && npm run test:ci && node --test twilio-function/
    docker compose up

Layout: `pkg/core` is the engine and has no Grafana imports; `pkg/plugin` is the Grafana side; `src` is the panel.

New voice: implement `provider.VoiceProvider`. New alert format: implement `source.Source`. New phone provider: implement `core.CallProvider`.
