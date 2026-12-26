import { z } from 'zod'
const item = z.object({
  slot: z.string(),
  name: z.string(),
  icon: z.string().nullish(),
  fields: z.record(z.string(), z.string()),
})
export const resultSchema = z.object({
  profile: z.object({ name: z.string(), world: z.string(), job: z.string(), level: z.number() }),
  frames: z
    .array(
      z.object({ day: z.string(), preset: z.number().int().nullish(), items: z.array(item).nullable() }),
    )
    .min(1),
})
export type Gear = z.infer<typeof item>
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
