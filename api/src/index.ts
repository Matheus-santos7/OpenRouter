import type { IncomingMessage, ServerResponse } from 'node:http'
// A Vercel só reconhece como entrada um arquivo que importa 'fastify'.
import type { FastifyInstance } from 'fastify'
import { config } from './config.ts'
import { OpenRouterService } from './openrouterService.ts'
import { Redis } from 'ioredis'
import { createServer } from './http.ts'

const routerService = new OpenRouterService(config)
// Upstash (Vercel Marketplace) injeta REDIS_URL ou KV_URL; sem eles o rate limit fica em memória.
const redisUrl = process.env.REDIS_URL ?? process.env.KV_URL
const app: FastifyInstance = await createServer(routerService, {
    corsOrigin: config.corsOrigin,
    gatewayToken: process.env.GATEWAY_TOKEN,
    redis: redisUrl ? new Redis(redisUrl, { connectTimeout: 2000, maxRetriesPerRequest: 1 }) : undefined,
})

// Na Vercel cada request chega como função serverless; localmente subimos o servidor normal.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
    await app.ready()
    app.server.emit('request', req, res)
}

if (!process.env.VERCEL) {
    const shutdown = async (signal: string) => {
        app.log.info({ signal }, 'Shutting down server')
        await app.close()
        process.exit(0)
    }

    process.on('SIGINT', () => void shutdown('SIGINT'))
    process.on('SIGTERM', () => void shutdown('SIGTERM'))

    await app.listen({ port: config.port, host: '0.0.0.0' })
    app.log.info(`API running at http://localhost:${config.port}`)
}
