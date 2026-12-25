import type { Connect, Plugin } from 'vite'
import { demoArchive } from '../src/api/adapters/demo-archive.ts'
import { RecorderError } from '../src/api/recorder-error.ts'
import { demoChannelResponse } from '../src/core/channels/demo.ts'

function demoRoutes(base: string): Connect.NextHandleFunction {
  const prefix = new URL('demo/', new URL(base, 'http://localhost')).pathname
  return async (req, res, next) => {
    const { url: requestUrl, method } = req as { url?: string; method?: string }
    const pathname = requestUrl?.split('?', 1)[0]
    if (!pathname?.startsWith(prefix)) return next()
    const path = pathname.slice(prefix.length)

    if (path === 'archive' && method === 'GET') {
      res.writeHead(308, { Location: `${prefix}archive/` })
      res.end()
      return
    }
    if (path !== 'json' && !path.startsWith('archive+choose_')) return next()
    if (method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' })
      res.end()
      return
    }

    if (path === 'json') {
      res.writeHead(200, {
        'Content-Type': 'application/jsonrequest; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(demoChannelResponse(Date.now())))
      return
    }

    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      const period = /^archive\+choose_([^_]+)_([^_]+)$/.exec(decodeURIComponent(path))
      if (!period) throw new RecorderError('invalidPeriod')
      const now = Date.now()
      const archive = demoArchive(period[1], period[2], now)
      if (archive.start >= now) {
        res.writeHead(404)
        res.end()
        return
      }
      const body = archive.stream(controller.signal)
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': archive.size,
        'Content-Disposition': `attachment; filename="${archive.name}"`,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      })
      await body.pipeTo(new WritableStream<Uint8Array>({
        write: bytes => new Promise<void>((resolve, reject) => {
          res.write(bytes, (error?: Error | null) => error ? reject(error) : resolve())
        }),
      }), { signal: controller.signal })
      res.end()
    } catch (error) {
      if (controller.signal.aborted) return
      if (res.headersSent) {
        res.destroy(error instanceof Error ? error : undefined)
        return
      }
      res.writeHead(error instanceof URIError || error instanceof RecorderError && error.code === 'invalidPeriod' ? 400 : 500)
      res.end()
    }
  }
}

export function demoRecorderHttp(): Plugin {
  return {
    name: 'lpz-demo-recorder',
    configureServer(server) {
      server.middlewares.use(demoRoutes(server.config.base))
    },
    configurePreviewServer(server) {
      server.middlewares.use(demoRoutes(server.config.base))
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'demo/json', source: JSON.stringify(demoChannelResponse(), null, 2) + '\n' })
    },
  }
}
