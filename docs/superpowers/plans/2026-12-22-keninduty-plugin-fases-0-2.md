# KeninDuty Plugin (fases 0 a 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um alerta real do Grafana gera exatamente uma ligação Twilio no idioma do contato.

**Architecture:** App plugin do Grafana (React + backend Go). O motor fica em `pkg/core`, sem importar o SDK do Grafana. A ligação usa TwiML embutido e o status é consultado, sem entrada pública para o Twilio.

**Tech Stack:** `@grafana/create-plugin`, Go, `grafana-plugin-sdk-go`, `grafana/authlib`, `twilio-go`, `modernc.org/sqlite`.

**Spec:** `docs/superpowers/specs/2026-12-22-keninduty-grafana-plugin-design.md` (no repositório `keninDuty`)

Fases 3 a 6 (escalonamento, painel completo, Google TTS, ElevenLabs, hooks externos, HA, publicação) ganham planos próprios.

## Global Constraints

- Repositório novo em `~/Documents/keninduty-grafana`, sem histórico do antigo. Licença Apache-2.0.
- Plugin ID `kenissonmelo-keninduty-app` (o prefixo precisa ser o slug da organização no Grafana Cloud; confirmar antes do primeiro release).
- `grafanaDependency >= 11.6.0`.
- Segredos só em `secureJsonData`; nunca em resposta de API, log ou exportação.
- Telefones mascarados em log e API (só os 4 últimos dígitos).
- Sem telemetria. README sem instruções de build.
- Idiomas: `pt-BR`, `en-US`, `es-ES`.
- Trabalhar em branch, nunca commit ou push direto em `main`/`master`; mensagens de commit sem linha de coautoria.

## Review Focus

1. Mesmo alerta reenviado (repeat interval ou réplica do Grafana): não liga de novo. (Task 5)
2. Payload com vários alertas, alguns `resolved`: liga só pelos `firing`, um por time. (Task 3 e 5)
3. Alerta sem label `team` ou time sem contato: fica registrado como "sem rota", sem ligar para ninguém ao acaso. (Task 5)
4. `summary` com `<`, `&` ou muito longo: TwiML continua válido e a fala é cortada em 600 caracteres. (Task 4)
5. Twilio falha ou credencial errada: incidente marcado `failed` com o motivo, sem segredo na mensagem. (Task 6)

---

### Task 0: Pré-requisitos e spike (descartável)

**Files:** Create: `spike/` (não vai para o repositório final), `spike/RESULTADOS.md`

- [ ] Liberar ao menos 10 GB de disco (hoje: 1,6 GB).
- [ ] Instalar Node 24 LTS, Mage e um runtime de contêiner; conta Twilio de teste com número.
- [ ] Enviar o e-mail a integrations@grafana.com (usuário). Não bloqueia as tarefas 1 a 7.
- [ ] Verificar e anotar em `RESULTADOS.md`, com o comando e a saída de cada um:
  - contact point webhook com `Authorization: Bearer <token de service account Viewer>` chega em `/api/plugins/<id>/resources/ingest/grafana` (espera HTTP 200);
  - a mesma rota sem token responde 401;
  - `<Say language="pt-BR" voice="Google.pt-BR-Neural2-A">` por TwiML embutido é falado;
  - `FetchCall` devolve status final e `answered_by`;
  - após reiniciar o Grafana, o que faz a instância do plugin voltar a executar.
- [ ] Se qualquer item falhar, parar e revisar a spec antes da Task 1.

### Task 1: Esqueleto, configuração e segredos

**Files:**
- Create: projeto via `npx @grafana/create-plugin@latest` (app com backend), `pkg/plugin/settings.go`, `src/components/AppConfig/AppConfig.tsx`, `.github/workflows/ci.yml`
- Test: `pkg/plugin/settings_test.go`

**Interfaces:**
- Produces: `LoadSettings(app backend.AppInstanceSettings) (Settings, error)`; `Settings{TwilioAccountSID, TwilioFrom, DefaultLanguage string; AllowedPrefixes []string; DailyCallLimit int; DryRun bool; TwilioAuthToken Secret}`; `type Secret string` cujo `String()` e `MarshalJSON()` devolvem `"***"`, com `Reveal() string`.

