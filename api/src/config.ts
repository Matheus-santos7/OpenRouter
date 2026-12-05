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
    maxTokens: Number(process.env.MAX_TOKENS ?? 2048),
    systemPrompt: process.env.SYSTEM_PROMPT ?? 'You are a helpful assistant.',
    provider: {
        sort: {
            by: (process.env.PROVIDER_SORT as ProviderSortBy | undefined) ?? 'throughput',
            partition: 'none',
        },
    },
}

const CATALOG_URL = 'https://openrouter.ai/api/v1/models'
const CATALOG_TTL_MS = 10 * 60 * 1000
let catalog: { freeTextModels: string[]; fetchedAt: number } | null = null

type CatalogModel = { id: string; architecture?: { output_modalities?: string[] } }

/**
 * Modelos grátis de texto do catálogo: sufixo `:free` (o preço zero sozinho não basta,
 * modelos em teste ficam de graça por um tempo e depois cobram), sem aliases `~` e sem
 * modelos que não geram texto (ex.: música).
 */
export function pickFreeTextModels(models: CatalogModel[]): string[] {
    return models
        .filter(({ id }) => (id.endsWith(':free') || id === 'openrouter/free') && !id.startsWith('~'))
        .filter(({ architecture }) => architecture?.output_modalities?.includes('text') ?? true)
        .map(({ id }) => id)
}

/**
 * Modelos que a demo aceita: todos os grátis de texto do catálogo atual da OpenRouter,
 * com os padrões de `config.models` primeiro. Modelos :free são aposentados sem aviso,
 * então a lista vem do catálogo (cache de 10 min). Falha aberta: se o catálogo não
 * responder, usa só `config.models`.
 */
export async function getAvailableModels(
    fetcher: typeof fetch = fetch,
    now = Date.now()
): Promise<string[]> {
    const defaults = [...new Set(config.models)]

    if (!catalog || now - catalog.fetchedAt > CATALOG_TTL_MS) {
        try {
            const res = await fetcher(CATALOG_URL, { signal: AbortSignal.timeout(3000) })
            if (!res.ok) throw new Error(`catalog status ${res.status}`)
            const body = (await res.json()) as { data: CatalogModel[] }
            catalog = { freeTextModels: pickFreeTextModels(body.data), fetchedAt: now }
        } catch {
            return defaults
        }
    }

    const live = catalog!.freeTextModels
    if (live.length === 0) return defaults
    const liveDefaults = defaults.filter((model) => live.includes(model))
    return [...liveDefaults, ...live.filter((model) => !defaults.includes(model)).sort()]
}

/** Modelos que a tela já mostra ativos: os padrões que ainda existem no catálogo. */
export async function getDefaultModels(fetcher: typeof fetch = fetch): Promise<string[]> {
    const available = await getAvailableModels(fetcher)
    return config.models.filter((model) => available.includes(model))
}
