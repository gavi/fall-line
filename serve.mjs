import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const port = Number(process.env.PORT || 4173)
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (path !== '/' && path !== '/index.html') {
    res.writeHead(404).end()
    return
  }
  try {
    const page = await readFile('dist/index.html')
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    res.end(page)
  } catch {
    res.writeHead(503, { 'content-type': 'text/plain' }).end('Run npm run build first.')
  }
})
server.listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + port))