- [ ] Teste `TestSecretNeverSerializes`: `json.Marshal(settings)` e `fmt.Sprintf("%v", settings)` não contêm o token.
- [ ] Teste `TestSettingsDefaults`: jsonData vazio → `DefaultLanguage=="pt-BR"`, `DailyCallLimit==50`, `DryRun==true`.
- [ ] Rodar `go test ./pkg/...` (falha), implementar, rodar de novo (passa).
- [ ] Tela de configuração: campo de token envia `secureJsonData` só quando alterado; mostra "configurado" via `secureJsonFields`.
- [ ] CI: `go test`, `npm run test:ci`, `npm run build`, `gitleaks`, `plugin-validator`.
- [ ] Commit `feat: scaffold, settings and secrets`.

### Task 2: Permissões (RBAC)

**Files:** Modify: `src/plugin.json`; Create: `pkg/plugin/authz.go`; Test: `pkg/plugin/authz_test.go`

**Interfaces:**
- Produces: `type Checker interface{ HasAccess(ctx context.Context, idToken, action string) (bool, error) }`; `Require(c Checker, action string, next http.HandlerFunc) http.HandlerFunc`; ações `kenissonmelo-keninduty-app.` + `incidents:read`, `incidents:write`, `contacts:write`, `settings:write`, `alerts:ingest`.

- [ ] Teste `TestRequire`: sem `X-Grafana-Id` → 401; checker nega → 403; checker com erro → 403; permite → 200.
- [ ] Implementar `Require` e o checker com `authlib`, como no guia de RBAC da Grafana.
- [ ] `plugin.json`: `roles` com grants `incidents:read` e `alerts:ingest` para Viewer, `incidents:write` e `contacts:write` para Editor, `settings:write` para Admin; bloco `iam` `users.permissions:read`.
- [ ] Commit `feat: rbac on backend resources`.

A consulta de permissão depende do token da service account do plugin. Se o spike mostrar que ele não existe sem o toggle, o checker usa o token colado pelo admin (`secureJsonData.grafanaToken`).

### Task 3: Ingestão do Grafana

**Files:** Create: `pkg/core/alert.go`, `pkg/core/source/grafana.go`; Test: `pkg/core/source/grafana_test.go`, `testdata/grafana-firing.json`, `testdata/grafana-mixed.json`

**Interfaces:**
- Produces: `type Alert struct{ Fingerprint, Status, Team, Name, Severity, Summary, Source string; StartsAt time.Time }`; `type Source interface{ Parse(body []byte) ([]Alert, error) }`; `source.Grafana{}`.

- [ ] Teste `TestParseFiring`: `Team` = label `team`, `Name` = label `alertname`, `Severity` = label `severity`, `Summary` = annotation `summary`, `Source=="grafana"`.
- [ ] Teste `TestParseMixed`: 3 alertas (2 firing, 1 resolved) → 3 itens com `Status` correto.
- [ ] Teste `TestParseInvalid`: `{}`, JSON quebrado e corpo acima de 1 MiB → erro.
- [ ] Ver falhar, implementar, ver passar; commit `feat: grafana source`.

### Task 4: Mensagem por idioma e TwiML

**Files:** Create: `pkg/core/message/message.go`, `pkg/core/message/twiml.go`; Test: `pkg/core/message/message_test.go`

**Interfaces:**
- Consumes: `core.Alert`.
- Produces: `Render(lang string, a core.Alert) string`; `TwiML(lang, text string) (string, error)`.

Modelos: `pt-BR` "Alerta {severidade} do time {time}: {nome}. {resumo}"; `en-US` "{severity} alert for team {team}: {name}. {summary}"; `es-ES` "Alerta {severidad} del equipo {equipo}: {nombre}. {resumen}". Severidade vazia é omitida.

- [ ] Teste `TestRender` para os três idiomas e idioma desconhecido → `pt-BR`.
- [ ] Teste `TestTwiMLEscapesAndTruncates`: resumo com `<Hangup/> & x` e 2000 caracteres → XML válido, texto escapado, no máximo 600 caracteres falados.
- [ ] Implementar com `encoding/xml`; repetir a mensagem 2 vezes com pausa de 1 s.
- [ ] Commit `feat: localized message and twiml`.

