import type { IncomingMessage, ServerResponse } from 'node:http'
// A Vercel só reconhece como entrada um arquivo que importa 'fastify'.
import type { FastifyInstance } from 'fastify'
import { config } from './config.ts'
import { OpenRouterService } from './openrouterService.ts'
import { createServer } from './http.ts'

const routerService = new OpenRouterService(config)
const app: FastifyInstance = await createServer(routerService, { corsOrigin: config.corsOrigin })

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
