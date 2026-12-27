import type { profileResultSchema, resultSchema } from './equipment'

export type Lookup = { name: string; dates: string[]; profileOnly?: true; equipmentWindow?: true }
export type Profile = ReturnType<typeof profileResultSchema.parse>
export type Equipment = ReturnType<typeof resultSchema.parse>
type Entry = { data: Profile | Equipment; expires: number; timer: ReturnType<typeof setTimeout> }
const entries = new Map<string, Entry>()

// The relay sorts dates independently of their order on the wire.
export function lookupKey(query: Lookup) {
  return JSON.stringify([
    query.name.trim(),
    query.profileOnly ? 'profile' : query.equipmentWindow ? 'window' : 'comparison',
    ...[...query.dates].sort(),
  ])
}

function remove(key: string) {
  clearTimeout(entries.get(key)?.timer)
  entries.delete(key)
}

export function cachedLookup(key: string) {
  const entry = entries.get(key)
  if (!entry) return
  if (entry.expires > Date.now()) return entry.data
  remove(key)
}

function put(key: string, data: Profile | Equipment, seconds: number) {
  remove(key)
  if (entries.size >= 8) remove(entries.keys().next().value!)
  const timer = setTimeout(() => entries.delete(key), seconds * 1000)
  entries.set(key, { data, expires: Date.now() + seconds * 1000, timer })
}

export function rememberLookup(key: string, query: Lookup, data: Profile | Equipment, remaining: number) {
  if (
    !Number.isSafeInteger(remaining) ||
    data.profile.name.toLowerCase() !== query.name.trim().toLowerCase()
  )
    return
  // Even historical comparisons include today's equipment, so the 24-hour history TTL never
  // applies to the combined result. The relay reports the earliest expiry across the lookup.
  const ttl = Math.min(query.profileOnly ? 600 : 180, remaining)
  if (ttl <= 0) return
  if ('frames' in data) {
    // [] and null mean unequipped for cash and android respectively. Missing means unavailable.
    if (query.equipmentWindow && (data.cash === undefined || data.android === undefined)) return
    const days = ['', ...[...query.dates].sort().reverse()]
    if (data.frames.length !== days.length || data.frames.some((f, i) => f.day !== days[i] || !f.items))
      return
    const profileKey = lookupKey({ name: query.name, dates: [], profileOnly: true })
    if (!cachedLookup(profileKey)) {
      const { image: _image, ...profile } = data.profile
      put(profileKey, { profile }, ttl)
    }
  }
  put(key, data, ttl)
}
