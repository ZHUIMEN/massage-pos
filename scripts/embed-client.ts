// scripts/embed-client.ts
// 把 vite 产物转成 TS 模块，让 bun build --compile 能把资源内联进二进制
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const DIST = join(import.meta.dir, '..', 'src', 'client', 'dist')
const OUT = join(import.meta.dir, '..', 'src', 'client', 'embedded.ts')

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })

const files = walk(DIST)
const entries: string[] = []

for (const full of files) {
  const rel = relative(DIST, full).replace(/\\/g, '/')
  const bytes = new Uint8Array(await Bun.file(full).arrayBuffer())
  const b64 = Buffer.from(bytes).toString('base64')
  entries.push(`  ${JSON.stringify('/' + rel)}: '${b64}',`)
}

const src = `// 自动生成，请勿手改。由 scripts/embed-client.ts 生成。
const B64: Record<string, string> = {
${entries.join('\n')}
}

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
}

const cache = new Map<string, Uint8Array>()

function bytesOf(path: string): Uint8Array | null {
  const b64 = B64[path]
  if (!b64) return null
  let hit = cache.get(path)
  if (!hit) {
    hit = new Uint8Array(Buffer.from(b64, 'base64'))
    cache.set(path, hit)
  }
  return hit
}

/** 取内联的静态资源。未命中返回 null，由调用方回落 index.html。 */
export function embeddedResponse(path: string): Response | null {
  const bytes = bytesOf(path)
  if (!bytes) return null
  const ext = path.split('.').pop() ?? ''
  return new Response(bytes as BodyInit, {
    headers: { 'content-type': MIME[ext] ?? 'application/octet-stream' },
  })
}

export const hasEmbedded = Object.keys(B64).length > 0
`

await Bun.write(OUT, src)
console.log(`已内联 ${files.length} 个前端文件 → src/client/embedded.ts`)
