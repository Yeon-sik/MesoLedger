import { NexonLimitError } from '../scripts/nexon-lookup.mjs'

export class RateError extends NexonLimitError {
  constructor(seconds) {
    super('조회 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.')
    this.retryAfter = seconds
  }
}

export class LookupCache {
  #values = new Map()
  #pending = new Map()
  #size = 0

  #remove(key) {
    this.#size -= this.#values.get(key).size
    this.#values.delete(key)
  }

  // One lookup may combine fresh data with a nearly expired result from another visitor.
  // Track the earliest expiry per request, never on the shared cache itself.
  forRequest() {
    let until = Infinity
    return {
      get: async (key, ...args) => {
        const value = await this.get(key, ...args)
        until = Math.min(until, this.#values.get(key)?.until ?? 0)
        return value
      },
      secondsLeft: () =>
        Number.isFinite(until) ? Math.max(0, Math.floor((until - Date.now()) / 1000)) : 0,
    }
  }

  get(key, seconds, load, { cacheNull = false } = {}) {
    const hit = this.#values.get(key)
    if (hit && hit.until > Date.now()) return hit.value
    if (hit) this.#remove(key)
    if (this.#pending.has(key)) return this.#pending.get(key)
    // Share only schema-validated plain data. A Response stream belongs to one invocation.
    const promise = load()
      .then((value) => {
        if (value === undefined || (value === null && !cacheNull)) return value
        const size = JSON.stringify(value).length + key.length
        if (size > 256_000) return value
        while (this.#size + size > 4_000_000 || this.#values.size >= 2048) {
          this.#remove(this.#values.keys().next().value)
        }
        this.#values.set(key, { value, until: Date.now() + seconds * 1000, size })
        this.#size += size
        return value
      })
      .finally(() => this.#pending.delete(key))
    this.#pending.set(key, promise)
    return promise
  }
}

// The edge binding is approximate. Also throttle in the single object, before any external I/O.
export class Visitors {
  #visits = new Map()
  #global = []

  challengeRequired(visitor, now = Date.now()) {
    const recent = (this.#visits.get(visitor) ?? []).filter((ms) => ms > now - 3600000)
    const minute = recent.filter((ms) => ms > now - 60000)
    if (recent.length >= 120) throw new RateError(Math.ceil((recent[0] + 3600000 - now) / 1000))
    if (minute.length >= 20) throw new RateError(Math.ceil((minute[0] + 60000 - now) / 1000))
    recent.push(now)
    this.#visits.delete(visitor)
    if (this.#visits.size >= 8192) this.#visits.delete(this.#visits.keys().next().value)
    this.#visits.set(visitor, recent)
    this.#global = this.#global.filter((ms) => ms > now - 60000).slice(-99)
    this.#global.push(now)
    return minute.length >= 5 || recent.length > 30 || this.#global.length >= 100
  }
}

export async function verifyToken(secret, token, hostname, send = fetch) {
  if (!token || token.length > 2048) return false
  const res = await send('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token }),
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) return false
  const check = await res.json()
  return check.success === true && check.hostname === hostname && check.action === 'nexon_lookup'
}
