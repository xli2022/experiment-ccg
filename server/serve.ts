import { createReadStream, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { createMatchmaker } from './matchmaking.ts'

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.gz': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
}

// Serve only the built files, with the match endpoint on the same origin.
export function gameServer(root = 'dist') {
  const files = new Map<string, string>()
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files.set('/' + relative(root, path).split(sep).join('/'), path)
  }
  const match = createMatchmaker()
  return createServer((req, res) => match(req, res, () => {
    const route = req.url?.split('?')[0] ?? '/'
    const file = files.get(route === '/' ? '/index.html' : route)
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream')
    if (req.method === 'HEAD') res.end()
    else createReadStream(file).on('error', () => res.destroy()).pipe(res)
  }))
}

if (import.meta.main) {
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 4173)
  gameServer().listen(port, host, () => console.log(`Rumble Row at http://${host}:${port}/`))
}
