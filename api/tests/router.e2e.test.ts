import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from '../src/http.ts'
import { config, getAvailableModels } from '../src/config.ts'
import { type LLMResponse, OpenRouterService, isFallback } from '../src/openrouterService.ts'

function assertModelMatches(actual: string, expected: string) {
    // `openrouter/free` é um meta-router: a OpenRouter devolve o modelo free resolvido.
    if (expected === 'openrouter/free') {
        assert.ok(
            actual.length > 0 && actual !== 'openrouter/free',
            `Expected a resolved free model from openrouter/free, got ${actual}`
        )
        return
    }

    const base = expected.replace(/:free$/, '')
    assert.ok(
        actual === expected ||
            actual.startsWith(`${base}-`) ||
            actual.startsWith(base) ||
            actual.startsWith(`${base}:`),
        `Expected model matching ${expected}, got ${actual}`
    )
}

test('GET /health returns ok', async () => {
    const app = await createServer(new OpenRouterService(), { corsOrigin: '*' })
    const response = await app.inject({ method: 'GET', url: '/health' })

    assert.equal(response.statusCode, 200)
    const body = response.json() as { status: string; service: string }
    assert.equal(body.status, 'ok')
    assert.equal(body.service, 'smart-model-router-gateway')
})

test('routes to cheapest model by default', async () => {
    const priceModel = config.models[0]
    const customConfig = {
        ...config,
        models: [priceModel],
        provider: {
            ...config.provider,
            sort: {
                ...config.provider.sort,
                by: 'price' as const,
            },
        },
    }
    const routerService = new OpenRouterService(customConfig)
    const app = await createServer(routerService, { corsOrigin: '*' })

    const response = await app.inject({
        method: 'POST',
        url: '/chat',
        body: { question: 'What is rate limiting?' },
    })

    assert.equal(response.statusCode, 200)
    const body = response.json() as LLMResponse
    assertModelMatches(body.model, priceModel)
    assert.ok(body.content.length > 0)
    assert.equal(body.routing.sortBy, 'price')
    assert.ok(body.routing.reason.length > 0)
})

test('routes to highest throughput model by default', async () => {
    const throughputModel = config.models[1]
    const customConfig = {
        ...config,
        models: [throughputModel],
        provider: {
            ...config.provider,
            sort: {
                ...config.provider.sort,
                by: 'throughput' as const,
            },
        },
    }
    const routerService = new OpenRouterService(customConfig)
    const app = await createServer(routerService, { corsOrigin: '*' })

    const response = await app.inject({
        method: 'POST',
        url: '/chat',
        body: { question: 'What is rate limiting?' },
    })

    assert.equal(response.statusCode, 200)
    const body = response.json() as LLMResponse
    assertModelMatches(body.model, throughputModel)
    assert.ok(body.content.length > 0)
    assert.equal(body.routing.sortBy, 'throughput')
    assert.ok(body.routing.reason.length > 0)
})

test('returns 400 for invalid question', async () => {
    const app = await createServer(new OpenRouterService(), { corsOrigin: '*' })
    const response = await app.inject({
        method: 'POST',
        url: '/chat',
        body: { question: 'hey' },
    })

    assert.equal(response.statusCode, 400)
})

test('rate limit returns 429 after the per-IP limit', async () => {
    const app = await createServer(new OpenRouterService(), { corsOrigin: '*', rateLimitMax: 2 })
    const hit = () => app.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-for': '203.0.113.7' } })

    assert.equal((await hit()).statusCode, 200)
    assert.equal((await hit()).statusCode, 200)
    const blocked = await hit()
    assert.equal(blocked.statusCode, 429)
    assert.equal(blocked.json().error, 'rate_limit_exceeded')
})

