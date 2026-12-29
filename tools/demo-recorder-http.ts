import type { Connect, Plugin } from 'vite'
import { demoArchive, demoArchiveBounds } from '../src/api/adapters/demo-archive.ts'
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
    if (path === 'transport.js' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end("document.getElementById('app').dataset.demoTransport = 'http'")
      return
    }
    if (path !== 'json' && path !== 'archive+all' && !path.startsWith('archive+choose_')) return next()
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
      const now = Date.now()
      if (!period && path !== 'archive+all') throw new RecorderError('invalidPeriod')
      const { from, to } = period ? { from: period[1], to: period[2] } : demoArchiveBounds(now)
      const archive = demoArchive(from, to, now)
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
    transformIndexHtml(html, context) {
      if (!context.server) return html
      const filename = context.filename.replaceAll('\\', '/')
      const { from, to } = demoArchiveBounds()
      if (filename.endsWith('/demo/index.html')) {
        return html.replace('id="recorder-clock"></b>', `id="recorder-clock">${to.replace('T', ' ')}</b>`)
      }
      if (filename.endsWith('/demo/archive/index.html')) {
        return html.replace('id="meeting-time1"', `id="meeting-time1" value="${from}"`)
          .replace('id="meeting-time2"', `id="meeting-time2" value="${to}"`)
      }
    },
    configureServer(server) {
      server.middlewares.use(demoRoutes(server.config.base))
    },
    configurePreviewServer(server) {
      server.middlewares.use(demoRoutes(server.config.base))
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'demo/json', source: JSON.stringify(demoChannelResponse(), null, 2) + '\n' })

      const from = '2026-12-01T12:00:00'
      const to = '2026-12-01T12:05:00'
      const archive = demoArchive(from, to, Date.parse(to + 'Z'))
      const blob = await archive.read(new AbortController().signal)
      const source = new Uint8Array(await blob.arrayBuffer())
      for (const path of ['archive+all', `archive+choose_${from}_${to}`]) {
        this.emitFile({ type: 'asset', fileName: `demo/${path}`, source })
      }
    },
  }
}
