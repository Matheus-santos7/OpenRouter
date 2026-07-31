# Módulo 01 — OpenRouter na Prática (JS)

**Smart Model Router Gateway** — roteamento multi-modelo, fallback e testes automatizados.

Este projeto faz parte da primeira fase da pós-graduação e serve como base para entender como usar a [OpenRouter](https://openrouter.ai/) como camada de roteamento entre múltiplos modelos de linguagem (LLMs).

---

## Objetivos de aprendizado

Ao concluir esta fase, você deve conseguir:

- Configurar a OpenRouter com o SDK oficial (`@openrouter/sdk`)
- Enviar requisições para **múltiplos modelos** em uma única chamada
- Entender como funciona o **roteamento por critério** (`price`, `throughput`, `latency`)
- Usar a lista de modelos como **fallback** quando um endpoint falha
- Expor um **gateway HTTP** com Fastify
- Escrever **testes automatizados E2E** sem subir servidor real (`app.inject`)

---

## O que este projeto faz

Você constrói um gateway HTTP que recebe uma pergunta via `POST /chat` e encaminha para a OpenRouter. A API escolhe qual modelo/provedor usar com base na configuração de roteamento.

```
Cliente  →  POST /chat  →  Fastify  →  OpenRouterService  →  OpenRouter API  →  LLM
                ↑                                                              ↓
                └────────────────── { model, content } ──────────────────────┘
```

### Fluxo resumido

1. O cliente envia `{ "question": "..." }`
2. O Fastify valida o body (mínimo 5 caracteres)
3. O `OpenRouterService` monta a requisição com:
  - lista de modelos (`models`)
  - mensagens (system + user)
  - preferências de roteamento (`provider.sort`)
4. A OpenRouter responde com o modelo usado e o conteúdo gerado
5. O gateway devolve `{ model, content }` ao cliente

---

## Stack


| Tecnologia                            | Uso                                  |
| ------------------------------------- | ------------------------------------ |
| **Node.js** (ESM + TypeScript nativo) | Runtime e execução direta de `.ts`   |
| **Fastify 5**                         | Servidor HTTP e validação de schema  |
| **@openrouter/sdk**                   | Cliente oficial da OpenRouter        |
| **node:test**                         | Testes automatizados nativos do Node |


---

## Estrutura do projeto

```
.
├── src/
│   ├── config.ts           # Configuração central (modelos, sort, API key)
│   ├── openrouterService.ts # Integração com a OpenRouter
│   ├── server.ts           # Rotas HTTP (POST /chat)
│   └── index.ts            # Entry point — sobe o servidor
├── tests/
│   └── router.e2e.test.ts  # Testes E2E de roteamento
├── .env                    # Variáveis de ambiente (não commitar)
├── .env.exemple            # Exemplo de variáveis
├── package.json
└── tsconfig.json
```

---

## Pré-requisitos

- **Node.js** 20+ (recomendado 22 ou 24)
- **pnpm** instalado
- Conta na [OpenRouter](https://openrouter.ai/) com API key

---

## Configuração

### 1. Instalar dependências

```bash
pnpm install
```

Se aparecer o aviso sobre build scripts bloqueados:

```bash
pnpm approve-builds
```

Selecione `@openrouter/sdk` para permitir os scripts de build.

### 2. Configurar variáveis de ambiente

Crie um arquivo `.env` na **raiz do projeto**:

```env
OPENROUTER_API_KEY=sua-chave-aqui
```

Você pode copiar o exemplo:

```bash
cp .env.exemple .env
```

> **Importante:** nunca commite o arquivo `.env`. Ele contém sua chave secreta.

### 3. Ajustar os modelos (opcional)

Edite `src/config.ts` para definir quais modelos participam do roteamento:

```typescript
models: [
    'cohere/north-mini-code:free',   // candidato para roteamento por preço
    'nex-agi/nex-n2-pro:free',       // candidato para roteamento por throughput
],
```

Os modelos `:free` são gratuitos, mas podem sofrer **rate limit** (HTTP 429) em horários de pico.

---

## Como funciona o roteamento multi-modelo

### Lista de modelos (`models`)

Quando você passa um array de modelos para a OpenRouter:

```typescript
models: ['modelo-a:free', 'modelo-b:free']
```

A OpenRouter trata essa lista como **candidatos à requisição**. Se o primeiro modelo/provedor falhar (indisponível, rate limit, etc.), ela pode tentar o próximo — comportamento de **fallback**.

### Ordenação de provedores (`provider.sort`)

A configuração `provider.sort` define **como escolher entre provedores/endpoints**:

```typescript
provider: {
    sort: {
        by: 'throughput',  // 'price' | 'throughput' | 'latency'
        partition: 'none', // 'none' | 'model'
    }
}
```


| Critério     | Descrição                             |
| ------------ | ------------------------------------- |
| `price`      | Prioriza o endpoint mais barato       |
| `throughput` | Prioriza maior taxa de tokens/segundo |
| `latency`    | Prioriza menor tempo de resposta      |


> **Nota:** o `sort` ordena **provedores/endpoints**, não necessariamente escolhe entre modelos diferentes da lista. Por isso, nos testes, cada cenário pode isolar o modelo esperado para validar o comportamento de forma confiável.

---

## Executando o projeto

### Modo desenvolvimento (servidor com hot reload)

```bash
pnpm run dev
```

Saída esperada:

```
server running at 3000
```

### Testes automatizados

```bash
pnpm test
```

Modo watch (re-executa ao salvar):

```bash
pnpm run test:dev
```

---

## API

### `POST /chat`

Envia uma pergunta ao gateway de roteamento.

**Request**

```http
POST /chat
Content-Type: application/json

{
  "question": "What is rate limiting?"
}
```

**Response (200)**

```json
{
  "model": "cohere/north-mini-code-20260617:free",
  "content": "Rate limiting is a technique used to control..."
}
```

**Validações**

- `question` é obrigatório
- `question` deve ter no mínimo 5 caracteres

**Erros**

- `400` — body inválido (validação do Fastify)
- `500` — erro ao chamar a OpenRouter (ex.: rate limit 429)

### Exemplo com curl

```bash
curl -X POST http://localhost:3000/chat \
  -H "Content-Type: application/json" \
  -d '{"question":"What is rate limiting?"}'
```

---

## Testes automatizados

Os testes ficam em `tests/router.e2e.test.ts` e validam o roteamento via `app.inject()` — o Fastify simula a requisição HTTP **sem abrir porta de rede**.

### Cenários testados


| Teste                                           | Critério                | Objetivo                                               |
| ----------------------------------------------- | ----------------------- | ------------------------------------------------------ |
| `routes to cheapest model by default`           | `sort.by: 'price'`      | Verificar roteamento para o modelo mais barato         |
| `routes to highest throughput model by default` | `sort.by: 'throughput'` | Verificar roteamento para o modelo de maior throughput |


### Por que os testes chamam a API real?

Nesta fase, os testes são **E2E integrados** — eles batem na OpenRouter de verdade. Isso valida o fluxo completo, mas traz implicações:

- Exige `OPENROUTER_API_KEY` configurada
- Depende de conexão com a internet
- Modelos `:free` podem falhar com **429 (rate limit)**
- A OpenRouter pode retornar slugs versionados (ex.: `cohere/north-mini-code-20260617:free` em vez de `cohere/north-mini-code:free`)

> Em fases futuras, você pode evoluir para **mocks** e tornar os testes 100% determinísticos.

---

## Arquivos principais explicados

### `src/config.ts`

Centraliza toda a configuração:

- API key da OpenRouter
- Lista de modelos candidatos
- Parâmetros da geração (`temperature`, `maxTokens`, `systemPrompt`)
- Estratégia de roteamento (`provider.sort`)

### `src/openrouterService.ts`

Encapsula a comunicação com a OpenRouter:

- Cria o client SDK
- Monta a requisição `chat.send`
- Retorna `{ model, content }` normalizado

### `src/server.ts`

Define o servidor Fastify:

- Rota `POST /chat`
- Validação de schema no body
- Tratamento básico de erros

### `src/index.ts`

Entry point que:

1. Instancia o `OpenRouterService`
2. Cria o servidor Fastify
3. Escuta na porta `3000`

---

## Troubleshooting

### `OPENROUTER_API_KEY is not set in env variables`

- Verifique se o `.env` existe na **raiz** do projeto
- Confirme que a variável está definida: `OPENROUTER_API_KEY=sk-or-v1-...`
- Os scripts usam `--env-file .env` — o arquivo precisa estar no diretório correto

### `429 — temporarily rate-limited upstream`

Modelos `:free` compartilham rate limit entre todos os usuários. Soluções:

- Aguardar alguns segundos e tentar novamente
- Trocar para outro modelo `:free` menos congestionado
- Adicionar chave própria (BYOK) no painel da OpenRouter
- Implementar retry/fallback manual (evolução futura)

### `EADDRINUSE: address already in use 3000`

Outro processo já está usando a porta 3000 (provavelmente um `pnpm run dev` anterior). Encerre o processo ou use outra porta.

### Testes falham com modelo diferente do esperado

A OpenRouter pode:

- Retornar slugs com sufixo de versão (`-20260617`)
- Escolher outro endpoint quando dois modelos `:free` empata em preço
- Fazer fallback se o modelo preferido estiver indisponível

Atualize os modelos em `config.ts` e alinhe as expectativas dos testes com os modelos atuais do catálogo OpenRouter.

### `[ERR_PNPM_IGNORED_BUILDS]`

Execute:

```bash
pnpm approve-builds
```

---

## Conceitos-chave desta fase


| Conceito          | O que significa                                                        |
| ----------------- | ---------------------------------------------------------------------- |
| **Multi-modelo**  | Enviar uma lista de modelos numa única requisição                      |
| **Fallback**      | Se um modelo/provedor falha, tentar o próximo da lista                 |
| **Provider sort** | Critério para escolher o melhor endpoint (preço, throughput, latência) |
| **Gateway**       | Camada HTTP que abstrai a complexidade da OpenRouter para o cliente    |
| **Teste E2E**     | Validar o fluxo completo (HTTP → serviço → API externa)                |
| **app.inject()**  | Simular requisições HTTP no Fastify sem abrir porta                    |


---

---

## Referências

- [OpenRouter — Documentação](https://openrouter.ai/docs)
- [OpenRouter — Modelos disponíveis](https://openrouter.ai/models)
- [OpenRouter SDK (TypeScript)](https://www.npmjs.com/package/@openrouter/sdk)
- [Fastify — Documentação](https://fastify.dev/)
- [Node.js Test Runner](https://nodejs.org/api/test.html)

---

## Licença

ISC