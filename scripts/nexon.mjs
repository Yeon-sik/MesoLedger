import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { ApiError, lookup } from './nexon-lookup.mjs'
export { lookup }

const origins = new Set(['https://yeon-sik.github.io', 'http://localhost:4321', 'http://127.0.0.1:4321'])
export function createRelay(key, request = fetch) {
  let busy = false
  return createServer(async (req, res) => {
    const origin = req.headers.origin
    if (req.headers.host !== '127.0.0.1:4397' || !origins.has(origin) || req.url !== '/equipment') {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
      res.writeHead(400).end()
      return
    }
    if (busy) {
      res.writeHead(429).end(JSON.stringify({ error: '이미 조회 중입니다.' }))
      return
    }
    busy = true
    const stop = new AbortController()
    res.on('close', () => stop.abort())
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) throw Error()
      }
      res.end(JSON.stringify(await lookup(JSON.parse(body), key, request, stop.signal)))
    } catch (e) {
      res.writeHead(400).end(
        JSON.stringify({
          error: e instanceof ApiError ? e.message : '조회 실패. 연결 상태와 API 응답 형식을 확인하세요.',
        }),
      )
    } finally {
      busy = false
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync('.env.local')) process.loadEnvFile('.env.local')
  const key = process.env.NEXON_API_KEY?.trim()
  if (!key) {
    console.error('.env.local에 NEXON_API_KEY를 설정하세요.')
    process.exitCode = 1
  } else
    createRelay(key).listen(4397, '127.0.0.1', () =>
      console.log('넥슨 연결 준비 완료 · 캐릭터 관리에서 검색하세요. 종료는 Ctrl+C'),
    )
}
