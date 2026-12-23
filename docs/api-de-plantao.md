# KeninDuty: contrato da API de plantão

**Versão:** 1 (proposta). **A integração ainda não está implementada no plugin.** Este documento define o que a sua API precisa responder.

## 1. Como funciona

Quando um alerta chega, o KeninDuty pergunta à sua API quem está de plantão na equipe do alerta e liga na ordem recebida.

**A API substitui a escala cadastrada**, que fica como reserva. Quem decide quais equipes um alerta aciona continua sendo o KeninDuty (label `team` ou regra); a API diz quem está de plantão em cada uma.

Se a API não responder corretamente, ele usa a escala cadastrada em **Teams & people**. Um alerta nunca deixa de ser ligado por causa da sua API, desde que exista escala local para a equipe.

## 2. Requisição

```
GET {URL configurada}?team=infra&severity=critical
Authorization: Bearer <token>
Accept: application/json
```

| Item | Regra |
|---|---|
| URL | Configurada no plugin por um Admin, por exemplo `https://plantao.suaempresa.com/v1/oncall`. Somente `https`. |
| `team` | Nome de **uma** equipe. Sempre enviado. Se o alerta aciona várias, há uma requisição por equipe. |
| `severity` | Valor do label `severity`. Enviado só quando o alerta tiver. |
| Token | Definido no plugin, guardado criptografado pelo Grafana. |
| Tempo limite | 5 segundos. |
| Redirecionamentos | Não são seguidos. |

A API deve responder com o plantão **deste momento**. O rodízio é responsabilidade dela.

### Alerta com várias equipes

Um alerta com `team="infra,database"`, ou com uma regra que aponta para as duas, gera:

```
GET {URL}?team=infra&severity=critical
GET {URL}?team=database&severity=critical
```

Cada equipe vira um incidente, com a sua própria lista, o seu escalonamento e a sua confirmação. Uma equipe atender não cancela as ligações da outra. A falha na consulta de uma equipe só afeta essa equipe, que usa a escala local. Nomes de equipe não podem conter vírgula.

## 3. Resposta

`200 OK`, `Content-Type: application/json`, com no máximo 64 KB.

```json
{
  "chain": [
    { "name": "Ana Souza",  "phone": "+5511999999999", "language": "pt-BR" },
    { "name": "Bruno Lima", "phone": "+5511988888888" },
    { "name": "Carla Dias" }
  ],
  "maxAttempts": 6,
  "retrySeconds": 60
}
```

| Campo | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `chain` | lista | sim | De 1 a 20 pessoas. **A ordem da lista é a ordem de escalonamento.** |
| `chain[].name` | texto | sim | De 1 a 100 caracteres. |
| `chain[].phone` | texto | não | Formato E.164: `+`, código do país e número, sem espaços. Se faltar, o plugin procura o telefone no cadastro local pelo mesmo nome. |
| `chain[].language` | texto | não | `pt-BR`, `en-US` ou `es-ES`. Padrão: `pt-BR`. |
| `maxAttempts` | inteiro | não | Total de ligações do incidente, de 1 a 50. |
| `retrySeconds` | inteiro | não | Espera entre ligações, de 10 a 3600. |

Campos desconhecidos são ignorados.

Quando `maxAttempts` ou `retrySeconds` não vêm, vale a configuração da equipe local. Sem ela, o padrão é uma ligação por pessoa e 30 segundos de espera. Se `maxAttempts` for maior que a lista, o plugin recomeça da primeira pessoa.

## 4. Quando a escala local é usada

| Situação | O que o plugin faz |
|---|---|
| Nenhuma URL configurada | Usa a escala local. |
| `404` (equipe desconhecida pela API) | Usa a escala local. |
| `401`, `403`, `429` ou `5xx` | Usa a escala local e registra o erro. |
| Demora acima de 5 segundos ou falha de rede | Usa a escala local e registra o erro. |
| JSON inválido ou `chain` vazia | Usa a escala local e registra o erro. |
| Uma pessoa sem telefone válido | Pula essa pessoa e mantém as demais. |
| Nenhuma pessoa com telefone válido | Usa a escala local. |
| Sem API válida **e** sem escala local | O incidente fica como **No route**. |

A linha do tempo do incidente mostra de onde veio a escala (`API` ou `local`) e o motivo quando a API foi ignorada.

## 5. Segurança

- Os telefones recebidos também respeitam **Allowed phone prefixes** e **Daily call limit**.
- O token não aparece em logs, telas, exportações ou respostas do plugin.
- Os telefones aparecem mascarados (`***9999`).
- A API deve recusar chamadas sem token válido com `401`, porque a resposta contém telefones.

## 6. Comportamento em volume

- A escala é consultada quando o incidente é criado e **não muda** durante o escalonamento dele.
- A resposta de cada par `team` e `severity` é reaproveitada por 30 segundos, para uma rajada de alertas não sobrecarregar a API.

## 7. Como testar a sua API

```bash
curl -i -H "Authorization: Bearer $TOKEN" \
  "https://plantao.suaempresa.com/v1/oncall?team=infra&severity=critical"
```

Confira:

1. Com token correto e equipe existente: `200` e o JSON acima.
2. Sem token: `401`.
3. Com equipe inexistente: `404`.
4. A resposta chega em menos de 5 segundos.

## 8. Especificação OpenAPI

```yaml
openapi: 3.0.3
info:
  title: KeninDuty on-call API
  version: "1"
paths:
  /v1/oncall:
    get:
      security:
        - bearer: []
      parameters:
        - { name: team, in: query, required: true, schema: { type: string } }
        - { name: severity, in: query, required: false, schema: { type: string } }
      responses:
        "200":
          description: Escalation chain on call now
          content:
            application/json:
              schema: { $ref: "#/components/schemas/OnCall" }
        "401": { description: Missing or invalid token }
        "404": { description: Unknown team }
components:
  securitySchemes:
    bearer: { type: http, scheme: bearer }
  schemas:
    OnCall:
      type: object
      required: [chain]
      properties:
        chain:
          type: array
          minItems: 1
          maxItems: 20
          items:
            type: object
            required: [name]
            properties:
              name: { type: string, minLength: 1, maxLength: 100 }
              phone: { type: string, pattern: '^\+[1-9][0-9]{7,14}$' }
              language: { type: string, enum: [pt-BR, en-US, es-ES] }
        maxAttempts: { type: integer, minimum: 1, maximum: 50 }
        retrySeconds: { type: integer, minimum: 10, maximum: 3600 }
```

A URL completa é a que você configurar; `/v1/oncall` é só um exemplo.
