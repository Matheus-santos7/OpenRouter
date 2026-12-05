import { NextResponse } from 'next/server'
import type { ApiErrorResponse, ChatRequest } from '@/types/chat'
import { gatewayHeaders } from '@/lib/gateway'

const API_URL = process.env.API_URL ?? 'http://localhost:3001'

export async function POST(request: Request) {
    let body: ChatRequest

    try {
        body = await request.json()
    } catch {
        return NextResponse.json<ApiErrorResponse>(
            {
                error: 'invalid_json',
                message: 'Corpo da requisição deve ser JSON válido.',
                statusCode: 400,
            },
            { status: 400 }
        )
    }

    if (!body.question || body.question.trim().length < 5) {
        return NextResponse.json<ApiErrorResponse>(
            {
                error: 'validation_error',
                message: 'A pergunta deve ter pelo menos 5 caracteres.',
                statusCode: 400,
            },
            { status: 400 }
        )
    }

    const payload: ChatRequest = {
        question: body.question.trim(),
    }

    if (body.models !== undefined) {
        if (!Array.isArray(body.models) || body.models.length === 0) {
            return NextResponse.json<ApiErrorResponse>(
                {
                    error: 'validation_error',
                    message: 'Selecione pelo menos um modelo.',
                    statusCode: 400,
                },
                { status: 400 }
            )
        }
        payload.models = body.models
    }

    try {
        const res = await fetch(`${API_URL}/chat`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...gatewayHeaders(request),
            },
            body: JSON.stringify(payload),
            cache: 'no-store',
        })

        let data: unknown
        try {
            data = await res.json()
        } catch {
            return NextResponse.json<ApiErrorResponse>(
                {
                    error: 'invalid_response',
                    message: 'Resposta inválida da API.',
                    statusCode: 502,
                },
                { status: 502 }
            )
        }

        return NextResponse.json(data, { status: res.status })
    } catch {
        return NextResponse.json<ApiErrorResponse>(
            {
                error: 'api_unreachable',
                message: 'Não foi possível conectar à API. Verifique se o backend está rodando.',
                statusCode: 503,
            },
            { status: 503 }
        )
    }
}
