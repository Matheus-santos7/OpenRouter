import Fastify, { type FastifyError } from 'fastify'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import { timingSafeEqual } from 'node:crypto'
import type { Redis } from 'ioredis'
import { getAvailableModels, getDefaultModels } from './config.ts'
import { OpenRouterService } from './openrouterService.ts'
import { ApiError, mapProviderError } from './errors.ts'

const MAX_MODELS_PER_REQUEST = 3
// Reserva de todo pedido: se o modelo escolhido falhar (ex.: 429 do provedor free),
// a OpenRouter cai para o meta-router grátis em vez de devolver erro.
const FALLBACK_MODEL = 'openrouter/free'

function withFallback(models: string[] | undefined): string[] | undefined {
    if (!models || models.includes(FALLBACK_MODEL) || models.length >= MAX_MODELS_PER_REQUEST) {
        return models
    }
    return [...models, FALLBACK_MODEL]
}

async function resolveRequestedModels(models: unknown): Promise<string[] | undefined> {
    if (models === undefined) {
        return undefined
    }

    if (!Array.isArray(models) || models.length === 0) {
        throw new ApiError(
            400,
            'validation_error',
            'Campo models deve ser um array com pelo menos 1 modelo.'
        )
    }

    if (models.length > MAX_MODELS_PER_REQUEST) {
        throw new ApiError(
            400,
            'validation_error',
            `OpenRouter aceita no máximo ${MAX_MODELS_PER_REQUEST} modelos por request.`
        )
    }

    const allowed = new Set(await getAvailableModels())
    const requested: string[] = []

    for (const model of models) {
        if (typeof model !== 'string' || !model.trim()) {
            throw new ApiError(
                400,
                'validation_error',
                'Cada item de models deve ser uma string não vazia.'
            )
        }
        const slug = model.trim()
        if (!allowed.has(slug)) {
            throw new ApiError(
                400,
                'validation_error',
                `Modelo não permitido: ${slug}`
            )
        }
        if (!requested.includes(slug)) {
            requested.push(slug)
        }
    }

    return requested
}

type ServerOptions = {
    corsOrigin: string
    rateLimitMax?: number
    /** Quando definido, só quem envia `x-gateway-token` (o BFF do Next) passa; /health fica aberto. */
    gatewayToken?: string
    /** Contador do rate limit compartilhado entre instâncias serverless; sem ele, fica em memória. */
    redis?: Redis
}

function tokenMatches(received: unknown, expected: string): boolean {
    if (typeof received !== 'string') return false
    const a = Buffer.from(received)
    const b = Buffer.from(expected)
    return a.length === b.length && timingSafeEqual(a, b)
}

const apiErrorResponseSchema = {
    type: 'object',
    required: ['error', 'message', 'statusCode'],
    properties: {
        error: { type: 'string' },
        message: { type: 'string' },
        statusCode: { type: 'number' },
    },
} as const

