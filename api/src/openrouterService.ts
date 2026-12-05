import { AsyncLocalStorage } from 'node:async_hooks'
import { HTTPClient, OpenRouter } from '@openrouter/sdk'
import { config, type ModelConfig, type ProviderPartition, type ProviderSortBy } from './config.ts'
import { type ChatGenerationParams } from '@openrouter/sdk/models'

export type RoutingEndpoint = {
    provider: string
    model: string
    selected: boolean
}

export type OpenRouterRoutingMetadata = {
    requested?: string
    strategy?: string
    region?: string | null
    summary?: string
    attempt?: number
    isByok?: boolean
    endpoints?: {
        total: number
        available: RoutingEndpoint[]
    }
    attempts?: Array<{ provider: string; model: string; status: number }>
}

export type RoutingInfo = {
    /** true quando o modelo pedido falhou e quem respondeu foi um modelo de reserva da lista. */
    fallbackUsed: boolean
    sortBy: ProviderSortBy
    partition: ProviderPartition
    reason: string
    selectedProvider?: string
    openrouter?: OpenRouterRoutingMetadata | null
}

export type LLMResponse = {
    /** Tempo total da chamada à OpenRouter, medido no gateway. */
    latencyMs: number
    model: string
    content: string
    routing: RoutingInfo
    usage: {
        promptTokens: number
        completionTokens: number
        totalTokens: number
    } | null
}

type MetadataStore = {
    openrouter?: OpenRouterRoutingMetadata | null
}

const metadataStore = new AsyncLocalStorage<MetadataStore>()

function createHttpClient(): HTTPClient {
    const httpClient = new HTTPClient({
        fetcher: async (input, init) => {
            const response = await fetch(input, init)
            const store = metadataStore.getStore()
            if (store && response.ok) {
                try {
                    const body = (await response.clone().json()) as {
                        openrouter_metadata?: OpenRouterRoutingMetadata
                    }
                    store.openrouter = body.openrouter_metadata ?? null
                } catch {
                    store.openrouter = null
                }
            }
            return response
        },
    })

    httpClient.addHook('beforeRequest', (req) => {
        const headers = new Headers(req.headers)
        headers.set('X-OpenRouter-Metadata', 'enabled')
        return new Request(req, { headers })
    })

    return httpClient
}

function extractMessageContent(content: unknown): string {
    if (typeof content === 'string') {
        return content
    }
    if (content == null) {
        return ''
    }
    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (typeof part === 'string') {
                    return part
                }
                if (
                    part &&
                    typeof part === 'object' &&
                    'text' in part &&
                    typeof part.text === 'string'
                ) {
                    return part.text
                }
                return ''
            })
            .join('')
    }
    return ''
}

function buildRoutingReason(
    modelConfig: ModelConfig,
    metadata: OpenRouterRoutingMetadata | null | undefined,
    selectedProvider?: string
): string {
    const parts = [
        `Critério: ${modelConfig.provider.sort.by} (partition=${modelConfig.provider.sort.partition})`,
    ]

    if (metadata?.strategy) {
        parts.push(`estratégia OpenRouter: ${metadata.strategy}`)
    }
    if (metadata?.summary) {
        parts.push(metadata.summary)
    }
    if (selectedProvider) {
        parts.push(`provedor: ${selectedProvider}`)
    }
    if (metadata?.attempt && metadata.attempt > 1) {
        parts.push(`fallback na tentativa ${metadata.attempt}`)
    }
    if (!metadata) {
        parts.push('metadata indisponível (possível cache hit)')
    }

    return parts.join(' · ')
}

/**
 * O modelo que respondeu não é o pedido? Então a OpenRouter usou a reserva.
 * Compara sem o sufixo `:free` e aceita sufixos de versão (ex.: `-20260604`).
 * O meta-router `openrouter/free` sempre resolve para outro modelo, e isso não é fallback.
 */
export function isFallback(requested: string, answered: string): boolean {
    if (requested === 'openrouter/free') return false
    return !answered.startsWith(requested.replace(/:free$/, ''))
}

export class OpenRouterService {
    private client: OpenRouter
    private config: ModelConfig

    constructor(configOverride?: ModelConfig) {
        this.config = configOverride ?? config

        this.client = new OpenRouter({
            apiKey: this.config.apiKey,
            httpReferer: this.config.httpReferer,
            xTitle: this.config.xTitle,
            httpClient: createHttpClient(),
        })
    }

    /**
     * `partition` 'none' ordena endpoints de todos os modelos juntos (o mais rápido ganha);
     * 'model' tenta sempre o primeiro modelo e só usa os seguintes como fallback.
     */
    async generate(
        prompt: string,
        modelsOverride?: string[],
        partition: ProviderPartition = this.config.provider.sort.partition
    ): Promise<LLMResponse> {
        const routingConfig: ModelConfig = {
            ...this.config,
            provider: { sort: { ...this.config.provider.sort, partition } },
        }
        const models =
            modelsOverride && modelsOverride.length > 0
                ? modelsOverride
                : this.config.models

        return metadataStore.run({}, async () => {
            const startedAt = performance.now()
            const response = await this.client.chat.send({
                models,
                messages: [
                    { role: 'system', content: this.config.systemPrompt },
                    { role: 'user', content: prompt },
                ],
                stream: false,
                temperature: this.config.temperature,
                maxTokens: this.config.maxTokens,
                provider: routingConfig.provider as ChatGenerationParams['provider'],
            })
            const usage = response.usage
            const promptTokens = usage?.promptTokens ?? 0
            const completionTokens = usage?.completionTokens ?? 0
            const totalTokens = usage?.totalTokens ?? 0

            const store = metadataStore.getStore()
            const openrouter = store?.openrouter ?? null
            const selectedProvider = openrouter?.endpoints?.available?.find(
                (endpoint) => endpoint.selected
            )?.provider

            const content = extractMessageContent(
                response.choices.at(0)?.message.content
            )
            return {
                model: response.model,
                latencyMs: Math.round(performance.now() - startedAt),
                content,
                usage: usage ? {
                    promptTokens,
                    completionTokens,
                    totalTokens,
                } : null,
                routing: {
                    fallbackUsed: isFallback(models[0], response.model),
                    sortBy: this.config.provider.sort.by,
                    partition,
                    reason: buildRoutingReason(routingConfig, openrouter, selectedProvider),
                    selectedProvider,
                    openrouter,
                },
            }
        })
    }
}
