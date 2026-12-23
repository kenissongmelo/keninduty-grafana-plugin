# KeninDuty para Grafana: plano (rascunho para aprovação)

## 1. Objetivo
App plugin do Grafana, aberto à comunidade, que recebe alertas (do Grafana e de fontes externas),
encontra o plantonista e liga falando o alerta no idioma escolhido. Tem painel próprio.

**Não são objetivos da v1:** SMS, WhatsApp, Slack, app móvel, substituir um IRM completo.
**Falha, mesmo funcionando:** vazar segredo, ligar em resolvido ou em duplicidade, exigir
infraestrutura extra só para a primeira ligação.

## 2. Riscos que vêm antes do código
1. **Catálogo pode recusar.** A política cita como motivo duplicar plugin existente, inclusive
   Enterprise. Há sobreposição com o Grafana Cloud IRM.
2. **Assinatura provavelmente comercial (paga).** A comunitária é gratuita para dependências abertas
   ou sem fins lucrativos; Twilio e ElevenLabs são pagos. Quem decide é a Grafana. A política também
   diz que distribuir fora do catálogo ainda exige assinatura paga.

Ação: enviar e-mail a integrations@grafana.com descrevendo o plugin antes da fase 1.
O OnCall OSS foi arquivado, o que é um bom argumento a favor.

## 3. Abordagens
| | Como é | Ganha | Perde |
|---|---|---|---|
| **A. Só plugin (recomendada)** | App plugin React + backend Go | Instala e usa | Sem banco do Grafana; hooks externos precisam de token; "tecle 1" exige função no Twilio |
| B. Plugin + serviço | Painel no Grafana, motor em serviço separado | HA, callbacks públicos, hooks sem token | Usuário precisa hospedar e proteger o serviço |
| C. Evoluir a API atual | Atualizar o webhook e apontar o Grafana | Menor esforço | Não é plugin nem segue o catálogo |

A é a única que atende "plug and play". B pode entrar depois sem refazer o motor, que fica em
pacotes Go independentes do plugin.

## 4. Arquitetura (A)
```
Grafana Alerting ──webhook + token──┐
Fontes externas  ──webhook + token──┤
                                    v
        resources do plugin: ingest -> normaliza -> deduplica -> roteia
                                    v
                    escala e escalonamento -> fila persistida
                                    v
              VoiceProvider (texto->voz)   CallProvider (Twilio)
                                    v
                    consulta de status na API do Twilio
```
Interfaces de extensão: `Source` (formato de entrada), `VoiceProvider`, `CallProvider`,
`Notifier` (canais futuros), `Store`. Novo provedor = novo pacote + registro + campos na tela.

**Sem entrada pública para ligar:** o TwiML vai dentro da própria requisição ao Twilio e o status é
consultado, sem callback. Funciona com Grafana atrás de firewall (só precisa de saída).

### Voz
| Opção | Precisa de | Uso |
|---|---|---|
| Twilio `<Say>` (inclui vozes Google) | só Twilio | padrão, plug and play |
| Google Cloud TTS direto | chave Google + bucket | vozes e ajustes avançados |
| ElevenLabs | chave + bucket | voz mais natural |

O Twilio precisa baixar o áudio nas duas últimas: bucket S3/GCS com URL assinada de curta duração.
Se a geração falhar, cai no `<Say>`: o alerta nunca deixa de ser falado.

**Idioma:** por pessoa, com padrão global. pt-BR, en-US e es-ES na v1. A mensagem é montada de um
modelo curto por idioma (severidade, nome do alerta, `summary`), nunca do texto longo padrão.
O conteúdo das annotations não é traduzido.

### Confirmação
- v1: atendida por pessoa conta como entregue; caixa postal, ocupado ou sem resposta escalam.
  Confirmação também pelo painel.
- "Tecle 1": opcional. Uma Twilio Function (fornecida no repositório) grava a tecla no Twilio Sync
  e o plugin consulta. Continua sem entrada pública no Grafana.

## 5. Grafana: tokens, permissões e webhooks
- **Token do Grafana:** usa a service account gerenciada (`iam`) quando disponível. Ela depende do
  toggle `externalServiceAccounts` e a documentação a limita a uma organização, então o caminho
  padrão é um assistente onde o admin cola um token de service account uma vez.
