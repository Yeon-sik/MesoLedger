// Serve exactly the static artifact with the chosen mount path, no SPA fallback.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
const base = (process.env.BASE_PATH || '/').replace(/\/?$/, '/')
const dist = resolve('dist')
const types = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
}
export default async function setup() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (!url.pathname.startsWith(base)) throw Error()
      const path = resolve(
        dist,
        url.pathname.slice(base.length) + (url.pathname.endsWith('/') ? 'index.html' : ''),
      )
      if (!path.startsWith(dist + sep)) throw Error()
      const content = await readFile(path)
      res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' })
      res.end(content)
    } catch {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((ok, fail) =>
    server.once('error', fail).listen(Number(process.env.TEST_SERVER_PORT || 4396), '127.0.0.1', ok),
  )
  return () =>
    new Promise((done) => {
      server.close(done)
      server.closeAllConnections()
    })
}
