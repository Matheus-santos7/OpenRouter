/**
 * Headers que o BFF manda para a API: o token prova que a chamada veio do site,
 * e o x-client-ip leva o IP do visitante (a Vercel define o x-forwarded-for aqui
 * e o reescreve na frente da API, onde ele viraria o IP deste servidor).
 */
export function gatewayHeaders(request: Request): Record<string, string> {
    return {
        'x-gateway-token': process.env.GATEWAY_TOKEN ?? '',
        'x-client-ip': request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '',
    }
}
