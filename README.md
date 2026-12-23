# KeninDuty

Plugin de app para o Grafana que **liga para quem está de plantão** quando um alerta dispara, fala o alerta no idioma da pessoa e escala para a próxima até alguém atender.

![logo](src/img/logo.svg)

> **English:** KeninDuty is a free, open-source Grafana app plugin that phones whoever is on call when an alert fires, speaks the alert and escalates until someone answers. You use your own Twilio account. The plugin's documentation in English is in [src/README.md](src/README.md); this page is in Portuguese.

Gratuito e de código aberto (Apache-2.0). Cada instalação usa as próprias credenciais. Projeto independente, sem vínculo com a Grafana Labs ou a Twilio.

![Visão geral](src/img/screenshots/overview.png)

| Alertas e roteamento | Calendário de plantão | Times |
|---|---|---|
| ![](src/img/screenshots/routing.png) | ![](src/img/screenshots/calendar.png) | ![](src/img/screenshots/teams.png) |

**Cada ligação no histórico:** quantas vezes ligou, para quem e o que aconteceu (confirmada, atendeu sem confirmar, caixa postal, sem resposta, ocupado).

![Histórico das ligações](src/img/screenshots/history.png)

| Mudar quem está de plantão em uma hora | Pessoas e seus times |
|---|---|
| ![](src/img/screenshots/edit-hour.png) | ![](src/img/screenshots/people.png) |

> **Estado:** versão 1.0.0 ainda não publicada no catálogo da Grafana e **não assinada**. Ligações reais foram testadas com a variante que usa SQLite; a versão com PostgreSQL passa nos testes automatizados e em um Grafana local, sem ligação real.

## O que ele faz

- Ligações pela **sua** conta Twilio, em português, inglês ou espanhol.
- Vários times, cada um com membros, ordem de escalonamento, rodízio, número de ligações e intervalo.
- Sobreaviso, ausências e períodos sem cobertura, com visão por hora, semana e mês.
- Regras por alerta: ligar para o time do label, para outro time, ou não ligar.
- Histórico, linha do tempo, painel de acionamentos e auditoria, com exportação CSV.
- Importação e exportação de pessoas, times e escala em CSV (Excel).
- Vozes do Google Cloud ou ElevenLabs (opcional) e "tecle 1 para confirmar" (opcional).
- Webhooks externos em JSON, além do Grafana Alerting.

## Requisitos

