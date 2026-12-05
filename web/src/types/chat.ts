export type ChatRequest = {
    question: string
    models?: string[]
}

export type ModelsResponse = {
    models: string[]
    defaults: string[]
    maxPerRequest: number
}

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
    fallbackUsed: boolean
    sortBy: string
    partition: string
    reason: string
    selectedProvider?: string
    openrouter?: OpenRouterRoutingMetadata | null
}

export type ChatResponse = {
    model: string
    latencyMs: number
    content: string
    routing: RoutingInfo
    usage: {
        promptTokens: number
        completionTokens: number
        totalTokens: number
    } | null
}

export type ApiErrorResponse = {
    error: string
    message: string
    statusCode: number
}

export type ModelResult =
    | {
          requestedModel: string
          ok: true
          response: ChatResponse
      }
    | {
          requestedModel: string
          ok: false
          error: string
      }
