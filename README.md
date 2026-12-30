# Smart Model Router

**🚀 Demo ao vivo: [smart-model-router.vercel.app](https://smart-model-router.vercel.app)**: escolha até 3 entre todos os modelos grátis da OpenRouter e compare resposta, provedor, latência e fallback.

![Demo do Smart Model Router comparando 3 modelos](docs/demo.png)

`TypeScript` · `Next.js 15` · `Fastify 5` · `OpenRouter SDK` · `Vercel`

> Projeto do curso **IA Aplicada para Devs**, Módulo 01 (OpenRouter na Prática). A base veio das aulas; eu fiz o deploy, o rate limit e a documentação.
>
> A demo pública usa só modelos `:free` (custo zero) e limita cada IP a 20 requisições/min.

Projeto educacional do **Módulo 01 — OpenRouter na Prática**.

Objetivo: entender, na prática, como um produto real escolhe modelos de IA, mede custo em tokens, faz fallback quando um endpoint falha e expõe isso com segurança para o frontend.

> Os diagramas abaixo usam [Mermaid](https://mermaid.js.org/). No GitHub e em muitos editores (incluindo preview do Cursor/VS Code) eles renderizam como fluxogramas.

---

## Visão geral da operação

```mermaid
flowchart LR
    U[Usuário / Browser] -->|pergunta + modelos ativos| W[Next.js web :3000]
    W -->|BFF proxy| A[Fastify api :3001]
    A -->|OpenRouter SDK + API key| O[OpenRouter]
    O -->|roteia| P1[Provedor A]
    O -->|roteia| P2[Provedor B]
    O -->|roteia| P3[Provedor N]
    P1 --> LLM[LLM]
    P2 --> LLM
    P3 --> LLM
    LLM -->|texto + usage + metadata| O
    O --> A
    A --> W
    W -->|cards por IA| U
```

| Camada | Pasta | Papel |
|---|---|---|
| UI | `web/` | Chips de modelo, pergunta, cards de resposta |
| BFF | `web/src/app/api/*` | Proxy seguro; sem chave no browser |
| Gateway | `api/` | Validação, allowlist, OpenRouter SDK |
| Rede de modelos | OpenRouter | Fallback, sort, provedores |

---

## Fluxograma 1 — Request completo (sequência)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuário
    participant UI as ChatForm
    participant BFF as Next /api/chat
    participant API as Fastify /chat
    participant OR as OpenRouter
    participant LLM as Provedor/LLM

    U->>UI: Digita pergunta e ativa modelos
    UI->>BFF: POST { question, models: [slug] }
    Note over UI,BFF: 1 request por modelo ativo
    BFF->>API: POST /chat (mesma payload)
    API->>API: Valida question + allowlist
    API->>OR: chat.send(models, messages, provider.sort)
    OR->>LLM: Encaminha para endpoint
    LLM-->>OR: completion + usage
    OR-->>API: model, content, usage, openrouter_metadata
    API-->>BFF: JSON normalizado
    BFF-->>UI: JSON
    UI-->>U: Card com modelo, tokens e resposta
```

---

## Fluxograma 2 — Onde a chave fica (segurança)

```mermaid
flowchart TB
    subgraph Browser["Browser — NÃO tem a key"]
        UI[ChatForm]
    end

    subgraph Next["Next.js BFF"]
        R1["/api/models"]
        R2["/api/chat"]
    end

    subgraph Fastify["API Fastify"]
        CFG["config.ts<br/>OPENROUTER_API_KEY"]
        SVC[openrouterService]
    end

    UI --> R1
    UI --> R2
    R1 -->|"API_URL"| Fastify
    R2 -->|"API_URL"| Fastify
    CFG --> SVC
    SVC -->|"Authorization: Bearer …"| OR[OpenRouter]

    style Browser fill:#f8fafc,stroke:#64748b
    style CFG fill:#fef3c7,stroke:#d97706
```

Regra de ouro: a `OPENROUTER_API_KEY` existe só em `api/.env`. O browser chama apenas rotas do próprio Next (`/api/*`).

---

## Fluxograma 3 — Comparar várias IAs na UI

```mermaid
flowchart TD
    A[Abrir http://localhost:3000] --> B[GET /api/models]
    B --> C[Renderiza chips da allowlist]
    C --> D{Usuário ativa/desativa modelos}
    D --> E[Escreve pergunta 5–4000 chars]
    E --> F{Pelo menos 1 modelo ativo?}
    F -->|Não| G[Botão desabilitado]
    F -->|Sim| H[Clique em Enviar]
    H --> I[Promise.all: 1 POST por modelo]
    I --> J1[models: modelo-1]
    I --> J2[models: modelo-2]
    I --> J3[models: modelo-N]
    J1 --> K[Card 1: ok ou erro]
    J2 --> L[Card 2: ok ou erro]
    J3 --> M[Card N: ok ou erro]
```

Assim a mesma pergunta gera **N respostas independentes** para comparar qualidade, tokens e falhas (ex.: 429 em um modelo free).

---

## Fluxograma 4 — Fallback na OpenRouter

```mermaid
flowchart TD
    A[Lista models no request] --> B[Tentativa 1: modelo/provedor preferido]
    B --> C{Sucesso?}
    C -->|Sim| D["Resposta<br/>attempt = 1"]
    C -->|Não<br/>429 / 5xx / indisponível| E[Tentativa 2: próximo candidato]
    E --> F{Sucesso?}
    F -->|Sim| G["Resposta<br/>attempt > 1 = fallback"]
    F -->|Não| H[Próximo candidato ou erro final]

    subgraph Critérios["provider.sort"]
        P[price]
        T[throughput]
        L[latency]
    end

    Critérios -.-> B
```

| Campo na resposta | Significado |
|---|---|
| `routing.openrouter.strategy` | Ex.: `fallback` ou `direct` |
| `routing.openrouter.attempt` | `1` = primeira ok; `>1` = houve fallback |
| `routing.selectedProvider` | Provedor que atendeu |
| `usage.promptTokens` | Tokens enviados |
| `usage.completionTokens` | Tokens gerados |

---

## Fluxograma 5 — Tokens na operação

```mermaid
flowchart LR
    S[SYSTEM_PROMPT] --> P[Prompt total]
    Q[Pergunta do usuário] --> P
    P -->|promptTokens| M[Modelo]
    M -->|completionTokens| R[Resposta]
    P --> T[totalTokens]
    R --> T
    T --> UI[Badge na UI]
```

---

## O que este projeto ensina

1. O que é um **gateway de LLM** e por que a chave não fica no browser  
2. Diferença entre **modelo**, **provedor** e **endpoint**  
3. O que são **tokens** e por que importam para custo e latência  
4. Como a **OpenRouter** unifica dezenas de modelos  
5. **Fallback**, **sort** (`price` / `throughput` / `latency`) e metadata  
6. Papel do **BFF** no Next.js  
7. Como **comparar** respostas de várias IAs na mesma pergunta  

---

## Conhecimentos básicos

### LLM

Modelo treinado para prever o próximo token. Neste app: Nemotron, Gemma e o meta-router `openrouter/free`. Você não integra cada provedor à mão — a OpenRouter encaminha.

### Token

| Campo | Significado |
|---|---|
| `promptTokens` | Enviados (system + pergunta) |
| `completionTokens` | Gerados na resposta |
| `totalTokens` | Soma |

### Modelo × provedor × endpoint

| Conceito | Exemplo |
|---|---|
| Modelo | `openrouter/free` |
| Provedor | Nvidia, Google AI Studio, … |
| Endpoint | Combinação modelo + provedor disponível agora |

### Monorepo

| Pasta | Stack | Papel |
|---|---|---|
| `api/` | Fastify + OpenRouter SDK | Gateway |
| `web/` | Next.js 15 + React 19 | UI + BFF |

---

## Arquitetura de pastas e rotas

```mermaid
flowchart TB
    subgraph web["web/ :3000"]
        PAGE[page.tsx → ChatForm]
        M["GET /api/models"]
        C["POST /api/chat"]
    end

    subgraph api["api/ :3001"]
        H["GET /health"]
        GM["GET /models"]
        CH["POST /chat"]
        ORS[openrouterService.ts]
    end

    PAGE --> M
    PAGE --> C
    M --> GM
    C --> CH
    CH --> ORS
    ORS --> OR[OpenRouter API]
```

Lista padrão de modelos (`api/src/config.ts`):

- `nvidia/nemotron-3-ultra-550b-a55b:free`
- `openrouter/free`
- `google/gemma-4-31b-it:free`

---

## Setup

### Pré-requisitos

- Node.js 22.18 ou mais novo (a API roda TypeScript direto)
- pnpm
- Conta e chave em [OpenRouter](https://openrouter.ai/)

### Instalação

```bash
pnpm install

cp api/.env.example api/.env
# OPENROUTER_API_KEY=sk-or-...

cp web/.env.example web/.env.local
# API_URL=http://localhost:3001
```

### Desenvolvimento

```bash
pnpm dev
# web → http://localhost:3000
# api → http://localhost:3001
```

```bash
pnpm test   # E2E da API (usa a OpenRouter de verdade)
```

---

## API (resumo)

### `GET /models`

```json
{
  "models": ["nvidia/nemotron-3-ultra-550b-a55b:free", "..."],
  "defaults": ["nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free", "..."],
  "maxPerRequest": 3
}
```

`models` traz todos os modelos grátis de texto do catálogo da OpenRouter; `defaults` são os que já aparecem ativos na tela.

### `POST /chat`

```json
{
  "question": "O que é rate limiting?",
  "models": ["openrouter/free"]
}
```

`models` é opcional: no máximo 3, e todos precisam estar na lista do `GET /models`. A resposta traz `model`, `content`, `usage`, `routing` e `latencyMs`. Detalhes em [`api/README.md`](./api/README.md).

### Erros

```mermaid
flowchart LR
    E400[400 validação / allowlist]
    E429[429 rate limit free]
    E503[503 API unreachable no BFF]
    E404[404 provedor/modelo]
```

Exemplo 429:

```json
{
  "error": "rate_limit_exceeded",
  "message": "O modelo está temporariamente indisponível...",
  "statusCode": 429
}
```

---

## Variáveis de ambiente

### API (`api/.env`)

| Variável | Descrição | Padrão |
|---|---|---|
| `OPENROUTER_API_KEY` | Chave OpenRouter | obrigatória |
| `PORT` | Porta | `3001` |
| `CORS_ORIGIN` | Origem CORS | `http://localhost:3000` |
| `PROVIDER_SORT` | `price` \| `throughput` \| `latency` | `throughput` |
| `TEMPERATURE` | Criatividade | `0.1` |
| `MAX_TOKENS` | Limite de saída | `2048` |
| `SYSTEM_PROMPT` | System prompt | `You are a helpful assistant.` |
| `HTTP_REFERER` | Site informado à OpenRouter | `http://pos-ia.com` |
| `APP_TITLE` | Nome do app informado à OpenRouter | `SmartModelRouterGateway` |
| `GATEWAY_TOKEN` | Se definido, só aceita chamadas do site (veja [Deploy](#deploy)) | vazio |
| `REDIS_URL` ou `KV_URL` | Guarda o contador do rate limit | em memória |

### Web (`web/.env.local`)

| Variável | Descrição | Padrão |
|---|---|---|
| `API_URL` | URL do Fastify | `http://localhost:3001` |
| `GATEWAY_TOKEN` | O mesmo valor definido na API | vazio |

---

## Aplicação em um produto real

### Exemplo: SAC de e-commerce

```mermaid
flowchart TB
    C[Cliente no chat da loja] --> APP[App / Widget]
    APP --> BFF[BFF da empresa]
    BFF --> G[Smart Model Router<br/>este padrão]
    G --> OR[OpenRouter]

    OR -->|FAQ / tracking| CHEAP[Modelo barato ou :free]
    OR -->|chargeback / jurídico| STRONG[Modelo forte pago]
    OR -->|provedor fora| FB[Fallback para próximo modelo]

    CHEAP --> OUT[Resposta + usage]
    STRONG --> OUT
    FB --> OUT
    OUT --> OBS[Logs / tokens / health]
```

| Necessidade | Como este padrão ajuda |
|---|---|
| Atendimento 24/7 | Gateway `/chat` + system prompt da loja |
| Controlar custo | Medir `promptTokens` / `completionTokens` |
| Alta disponibilidade | Fallback na lista `models` |
| Pico (Black Friday) | `PROVIDER_SORT=throughput` ou `latency` |
| Segurança | BFF + chave só no servidor + allowlist |
| Qualidade | Comparar 2–3 IAs na mesma pergunta antes de “promover” um modelo |

Outros usos: **EduTech** (tutor barato vs avançado), **fintech** (triagem de tickets), **SaaS B2B** (tokens por tenant), **chat interno** (allowlist de segurança).

---

## Estrutura do repositório

```
.
├── api/
│   ├── src/
│   │   ├── config.ts
│   │   ├── errors.ts
│   │   ├── index.ts
│   │   ├── openrouterService.ts
│   │   └── http.ts
│   └── tests/
├── web/
│   └── src/
│       ├── app/api/chat/
│       ├── app/api/models/
│       ├── _components/chat-form.tsx
│       └── types/chat.ts
├── package.json
└── README.md
```

---

## Deploy

Dois projetos na Vercel, um para cada pasta:

```mermaid
flowchart LR
    DEV[pnpm dev local] --> WEB[Vercel · web/<br/>smart-model-router.vercel.app]
    DEV --> API[Vercel · api/ Fastify<br/>smart-model-router-api.vercel.app]
    WEB -->|"API_URL"| API
    API -->|"OPENROUTER_API_KEY"| OR[OpenRouter]
```

- **`web`**: `API_URL=https://smart-model-router-api.vercel.app`
- **`web`** e **`api`**: `GATEWAY_TOKEN` (gere com `openssl rand -hex 32`).
- **`api`**: `OPENROUTER_API_KEY` (marcada como *sensitive*). A Vercel detecta o Fastify pelo `src/index.ts`, que exporta um handler; localmente o mesmo arquivo chama `listen()`.
- **Proteção da demo:**
  - Só o site chama a API: o BFF envia um `x-gateway-token` (`GATEWAY_TOKEN`, o mesmo valor nos dois projetos) e a API responde 401 para quem chama direto. O `/health` continua aberto.
  - Rate limit de 20 req/min **por visitante**. A Vercel reescreve o `x-forwarded-for` na frente da API (ali ele seria o IP do BFF, igual para todo mundo), então o BFF repassa o IP real em `x-client-ip`, que só é confiável porque a chamada passou pelo token.
  - Com `REDIS_URL`/`KV_URL` (Upstash), o contador é compartilhado entre instâncias serverless; sem eles, fica em memória.
  - Allowlist só com modelos `:free`. Erros do provedor voltam com mensagem genérica, sem o corpo bruto (que contém IDs da conta).
- **Fallback de verdade:** cada pedido vai como `models: [modelo escolhido, "openrouter/free"]` com `provider.sort.partition = "model"`. Com `"none"` (o padrão deste projeto para a rota sem `models`), a OpenRouter ordena os endpoints de **todos** os modelos juntos e pode responder com a reserva mesmo com o modelo pedido saudável. Com `"model"`, o pedido vem primeiro e a reserva só entra em erro, 429 ou queda. A resposta traz `latencyMs` e `routing.fallbackUsed`, e a tela mostra o selo **↪ Fallback acionado**.
- **Todos os modelos grátis, direto do catálogo:** o `GET /models` lê o catálogo público da OpenRouter (cache de 10 min) e devolve todo modelo de texto com sufixo `:free` (o preço zero sozinho não basta: modelos em teste ficam de graça e depois cobram), sem aliases `~`. Os padrões de `config.models` vêm primeiro e já aparecem ativos; a tela limita a 3 por pergunta. Modelo aposentado some sozinho, e pedido de modelo fora dessa lista recebe 400. Se o catálogo não responder, a demo usa só os padrões. Um [smoke test diário](.github/workflows/smoke.yml) chama cada modelo padrão e falha se algum foi aposentado.

```bash
cd api && vercel deploy --prod
cd web && vercel deploy --prod
```

---

## Exercícios sugeridos

1. Mude `PROVIDER_SORT` e observe `routing.sortBy`  
2. Ative 1 modelo, depois 2 — compare tokens e qualidade  
3. Envie slug fora da allowlist → espere 400  
4. Pare a API → espere 503 no BFF  
5. Altere `config.ts` → chips devem mudar no reload  

---

## Documentação extra

- API em detalhe: [`api/README.md`](./api/README.md)
- OpenRouter: [https://openrouter.ai/docs](https://openrouter.ai/docs)

## Licença

ISC
