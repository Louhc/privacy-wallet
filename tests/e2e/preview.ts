import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { build, preview, type Plugin } from 'vite'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

function createNativePreviewPlugin(nativeDir: string): Plugin {
  return {
    name: 'privacy-wallet-native-preview',
    configurePreviewServer(server) {
      // Mount the separately built native output under /native/ before Vite's static
      // middleware so startup E2E checks can exercise dist/native/index.native.html
      // on the same isolated local origin without mixing dist/demo and dist/native.
      server.middlewares.use('/native', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.statusCode = 405
          res.end('Method Not Allowed')
          return
        }
        const rawUrl = (req.url ?? '/').split('?')[0] ?? '/'
        const relPath = rawUrl === '/' ? 'index.native.html' : rawUrl.replace(/^\/+/, '')
        const candidate = resolve(nativeDir, relPath)
        if (candidate !== nativeDir && !candidate.startsWith(nativeDir + sep)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        if (!existsSync(candidate) || !statSync(candidate).isFile()) {
          next()
          return
        }
        const ext = extname(candidate).toLowerCase()
        res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream')
        res.statusCode = 200
        res.end(req.method === 'HEAD' ? undefined : readFileSync(candidate))
      })
    },
  }
}

export default async function startPreview() {
  const demoDir = resolve(process.cwd(), 'dist', 'demo')
  const nativeOverride = process.env['PW_NATIVE_DIST_DIR']
  const nativeDir = nativeOverride ? resolve(nativeOverride) : resolve(process.cwd(), 'dist', 'native')
  const nativeOnly = process.env['PW_NATIVE_ONLY'] === '1'
  const skipBuild = process.env['PW_NO_AUTO_BUILD'] === '1' || Boolean(nativeOverride) || nativeOnly

  if (!nativeOnly && !existsSync(resolve(demoDir, 'index.demo.html'))) {
    if (skipBuild) {
      throw new Error(`Demo bundle missing at ${demoDir} while PW_NO_AUTO_BUILD is active.`)
    }
    await build({ mode: 'demo', logLevel: 'silent' })
  }
  if (!existsSync(resolve(nativeDir, 'index.native.html'))) {
    if (skipBuild) {
      throw new Error(`Native bundle missing at ${nativeDir} while frozen/no-build mode is active.`)
    }
    await build({ mode: 'native', logLevel: 'silent' })
  }

  const server = await preview({
    mode: nativeOnly ? 'native' : 'demo',
    ...(nativeOnly ? { build: { outDir: nativeDir } } : {}),
    plugins: [createNativePreviewPlugin(nativeDir)],
  })
  return () => server.close()
}
