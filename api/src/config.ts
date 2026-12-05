const requiredEnv = (key: string): string => {
    const value = process.env[key]
    if (!value) {
        throw new Error(`${key} is not set in environment variables`)
    }
    return value
}

export type ProviderSortBy = 'price' | 'throughput' | 'latency'
export type ProviderPartition = 'none' | 'model'

export type ModelConfig = {
    apiKey: string
    httpReferer: string
    xTitle: string
    port: number
    corsOrigin: string
    models: string[]
    temperature: number
    maxTokens: number
    systemPrompt: string
    provider: {
        sort: {
            by: ProviderSortBy
            partition: ProviderPartition
        }
    }
}

export const config: ModelConfig = {
    apiKey: requiredEnv('OPENROUTER_API_KEY'),
    httpReferer: process.env.HTTP_REFERER ?? 'http://pos-ia.com',
    xTitle: process.env.APP_TITLE ?? 'SmartModelRouterGateway',
    port: Number(process.env.PORT ?? 3001),
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    models: [
        // OpenRouter aceita no máximo 3 itens em `models` por request (fallback).
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        // meta-router: a OpenRouter escolhe um modelo grátis disponível (a lista :free muda com frequência).
        'openrouter/free',
        'google/gemma-4-31b-it:free',
    ],
    temperature: Number(process.env.TEMPERATURE ?? 0.1),
    maxTokens: Number(process.env.MAX_TOKENS ?? 10000),
    systemPrompt: process.env.SYSTEM_PROMPT ?? 'You are a helpful assistant.',
    provider: {
        sort: {
            by: (process.env.PROVIDER_SORT as ProviderSortBy | undefined) ?? 'throughput',
            partition: 'none',
        },
    },
}

/** Lista única de modelos permitidos (allowlist do gateway). */
export function getAvailableModels(): string[] {
    return [...new Set(config.models)]
}
