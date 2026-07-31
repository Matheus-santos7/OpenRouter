import { config } from './config.ts'
import { OpenRouterService } from './openrouterService.ts'
import { createServer } from './server.ts'

const routerService = new OpenRouterService(config)
const app = createServer(routerService, { corsOrigin: config.corsOrigin })

const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down server')
    await app.close()
    process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await app.listen({ port: config.port, host: '0.0.0.0' })
app.log.info(`API running at http://localhost:${config.port}`)