- **Assistente:** com esse token cria o contact point webhook e envia um alerta de teste. Não altera
  a árvore de políticas de notificação sem confirmação.
- **Webhook do Grafana:** formato atual `alerts[]` (firing/resolved, labels, annotations,
  fingerprint). Time por label `team`. Resolvido encerra o incidente e não liga.
- **Hooks externos:** mesma rota com token de service account, formato genérico com mapeamento de
  campos; aparecem no painel com a origem. Remetente que não envia cabeçalho fica fora da v1.
- **HMAC:** validar a assinatura do Grafana quando houver segredo configurado.
- **RBAC** (ações `<pluginId>.*`):

| Ação | Padrão |
|---|---|
| ver incidentes e escalas | Viewer |
| confirmar, silenciar, ligar de teste | Editor |
| editar escalas e rotas | Editor |
| credenciais e configurações | Admin |

Cada rota do backend verifica a permissão do usuário (authlib), não só a tela. Papéis
personalizados só existem em Enterprise/Cloud; no OSS valem os papéis básicos. Times do
KeninDuty são mapeados para Teams do Grafana e isolados por organização.

## 6. Segredos e segurança
- Chaves só em `secureJsonData`: nunca voltam ao navegador.
- Exportar configuração gera arquivo sem nenhum segredo; importar pede as chaves de novo.
- Logs e API mascaram telefones; nenhum token, chave ou URL assinada em log.
- Proteção contra gasto indevido: prefixos de país permitidos, teto diário, limite por alerta,
  modo simulação (registra sem ligar).
- Sem telemetria (proibida pela política). Retenção de histórico configurável (LGPD).
- Repositório novo, sem o histórico atual; varredura de segredos no CI.

## 7. Dados
O Grafana não oferece banco documentado a plugins.
- Padrão: SQLite no diretório de dados (uma réplica).
- HA: PostgreSQL informado pelo admin; travas para não ligar duas vezes.
- Tabelas: pessoas, times, escalas, rotas, incidentes, eventos, tentativas, auditoria.

A fila é persistida e retomada após reinício. A validar no spike: como o backend volta a executar
após um reinício sem requisição, e se a revisão aceita escrita em disco.

## 8. Painel
Incidentes (abertos, histórico, linha do tempo, confirmar) · Plantão agora · Escalas e
escalonamento · Times e pessoas · Fontes (Grafana e externas, últimos payloads mascarados) ·
Configuração (assistente, provedores, idiomas, teste de ligação) · Auditoria.

## 9. Publicação
- `create-plugin`, `grafanaDependency >= 11.6.0` (por causa do RBAC); testes em 11.6, 12 e 13.
- Licença Apache-2.0; repositório público no GitHub.
- README sem instruções de build (vão para CONTRIBUTING.md), com capturas e guia de uso.
- Release por GitHub Actions com atestado de procedência; `plugin-validator` sem erros.
- Ambiente de teste provisionado com Twilio simulado, para o revisor testar sem gastar.

## 10. Fases
| Fase | Entrega | Pronto quando |
|---|---|---|
| 0 | E-mail à Grafana e spike descartável | confirmado: webhook com token chega; idioma no `<Say>`; status por consulta; retomada após reinício |
| 1 | Esqueleto, configuração, segredos, RBAC, CI | instala e passa no validator |
| 2 | Ingestão Grafana + Twilio `<Say>` | alerta real liga uma vez; resolvido não liga |
| 3 | Escalas, escalonamento, painel | sem resposta passa ao próximo |
| 4 | Google TTS, ElevenLabs, hooks externos | troca de provedor pela tela; falha cai no `<Say>` |
| 5 | Tecle 1, PostgreSQL/HA | duas réplicas, uma ligação |
| 6 | Documentação, assinatura, submissão | release com atestado enviado para revisão |

A primeira versão utilizável é o fim da fase 3.

## 11. Decisões a confirmar
1. Abordagem A.
2. Licença Apache-2.0.
3. Sair do Backstage: a escala passa a ser do plugin.
4. Se a Grafana exigir assinatura paga: pagar, ou distribuir de outra forma (depende da resposta).

## 12. Não verificado
Documentação do servidor Grafana não mostra, no que foi lido, se as rotas de resources exigem login
(o plano assume que sim) nem se há rota pública para plugins. Recursos do Twilio e do ElevenLabs
vêm de conhecimento próprio e precisam ser confirmados no spike.
