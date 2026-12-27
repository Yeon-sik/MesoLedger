// A key is scoped to one tab. Only this module constructs authenticated requests.
const endpoints = [
  'notice',
  'character/list',
  'id',
  'character/basic',
  'character/item-equipment',
  'character/cashitem-equipment',
  'character/android-equipment',
  'history/starforce',
  'history/potential',
  'history/cube',
  'history/soul-potential',
] as const
export type NexonPath = (typeof endpoints)[number]

export class NexonError extends Error {}
const unavailable = '넥슨 연결을 확인하세요. 장부에는 직접 입력할 수 있습니다.'
const denied = '본인이 발급받은 메이플스토리 API 키와 허용 IP, 조회 권한을 확인하세요.'

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, milliseconds)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

function retryAfter(seconds: number) {
  if (seconds <= 60) return seconds + '초 후'
  if (seconds <= 3600) return Math.ceil(seconds / 60) + '분 후'
  return Math.ceil(seconds / 3600) + '시간 후'
}

export class NexonClient {
  #key: string
  #request: typeof fetch
  #lifetime = new AbortController()
  #starts: number[] = []
  #cooldown = { until: 0, message: '' }

  constructor(key: string, request: typeof fetch = fetch) {
    if (!key.trim()) throw new NexonError('넥슨 API 키를 연결하세요.')
    this.#key = key.trim()
    this.#request = request.bind(globalThis)
  }

  get signal() {
    return this.#lifetime.signal
  }

  close() {
    this.#key = ''
    this.#lifetime.abort()
  }

  // Pace actual calls, including parallel gear slots and history pages, for development keys.
  async #reserve(signal: AbortSignal) {
    while (true) {
      signal.throwIfAborted()
      const now = Date.now()
      const { until, message } = this.#cooldown
      if (until > now)
        throw new NexonError(
          message + ' ' + retryAfter(Math.ceil((until - now) / 1000)) + ' 다시 시도하세요.',
        )
      this.#starts = this.#starts.filter((time) => time > now - 1050)
      if (this.#starts.length < 5) {
        this.#starts.push(now)
        return
      }
      await wait(this.#starts[0] + 1050 - now, signal)
    }
  }

  #pause(response?: Response, limited = false): never {
    const value = response?.headers.get('Retry-After')?.trim() ?? ''
    const now = Date.now()
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
    const fallback = limited ? 60000 : 15000
    const until = now + (Number.isSafeInteger(delay) && delay > 0 ? Math.min(delay, 86400000) : fallback)
    if (until > this.#cooldown.until)
      this.#cooldown = { until, message: limited ? '넥슨 조회 한도에 도달했습니다.' : unavailable }
    const seconds = Math.ceil((this.#cooldown.until - now) / 1000)
    throw new NexonError(this.#cooldown.message + ' ' + retryAfter(seconds) + ' 다시 시도하세요.')
  }

  async get(path: NexonPath, params: Record<string, string> = {}, signal?: AbortSignal): Promise<unknown> {
    if (!endpoints.includes(path)) throw new NexonError('지원하지 않는 넥슨 조회입니다.')
    const url = new URL('https://open.api.nexon.com/maplestory/v1/' + path)
    url.search = new URLSearchParams(params).toString()
    const active = signal ? AbortSignal.any([signal, this.signal]) : this.signal
    await this.#reserve(active)
    active.throwIfAborted()
    const timed = AbortSignal.any([active, AbortSignal.timeout(10000)])
    let response: Response
    try {
      response = await this.#request(url, {
        method: 'GET',
        headers: { 'x-nxopen-api-key': this.#key },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: timed,
      })
    } catch {
      active.throwIfAborted()
      this.#pause()
    }
    active.throwIfAborted()
    if (response.status === 429) this.#pause(response, true)
    if (response.status === 503) this.#pause(response)
    if ([401, 403].includes(response.status)) throw new NexonError(denied)
    const json = await response.json().catch(() => null)
    active.throwIfAborted()
    if (!response.ok) {
      const code = json?.error?.name
      if (code === 'OPENAPI00007') this.#pause(response, true)
      if (['OPENAPI00002', 'OPENAPI00003', 'OPENAPI00011'].includes(code)) throw new NexonError(denied)
      if (
        path === 'character/item-equipment' &&
        params.date &&
        response.status === 400 &&
        ['OPENAPI00004', 'OPENAPI00009'].includes(code)
      )
        return null
      if (path === 'notice') throw new NexonError(denied)
      if (path === 'character/list')
        throw new NexonError(
          '보유 캐릭터를 조회하지 못했습니다. 본인의 메이플스토리 키와 조회 권한을 확인하세요.',
        )
      if (path.startsWith('history/'))
        throw new NexonError('강화 내역을 조회하지 못했습니다. 조회 기간과 키의 권한을 확인하세요.')
      throw new NexonError('넥슨 조회 실패. 닉네임과 공개 여부를 확인하세요.')
    }
    if (json == null) throw new NexonError('넥슨 응답 형식을 확인할 수 없습니다.')
    return json
  }
}