export const createServer = async (
    routerService: OpenRouterService,
    options: ServerOptions
) => {
    const app = Fastify({ logger: true, trustProxy: true })
    const { gatewayToken } = options

    // Hook global roda antes do rate limit: chamada direta (sem token) nem consome cota.
    if (gatewayToken) {
        app.addHook('onRequest', async (request, reply) => {
            if (request.routeOptions.url === '/health') return
            if (!tokenMatches(request.headers['x-gateway-token'], gatewayToken)) {
                return reply.code(401).send({
                    error: 'unauthorized',
                    message: 'Acesso direto à API não é permitido. Use o site.',
                    statusCode: 401,
                })
            }
        })
    }

    await app.register(rateLimit, {
        max: options.rateLimitMax ?? 20,
        timeWindow: '1 minute',
        redis: options.redis,
        skipOnError: true, // Redis fora do ar não derruba a demo
        // A Vercel reescreve o x-forwarded-for: aqui ele seria o IP do BFF, igual para todo visitante.
        // O IP real vem em x-client-ip, confiável só porque a request passou pelo token acima.
        keyGenerator: (request) => {
            const clientIp = request.headers['x-client-ip']
            return gatewayToken && typeof clientIp === 'string' && clientIp ? clientIp : request.ip
        },
    })

    app.register(cors, {
        origin: options.corsOrigin,
        methods: ['GET', 'POST'],
    })

    app.get('/health', async () => ({
        status: 'ok',
        service: 'smart-model-router-gateway',
        timestamp: new Date().toISOString(),
    }))

    app.get('/models', async () => ({
        models: await getAvailableModels(),
        defaults: await getDefaultModels(),
        maxPerRequest: MAX_MODELS_PER_REQUEST,
    }))

    app.post('/chat', {
        schema: {
            body: {
                type: 'object',
                required: ['question'],
                properties: {
                    question: { type: 'string', minLength: 5, maxLength: 4000 },
                    models: {
                        type: 'array',
                        minItems: 1,
                        maxItems: MAX_MODELS_PER_REQUEST,
                        items: { type: 'string', minLength: 1 },
                    },
                },
            },
            response: {
                200: {
                    type: 'object',
                    required: ['model', 'content', 'routing', 'latencyMs'],
                    properties: {
                        model: { type: 'string' },
                        latencyMs: { type: 'number' },
                        content: { type: 'string' },
                        usage: {
                            anyOf: [
                                {
                                    type: 'object',
                                    required: ['promptTokens', 'completionTokens', 'totalTokens'],
                                    properties: {
                                        promptTokens: { type: 'number' },
                                        completionTokens: { type: 'number' },
                                        totalTokens: { type: 'number' },
                                    },
                                },
                                { type: 'null' },
                            ],
                        },
                        routing: {
                            type: 'object',
                            required: ['sortBy', 'partition', 'reason'],
                            properties: {
                                sortBy: { type: 'string' },
                                partition: { type: 'string' },
                                reason: { type: 'string' },
                                selectedProvider: { type: 'string' },
                                fallbackUsed: { type: 'boolean' },
                                openrouter: {
                                    type: 'object',
                                    additionalProperties: true,
                                    nullable: true,
                                },
                            },
                        },
                    },
                },
                400: apiErrorResponseSchema,
                401: apiErrorResponseSchema,
                403: apiErrorResponseSchema,
                404: apiErrorResponseSchema,
                429: apiErrorResponseSchema,
                500: apiErrorResponseSchema,
                502: apiErrorResponseSchema,
                503: apiErrorResponseSchema,
            },
        },
    }, async (request, reply) => {
        try {
            const body = request.body as { question: string; models?: string[] }
            const models = await resolveRequestedModels(body.models)
            // Com reserva, o modelo pedido vem sempre primeiro: a reserva só entra se ele falhar.
            const response = models
                ? await routerService.generate(body.question, withFallback(models), 'model')
                : await routerService.generate(body.question)
            return reply.send(response)
        } catch (error) {
            const apiError = mapProviderError(error)
            request.log.error({ err: error }, 'Error handling /chat request')
            return reply.code(apiError.statusCode).send(apiError.toJSON())
        }
    })

    app.setErrorHandler((error: FastifyError, request, reply) => {
        if (error instanceof ApiError) {
            return reply.code(error.statusCode).send(error.toJSON())
        }

        if (error.statusCode === 429) {
            return reply.code(429).send({
                error: 'rate_limit_exceeded',
                message: 'Muitas perguntas em pouco tempo. Aguarde 1 minuto e tente de novo.',
                statusCode: 429,
            })
        }

        if (error.validation) {
            return reply.code(400).send({
                error: 'validation_error',
                message: 'Corpo da requisição inválido.',
                statusCode: 400,
            })
        }

        request.log.error({ err: error }, 'Unhandled server error')
        return reply.code(500).send({
            error: 'internal_server_error',
            message: 'Erro interno do servidor.',
            statusCode: 500,
        })
    })

    return app
}
