# Contributing

Requirements: Go (see go.mod), Node 24, Mage, and Docker or a local Grafana.

    npm install --legacy-peer-deps
    npm run build && mage -v
    go test -race ./pkg/... && npm run test:ci && node --test twilio-function/*.test.js
    docker compose up

The tests use SQLite files. To run them against PostgreSQL:

    KENINDUTY_TEST_POSTGRES='postgres://user@localhost:5432/db?sslmode=disable' go test -count=1 ./pkg/...

Layout: `pkg/core` is the engine and has no Grafana imports; `pkg/plugin` is the Grafana side; `src` is the panel.

New voice: implement `provider.VoiceProvider`. New alert format: implement `source.Source`. New phone provider: implement `core.CallProvider`.