| Item | Para quê |
|---|---|
| Grafana 11.6 ou mais novo (testado em 11.6.0, 12.0.0, 13.1 e 13.4.1) | rodar o plugin |
| Acesso para instalar plugin e reiniciar o Grafana | instalação |
| PostgreSQL (um banco e um usuário próprios) | guardar times, escalas e histórico |
| Conta Twilio com um número de voz | ligações |
| Node 24, Go (versão do `go.mod`) e [Mage](https://magefile.org) | compilar |
| Conta de serviço do Google ou chave do ElevenLabs, e um bucket | só para vozes externas |

Na Twilio, habilite o país de destino em **Voice → Settings → Geo permissions**. Conta de teste (trial) só liga para números verificados.

## Instalação

```bash
git clone https://github.com/kenissongmelo/keninduty-grafana-plugin
cd keninduty-grafana-plugin
npm install
npm run build
mage buildAll
```

Copie a pasta `dist/` para a pasta de plugins do Grafana com o nome `kenissonmelo-keninduty-app`.

O plugin ainda **não é assinado**. Libere-o e **reinicie o Grafana**:

```ini
# grafana.ini
[plugins]
allow_loading_unsigned_plugins = kenissonmelo-keninduty-app
```

ou a variável `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=kenissonmelo-keninduty-app`. No Helm, coloque em `grafana.ini.plugins` e mantenha no repositório de GitOps, senão o próximo `helm upgrade` remove.

A pasta de plugins precisa ficar em volume persistente.

### Banco de dados

```sql
CREATE USER keninduty PASSWORD 'uma-senha-forte';
CREATE DATABASE keninduty OWNER keninduty;
```

A conexão vai na tela de configuração: `postgres://keninduty:SENHA@host:5432/keninduty?sslmode=require`. As tabelas são criadas sozinhas.

**Vindo de uma versão com SQLite:** antes de atualizar, use **On call → Import / export** para exportar pessoas, times e escala, e importe depois. O histórico de incidentes não é migrado, e as regras de alerta precisam ser marcadas de novo.

**Atualização:** substitua a pasta e reinicie o Grafana. Sem reiniciar, ele responde 404 para arquivos que não existiam quando subiu.

### Ambiente local para desenvolvimento

```bash
npm run build && mage buildAll && docker compose up
```

## Configuração

Em **Administration → Plugins → KeninDuty → Configuration** (somente Admin):

0. **PostgreSQL connection string** (campo em **Secrets**). Sem ela o plugin só avisa que falta o banco.
1. **Twilio:** Account SID, Auth Token e número de origem.
2. **Allowed phone prefixes:** por exemplo `+55`. Vazio libera qualquer país.
3. **Daily call limit:** teto de ligações por dia (padrão 50).
4. **Dry run:** vem **ligado**. Nenhum alerta liga enquanto estiver assim; o botão **Test call** liga mesmo assim, para você validar a configuração.
5. **Save and enable.**

## Primeiros passos

1. **Teams & people:** cadastre pessoas (`+5511999999999`) e times. A ordem dos membros é a ordem de escalonamento.
2. **On call:** se quiser, cadastre sobreaviso, ausências e períodos sem cobertura.
3. **KeninDuty → Alerts and routing:** escolha o padrão. Para começar, use **Do not call** e marque só os alertas que devem ligar.
4. **Sources → Create contact point:** cria uma service account com papel Editor, um token e o contact point `KeninDuty`.
5. **Notification policy:** adicione uma rota para `KeninDuty` com **continue matching** ligado, para não perder os avisos que já existem. Se a sua política é provisionada por arquivo, a rota precisa entrar no arquivo.
6. Teste em dry run e só então desligue.

O alerta vai para o time cujo nome é igual ao label `team`, ou para o time escolhido na regra.

**Vários times:** use `team="infra,database"` no label, ou escolha **Call chosen teams** na regra. Cada time recebe o seu próprio incidente e escalona de forma independente: um atender não cancela o outro. Com muitos times, use o filtro no topo das telas.

## Testando o escalonamento

O dry run **não escala**: ele registra a primeira ligação como entregue. O teste precisa ser com ligação real.

1. Crie um time com duas pessoas e marque um alerta de teste para ele.
2. Em **Configuration**, desligue o dry run.
3. Dispare o alerta. **Não atenda** (recuse) a primeira ligação.
4. Depois do intervalo, a segunda pessoa deve receber. Acompanhe em **Call-outs**.
5. Ligue o dry run de novo, se ainda não for para produção.

A caixa postal pode contar como atendida quando a Twilio não consegue identificá-la. Para exigir confirmação humana, use o "tecle 1".

## Vozes

Sem configurar nada, a Twilio fala com as vozes do Google (`Neural2`) e não há bucket.

Para vozes mais naturais, em **Configuration** escolha o provedor:

### Google Cloud

1. Ative a API **Cloud Text-to-Speech** no projeto.
2. Crie uma conta de serviço com `roles/storage.objectUser` no bucket e baixe o JSON da chave.
3. Preencha **Google service account** (cole o JSON inteiro), **Audio bucket name** e, se quiser, **Google voice name**, por exemplo `pt-BR-Chirp3-HD-Kore`.
4. Deixe **Audio bucket endpoint** vazio.

O nome da voz só vale para o idioma dela; os outros usam a voz padrão do Google. Também é possível usar uma chave de API com um bucket compatível com S3.

Crie no bucket uma regra que apague os áudios:

```bash
cat > regra.json <<'JSON'
{"rule":[{"action":{"type":"Delete"},"condition":{"age":1,"matchesPrefix":["keninduty/"]}}]}
JSON
gcloud storage buckets update gs://SEU-BUCKET --lifecycle-file=regra.json
```

Esse comando substitui as regras de ciclo de vida já existentes no bucket.

### ElevenLabs

Preencha a chave, o ID da voz e um bucket compatível com S3.

Se a voz externa falhar, a Twilio fala o alerta mesmo assim.

## Tecle 1 para confirmar

Publique `twilio-function/ack.protected.js` como Twilio Function, defina `SYNC_SERVICE_SID` com um serviço do Twilio Sync, e informe a URL da função e o SID na configuração.

## Webhooks externos

Além do Grafana, qualquer sistema que envie um `POST` com JSON pode acionar o plantão.

1. Em **Configuration → External sources**, declare a origem e onde está cada campo (caminhos separados por ponto):

```json
[{"name":"zabbix","fields":{"team":"host.group","name":"subject","status":"state","severity":"level","summary":"message","fingerprint":"eventid"}}]
```

2. Envie com o token de uma service account de papel Editor:

```bash
curl -X POST "https://SEU-GRAFANA/api/plugins/kenissonmelo-keninduty-app/resources/ingest/external/zabbix" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"host":{"group":"infra"},"subject":"Disco cheio","state":"problem","level":"critical","eventid":"123"}'
```

| Campo | Regra |
|---|---|
| `name` | obrigatório |
| `team` | um time, ou vários separados por vírgula |
| `status` | `resolved`, `ok`, `recovery`, `recovered` ou `closed` encerram; qualquer outro valor dispara |
| `fingerprint` | identifica o alerta; sem ele, vale o par time e nome |
| `severity`, `summary` | opcionais |

Um campo sem mapeamento é lido pelo próprio nome. O corpo pode ter até 1 MB. Os últimos envios e os erros de leitura aparecem em **Sources**.

## Permissões

| Ação | Papel |
|---|---|
| Ver incidentes e plantão | Viewer |
| Confirmar, editar times e escala, ligação de teste, receber alertas | Editor |
| Auditoria e configuração | Admin |

Visitante anônimo não vê nada do plugin.

## Segurança

- **Este repositório não contém credenciais.** Cada instalação informa as suas na tela de configuração.
- As chaves são guardadas criptografadas pelo Grafana e nunca voltam para o navegador.
- Telefones aparecem mascarados na tela e nos logs. **Export** traz os números completos e exige permissão de edição: não coloque esse arquivo no Git.
- Sem telemetria.
- Nunca faça commit de `.env`, chaves JSON ou planilhas com telefones.

## Dados

PostgreSQL. O plugin não lê arquivos nem variáveis de ambiente.

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| `Invalid plugin signature` | Esperado sem assinatura. Libere o plugin na configuração. |
| `ChunkLoadError` após atualizar | Reinicie o Grafana e limpe o cache do navegador. |
| Menu não aparece | O plugin precisa estar ativado. Fica em **More apps → KeninDuty**. |
| `No route` no incidente | Falta o label `team`, o time não tem membros ou o período está sem cobertura. |
| `phone prefix not allowed` | Ajuste **Allowed phone prefixes**. |
| `Set the PostgreSQL connection string` | Falta o banco na configuração. |
| Nenhum alerta chega | Confira a rota na notification policy. |

## Limitações

- Depois de reiniciar o Grafana, ligações pendentes só voltam quando o plugin recebe uma requisição. Aponte um monitor para `/api/plugins/kenissonmelo-keninduty-app/health`.
- Desative o plugin pela aba **Configuration**; antes, ligue o dry run.
- Alertas do Prometheus Alertmanager, várias réplicas do Grafana, ElevenLabs e "tecle 1" ainda não foram testados em produção.
- A integração com uma API externa de plantão **não está implementada**; veja o [contrato proposto](docs/api-de-plantao.md).

## Falhas de segurança

Veja [SECURITY.md](SECURITY.md). Não abra issue pública com detalhes.

## Desenvolvimento

Veja [CONTRIBUTING.md](CONTRIBUTING.md). Licença [Apache-2.0](LICENSE).
