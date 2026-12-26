import { z } from 'zod'
const stats = z.record(z.string(), z.string())
const detailSchema = z.object({
  part: z.string(),
  cuttableCount: z.string().optional(),
  level: z.string(),
  levelIncrease: z.string(),
  base: stats,
  add: stats,
  etc: stats,
  starforceOption: stats,
  exceptional: stats,
  total: stats,
  starforce: z.string(),
  starforceScrollFlag: z.string(),
  scrollUpgrade: z.string(),
  scrollUpgradableCount: z.string(),
  scrollResilienceCount: z.string(),
  goldenHammerFlag: z.string(),
  potentialGrade: z.string(),
  potentialFlag: z.string(),
  potential: z.array(z.string()).max(3),
  additionalPotentialGrade: z.string(),
  additionalPotentialFlag: z.string(),
  additionalPotential: z.array(z.string()).max(3),
})
export type GearDetail = z.infer<typeof detailSchema>
const item = z.object({
  slot: z.string(),
  name: z.string(),
  icon: z.string().nullish(),
  grade: z.string().nullish(),
  detail: detailSchema.optional(),
  fields: z.record(z.string(), z.string()),
})
const profileText = z.string().trim().min(1).max(40)
export const profileResultSchema = z.object({
  profile: z.object({
    name: profileText,
    world: profileText,
    job: profileText,
    level: z.number().int().min(1).max(999),
    image: z.string().nullish(),
  }),
})
export type NexonProfile = z.infer<typeof profileResultSchema>['profile']
export const resultSchema = profileResultSchema.extend({
  cash: z.array(item).optional(),
  android: z.object({ name: z.string(), icon: z.string() }).nullish(),
  frames: z
    .array(
      z.object({ day: z.string(), preset: z.number().int().nullish(), items: z.array(item).nullable() }),
    )
    .min(1),
})
export type Gear = z.infer<typeof item>

export const statNames: Record<string, string> = {
  str: 'STR',
  dex: 'DEX',
  int: 'INT',
  luk: 'LUK',
  max_hp: '최대 HP',
  max_mp: '최대 MP',
  max_hp_rate: '최대 HP',
  max_mp_rate: '최대 MP',
  attack_power: '공격력',
  magic_power: '마력',
  armor: '방어력',
  speed: '이동속도',
  jump: '점프력',
  boss_damage: '보스 데미지',
  ignore_monster_armor: '방어율 무시',
  all_stat: '올스탯',
  damage: '데미지',
  equipment_level_decrease: '착용 레벨 감소',
  exceptional_upgrade: '익셉셔널 강화',
}
export const percent = new Set([
  'all_stat',
  'boss_damage',
  'damage',
  'ignore_monster_armor',
  'max_hp_rate',
  'max_mp_rate',
])

// Compare the original values. Translate only the numeric options presented to the player.
export function optionText(field: string, value = '') {
  if (field !== '전체 옵션' && field !== '추가 옵션') return value
  return value
    .split(' · ')
    .flatMap((part) => {
      const match = /^([a-z_]+) (-?\d+(?:\.\d+)?)$/.exec(part)
      if (!match || !Object.hasOwn(statNames, match[1])) return [part]
      const [, name, amount] = match
      if (!Number(amount)) return []
      return [statNames[name] + ' ' + amount + (percent.has(name) ? '%' : '')]
    })
    .join(' · ')
}

export async function requestNexon(
  body: { name: string; dates: string[]; profileOnly?: true; equipmentWindow?: true },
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
