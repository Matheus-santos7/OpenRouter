# API do Smart Model Router

Gateway em Fastify que recebe uma pergunta, escolhe o modelo pela [OpenRouter](https://openrouter.ai/) e devolve a resposta com tokens, provedor e latência. A visão geral do projeto está no [README da raiz](../README.md).

## Como rodar

Você precisa do Node.js 22.18 ou mais novo (o TypeScript roda direto, sem build), do pnpm e de uma chave da OpenRouter.

```bash
pnpm install
cp .env.example .env   # preencha OPENROUTER_API_KEY
pnpm dev               # http://localhost:3001
```

As variáveis estão na [tabela do README da raiz](../README.md#variáveis-de-ambiente). Nunca envie o arquivo `.env` para o Git.

## Rotas

### `GET /health`

Responde `{ "status": "ok", ... }`. Fica aberta mesmo com `GATEWAY_TOKEN` definido.

### `GET /models`

```json
{
  "models": ["nvidia/nemotron-3-ultra-550b-a55b:free", "..."],
  "defaults": ["nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free", "google/gemma-4-31b-it:free"],
  "maxPerRequest": 3
}
```

`models` vem do catálogo público da OpenRouter, com cache de 10 minutos: todo modelo de texto com final `:free`, mais o `openrouter/free`. Se o catálogo não responder, a lista cai para os padrões de `src/config.ts`.

### `POST /chat`

```bash
curl -X POST http://localhost:3001/chat \
  -H "Content-Type: application/json" \
  -d '{"question":"O que é rate limiting?","models":["openrouter/free"]}'
```

| Campo | Regra |
| --- | --- |
| `question` | Obrigatório, de 5 a 4000 caracteres |
| `models` | Opcional, de 1 a 3 modelos que estejam em `GET /models` |

Resposta (valores de exemplo):

```json
{
  "model": "nvidia/nemotron-3-ultra-550b-a55b:free",
  "content": "Rate limiting é...",
  "latencyMs": 1840,
  "usage": { "promptTokens": 24, "completionTokens": 180, "totalTokens": 204 },
  "routing": {
    "sortBy": "throughput",
    "partition": "model",
    "reason": "...",
    "selectedProvider": "Nvidia",
    "fallbackUsed": false
  }
}
```

`usage` pode vir `null` quando o provedor não informa os tokens.

### Erros

Todos têm o formato `{ "error", "message", "statusCode" }`.

| Código | Quando |
| --- | --- |
| `400` | Pergunta fora do tamanho, mais de 3 modelos ou modelo fora da lista |
| `401` | `GATEWAY_TOKEN` está definido e a chamada não veio do site |
| `429` | Limite de 20 pedidos por minuto por visitante, ou limite do modelo grátis |
| `404`, `502`, `503` | Modelo ou provedor indisponível |

## Como a escolha do modelo funciona

- **Com `models`:** o pedido vai com `openrouter/free` no fim da lista, como reserva. Ela só responde se o modelo pedido falhar, e aí `routing.fallbackUsed` vem `true`.
- **Sem `models`:** usa a lista de `src/config.ts` e a OpenRouter ordena os provedores de todos eles juntos.
- **`PROVIDER_SORT`:** `price` (mais barato), `throughput` (mais tokens por segundo) ou `latency` (menor espera). A ordem vale para provedores, não para a qualidade do modelo.

## Testes

```bash
pnpm test
```

Ficam em `tests/router.e2e.test.ts` e usam `app.inject()`, sem abrir porta. Cobrem saúde, validação, rate limit, catálogo, token do gateway e reserva. Os dois de roteamento (`price` e `throughput`) chamam a OpenRouter de verdade: precisam da chave e podem falhar com 429 quando os modelos grátis estão cheios.

## Estrutura

```
src/
├── config.ts             # Modelos padrão, variáveis e leitura do catálogo
├── openrouterService.ts  # Chamada à OpenRouter
├── http.ts               # Rotas, validação, token e rate limit
├── errors.ts             # Tradução dos erros do provedor
└── index.ts              # Servidor local e entrada na Vercel
```

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| `OPENROUTER_API_KEY is not set in environment variables` | Crie o `.env` dentro de `api/` com a chave |
| `429` de um modelo grátis | Espere alguns segundos ou escolha outro modelo |
| `400 Modelo não permitido` | O modelo saiu do catálogo grátis; veja a lista atual em `GET /models` |
| `ERR_PNPM_IGNORED_BUILDS` | Rode `pnpm approve-builds` e aceite o `@openrouter/sdk` |
