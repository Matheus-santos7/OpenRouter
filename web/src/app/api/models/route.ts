import { NextResponse } from 'next/server'
import type { ApiErrorResponse, ModelsResponse } from '@/types/chat'
import { gatewayHeaders } from '@/lib/gateway'

const API_URL = process.env.API_URL ?? 'http://localhost:3001'

export async function GET(request: Request) {
    try {
        const res = await fetch(`${API_URL}/models`, {
            headers: gatewayHeaders(request),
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

        if (!res.ok) {
            return NextResponse.json(data, { status: res.status })
        }

        return NextResponse.json(data as ModelsResponse, { status: 200 })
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