### Task 5: Armazenamento e motor de incidentes

**Files:** Create: `pkg/core/store/store.go`, `pkg/core/store/sqlite.go`, `pkg/core/engine.go`; Test: `pkg/core/engine_test.go`

**Interfaces:**
- Consumes: `core.Alert`, `message.Render`, `message.TwiML`.
- Produces: `Contact{OrgID int64; Team, Name, Phone, Language string}`; `Incident{ID, Key, State, Reason, CallSID string; OrgID int64}` com estados `pending|calling|delivered|failed|no_route|resolved|acked`; `type Store interface{ UpsertContact(ctx, Contact) error; ContactByTeam(ctx, org int64, team string) (Contact, bool, error); CreateIncident(ctx, Incident) (created bool, err error); Update(ctx, Incident) error; Pending(ctx) ([]Incident, error); CallsToday(ctx, org int64) (int, error) }`; `type CallProvider interface{ Call(ctx, to, twiml string) (sid string, err error); Status(ctx, sid string) (CallStatus, error) }`; `CallStatus{State, AnsweredBy string}`; `Engine.Handle(ctx, org int64, alerts []Alert) error`.

`Key` = `org|fingerprint|startsAt`, com índice único.

- [ ] Testes com `CallProvider` falso: `TestSameAlertTwiceCallsOnce`; `TestTwoReplicasConcurrentCallOnce` (10 goroutines, 1 chamada); `TestResolvedNeverCalls` (e muda o incidente para `resolved`); `TestNoTeamIsNoRoute`; `TestOnePerTeamInBatch`; `TestPrefixBlocked`; `TestDailyLimit`; `TestDryRunDoesNotCall`.
- [ ] Ver falhar, implementar, ver passar; commit `feat: incident engine and sqlite store`.

### Task 6: Provedor Twilio e acompanhamento

**Files:** Create: `pkg/core/provider/twilio.go`, `pkg/core/poller.go`; Test: `pkg/core/provider/twilio_test.go`, `pkg/core/poller_test.go`

**Interfaces:**
- Consumes: `CallProvider`, `Store`.
- Produces: `NewTwilio(sid, token, from string) CallProvider`; `Poller.Run(ctx)` e `Poller.Tick(ctx) error`.

`SetTwiml` e `SetMachineDetection("Enable")`. `completed` com `answered_by=human` ou `unknown` → `delivered`; `busy`, `no-answer`, `failed`, `canceled` ou máquina → `failed` com o motivo.

- [ ] Teste por tabela `TestTickTransitions` para cada status acima.
- [ ] Teste `TestProviderErrorHasNoSecret`: servidor HTTP falso devolve 401 → erro e `Incident.Reason` não contêm o token.
- [ ] Teste `TestTickResumesPending`: store com incidente `calling` é acompanhado por um `Poller` novo.
- [ ] Implementar; consulta a cada 5 s; commit `feat: twilio provider and status poller`.

### Task 7: Rotas, tela mínima e prova ponta a ponta

**Files:** Create: `pkg/plugin/resources.go`, `src/pages/Contacts.tsx`, `src/pages/Incidents.tsx`, `provisioning/alerting/keninduty.yaml`; Test: `pkg/plugin/resources_test.go`, `tests/e2e.spec.ts`

**Interfaces:**
- Consumes: tudo acima.
- Produces: `POST /ingest/grafana` (`alerts:ingest`), `GET /incidents` (`incidents:read`), `GET|PUT /contacts` (`contacts:write`), `POST /test-call` (`incidents:write`).

- [ ] Teste `TestRoutesEnforceActions`: cada rota sem a ação → 403.
- [ ] Teste `TestContactsMaskPhone`: GET devolve `***9999`; PUT com valor mascarado mantém o telefone.
- [ ] Teste `TestIngestScopedByOrg`: o org vem do contexto do plugin, nunca do corpo.
- [ ] Implementar rotas e as duas telas com `@grafana/ui`.
- [ ] e2e em modo simulação: salvar contato, enviar alerta, ver o incidente na tela.
- [ ] Prova manual: alerta real com `DryRun` desligado liga uma vez; resolver não liga.
- [ ] Commit `feat: resources, contacts and incidents pages`.
