export type ApiErrorStatusCode = 400 | 401 | 403 | 404 | 429 | 500 | 502 | 503

export type ApiErrorBody = {
    error: string
    message: string
    statusCode: ApiErrorStatusCode
}

const ALLOWED_STATUS_CODES: readonly ApiErrorStatusCode[] = [
    400, 401, 403, 404, 429, 500, 502, 503,
]

function toApiErrorStatusCode(statusCode: number): ApiErrorStatusCode {
    return ALLOWED_STATUS_CODES.includes(statusCode as ApiErrorStatusCode)
        ? (statusCode as ApiErrorStatusCode)
        : 500
}

export class ApiError extends Error {
    readonly statusCode: ApiErrorStatusCode
    readonly error: string

    constructor(statusCode: ApiErrorStatusCode, error: string, message: string) {
        super(message)
        this.statusCode = statusCode
        this.error = error
    }

    toJSON(): ApiErrorBody {
        return {
            error: this.error,
            message: this.message,
            statusCode: this.statusCode,
        }
    }
}

export function mapProviderError(error: unknown): ApiError {
    if (error instanceof ApiError) {
        return error
    }

    const rawStatusCode =
        typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        typeof error.statusCode === 'number'
            ? error.statusCode
            : 500

    const statusCode = toApiErrorStatusCode(rawStatusCode)

    if (statusCode === 429) {
        return new ApiError(
            429,
            'rate_limit_exceeded',
            'O modelo está temporariamente indisponível por limite de uso. Tente novamente em instantes.'
        )
    }

    // A mensagem bruta do provedor pode conter IDs da conta; o detalhe fica só no log do servidor.
    return new ApiError(
        statusCode,
        'provider_error',
        'O modelo não respondeu agora. Tente outro modelo ou pergunte de novo em instantes.'
    )
}
