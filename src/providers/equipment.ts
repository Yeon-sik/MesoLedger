import { z } from 'zod'
const item = z.object({
  slot: z.string(),
  name: z.string(),
  icon: z.string().nullish(),
  fields: z.record(z.string(), z.string()),
})
const profileText = z.string().trim().min(1).max(40)
export const profileResultSchema = z.object({
  profile: z.object({
    name: profileText,
    world: profileText,
    job: profileText,
    level: z.number().int().min(1).max(999),
  }),
})
export type NexonProfile = z.infer<typeof profileResultSchema>['profile']
export const resultSchema = profileResultSchema.extend({
  frames: z
    .array(
      z.object({ day: z.string(), preset: z.number().int().nullish(), items: z.array(item).nullable() }),
    )
    .min(1),
})
export type Gear = z.infer<typeof item>

export async function requestNexon(
  body: { name: string; dates: string[]; profileOnly?: true },
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch('http://127.0.0.1:4397/equipment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(body.profileOnly ? 20000 : 90000)]),
  })
  const json = await response.json()
  if (!response.ok) throw Error(typeof json?.error === 'string' ? json.error : '조회할 수 없습니다.')
  return json
}

export function koreaDate(daysAgo: number) {
  return new Date(Date.now() + 9 * 3600000 - daysAgo * 86400000).toISOString().slice(0, 10)
}
export function changes(before: Gear[], after: Gear[]) {
  const group = (items: Gear[]) => {
    const m = new Map<string, Gear>()
    for (const i of items) {
      if (m.has(i.slot)) throw Error('장비 슬롯이 중복되어 비교할 수 없습니다.')
      m.set(i.slot, i)
    }
    return m
  }
  const a = group(before),
    b = group(after)
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((slot) => {
    const old = a.get(slot),
      next = b.get(slot)
    const fields = [
      ...new Set([...Object.keys(old?.fields ?? {}), ...Object.keys(next?.fields ?? {})]),
    ].filter((k) => old?.fields[k] !== next?.fields[k])
    if (old?.name === next?.name && !fields.length) return []
    return [
      {
        slot,
        old,
        next,
        fields,
        kind: !old ? '장착' : !next ? '해제' : old.name !== next.name ? '교체' : '옵션 변경',
      },
    ]
  })
}