test('available models come from the free text catalog and fail open', async () => {
    const [kept, retired] = config.models
    const expired = Number.MAX_SAFE_INTEGER // força ignorar qualquer cache de testes anteriores
    const text = { output_modalities: ['text'] }
    const down = (async () => { throw new Error('offline') }) as typeof fetch
    const catalog = (async () =>
        Response.json({
            data: [
                ...config.models.filter((m) => m !== retired).map((id) => ({ id, architecture: text })),
                { id: 'acme/novo-modelo:free', architecture: text },
                { id: 'acme/pago', architecture: text },
                { id: '~acme/alias:free', architecture: text },
                { id: 'acme/musica:free', architecture: { output_modalities: ['audio'] } },
            ],
        })) as typeof fetch

    assert.deepEqual(await getAvailableModels(down, expired), [...new Set(config.models)], 'catálogo fora do ar: usa os padrões')

    const live = await getAvailableModels(catalog, expired)
    assert.equal(live[0], kept, 'padrões vêm primeiro')
    assert.ok(live.includes('acme/novo-modelo:free'), 'modelo grátis novo aparece sozinho')
    assert.ok(!live.includes(retired), `${retired} deveria sumir quando sai do catálogo`)
    for (const blocked of ['acme/pago', '~acme/alias:free', 'acme/musica:free']) {
        assert.ok(!live.includes(blocked), `${blocked} não deveria aparecer`)
    }
})

test('gateway token blocks direct calls but keeps /health open', async () => {
    const app = await createServer(new OpenRouterService(), { corsOrigin: '*', gatewayToken: 'segredo' })

    assert.equal((await app.inject({ method: 'GET', url: '/health' })).statusCode, 200)
    const direct = await app.inject({ method: 'GET', url: '/models' })
    assert.equal(direct.statusCode, 401)
    assert.equal(direct.json().error, 'unauthorized')
    assert.equal((await app.inject({ method: 'GET', url: '/models', headers: { 'x-gateway-token': 'errado' } })).statusCode, 401)
    assert.equal((await app.inject({ method: 'GET', url: '/models', headers: { 'x-gateway-token': 'segredo' } })).statusCode, 200)
})

test('rate limit counts each visitor IP sent by the BFF separately', async () => {
    const app = await createServer(new OpenRouterService(), { corsOrigin: '*', gatewayToken: 'segredo', rateLimitMax: 1 })
    const fromBff = (clientIp: string) =>
        app.inject({ method: 'GET', url: '/health', headers: { 'x-gateway-token': 'segredo', 'x-client-ip': clientIp } })

    assert.equal((await fromBff('198.51.100.1')).statusCode, 200)
    assert.equal((await fromBff('198.51.100.2')).statusCode, 200, 'outro visitante tem a própria cota')
    assert.equal((await fromBff('198.51.100.1')).statusCode, 429)
})

test('isFallback detects when a backup model answered', () => {
    assert.equal(isFallback('google/gemma-4-31b-it:free', 'google/gemma-4-31b-it:free'), false)
    assert.equal(isFallback('nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3-ultra-550b-a55b-20260604:free'), false, 'sufixo de versão não é fallback')
    assert.equal(isFallback('google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-lightning:free'), true)
    assert.equal(isFallback('openrouter/free', 'liquid/lfm-3-1.7b:free'), false, 'meta-router resolvendo não é fallback')
})

test('POST /chat sends openrouter/free as backup for the chosen model', async () => {
    const calls: Array<string[] | undefined> = []
    const partitions: Array<string | undefined> = []
    const fakeService = {
        generate: async (_question: string, models?: string[], partition?: string) => {
            calls.push(models)
            partitions.push(partition)
            return {
                model: 'nvidia/nemotron-3.5-lightning:free',
                content: 'oi',
                latencyMs: 42,
                usage: null,
                routing: { sortBy: 'throughput', partition: 'none', reason: 'teste', fallbackUsed: true },
            } satisfies LLMResponse
        },
    } as unknown as OpenRouterService
    const app = await createServer(fakeService, { corsOrigin: '*' })
    const [chosen] = config.models.filter((m) => m !== 'openrouter/free')

    const res = await app.inject({ method: 'POST', url: '/chat', payload: { question: 'pergunta de teste', models: [chosen] } })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(calls[0], [chosen, 'openrouter/free'])
    assert.equal(partitions[0], 'model', 'modelo pedido primeiro; reserva só em falha')
    assert.equal(res.json().latencyMs, 42)
    assert.equal(res.json().routing.fallbackUsed, true)
})
