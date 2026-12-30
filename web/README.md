# Site do Smart Model Router

Interface em Next.js 15 para fazer a mesma pergunta a até 3 modelos e comparar as respostas. A visão geral do projeto está no [README da raiz](../README.md).

## Como rodar

A [API](../api/README.md) precisa estar no ar em `http://localhost:3001`.

```bash
pnpm install
cp .env.example .env.local
pnpm dev               # http://localhost:3000
```

| Variável | Para que serve |
| --- | --- |
| `API_URL` | Endereço da API |
| `GATEWAY_TOKEN` | O mesmo valor da API, quando ela exige o token |

Para rodar site e API juntos, use `pnpm dev` na raiz.

## Como funciona

O navegador nunca fala com a API nem vê a chave da OpenRouter. Ele chama as rotas do próprio site, que repassam o pedido com o token e o IP do visitante:

| Rota do site | Rota da API |
| --- | --- |
| `GET /api/models` | `GET /models` |
| `POST /api/chat` | `POST /chat` |

A tela envia um pedido por modelo ativo, então uma falha aparece só no cartão daquele modelo.
