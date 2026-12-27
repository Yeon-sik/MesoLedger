import { z } from 'zod'

const histories = {
  starforce_history: 'starforce',
  potential_history: 'potential',
  cube_history: 'cube',
  soul_potential_history: 'soul-potential',
} as const
type Kind = (typeof histories)[keyof typeof histories]

export type EnhanceEvent = {
  fingerprint: string
  name: string
  world?: string
  target: string
  equipmentPart?: string
  occurredAt: string
  category: string
  description: string
  suggestedMeso?: string
  kind: Kind
}

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
const optional = z.union([label, z.literal('')]).nullish()
const count = z.int().nonnegative().nullish()
const firstGrade = z.preprocess(
  (options) => (Array.isArray(options) ? options[0]?.grade : undefined),
  optional,
)
// Select fields explicitly. Options, account identifiers and amounts never enter the ledger.
const record = z.object({
  id: z
    .string()
    .max(512)
    .refine((id) => !!id.trim()),
  character_name: label,
  world_name: label.nullish(),
  target_item: label,
  date_create: z.iso.datetime({ offset: true }).refine((date) => Number.isFinite(Date.parse(date))),
  item_upgrade_result: optional,
  before_starforce_count: count,
  after_starforce_count: count,
  upgrade_item: optional,
  protect_shield: optional,
  destroy_defence: optional,
  cube_type: optional,
  potential_type: optional,
  item_level: count,
  item_equipment_part: optional,
  potential_option_grade: optional,
  additional_potential_option_grade: optional,
  soul_potential_grade: optional,
  soul_potential_amplified_grade: count,
  upgrade_guarantee: z.boolean().nullish(),
  before_potential_option: firstGrade,
  after_potential_option: firstGrade,
  before_additional_potential_option: firstGrade,
  after_additional_potential_option: firstGrade,
  before_soul_potential_option: firstGrade,
  after_soul_potential_option: firstGrade,
})
type RecordData = z.infer<typeof record>

// Published prices for one roll, not proof of a payment. Columns follow the current grade.
const grades = ['레어', '에픽', '유니크', '레전드리']
// https://maplestory.nexon.com/News/Update/737
const potential = [
  [4_000_000, 16_000_000, 34_000_000, 40_000_000],
  [4_250_000, 17_000_000, 36_125_000, 42_500_000],
  [4_500_000, 18_000_000, 38_250_000, 45_000_000],
  [5_000_000, 20_000_000, 42_500_000, 50_000_000],
]
// https://maplestory.nexon.com/News/Update/746
const additional = [
  [9_750_000, 27_300_000, 66_300_000, 78_000_000],
  [10_375_000, 29_050_000, 70_550_000, 83_000_000],
  [11_000_000, 30_800_000, 74_800_000, 88_000_000],
  [12_250_000, 34_300_000, 83_300_000, 98_000_000],
]
// https://maplestory.nexon.com/News/Update/813
const soul = [20_000_000, 40_000_000, 65_000_000, 88_000_000]

function unitPrice(kind: Kind, row: RecordData) {
  if (kind !== 'potential' && kind !== 'soul-potential') return
  if (row.upgrade_guarantee || /등급.*(?:상승|업)|승급|rank.?up/i.test(row.item_upgrade_result ?? ''))
    return
  const prefix =
    kind === 'soul-potential'
      ? 'soul_potential'
      : row.potential_type === '에디셔널 잠재능력'
        ? 'additional_potential'
        : 'potential'
  const before = row[`before_${prefix}_option`]
  const after = row[`after_${prefix}_option`]
  if (before && after && before !== after) return
  if (kind === 'soul-potential') return soul[grades.indexOf(row.soul_potential_grade ?? '')]?.toString()
  const level = row.item_level
  if (!level || level > 300) return
  // Zero's under-200 weapons changed pricing. https://maplestory.nexon.com/News/Update/818
  if (level < 200 && /태도|대검|라즐리|라피스/.test(row.target_item + row.item_equipment_part)) return
  const band = [159, 199, 249, 300].findIndex((limit) => level <= limit)
  if (row.potential_type === '잠재능력')
    return potential[band][grades.indexOf(row.potential_option_grade ?? '')]?.toString()
  if (row.potential_type === '에디셔널 잠재능력')
    return additional[band][grades.indexOf(row.additional_potential_option_grade ?? '')]?.toString()
}

function describe(kind: Kind, row: RecordData) {
  const parts = ['넥슨']
  let category: string
  if (kind === 'starforce') {
    const resource = row.upgrade_item
    category = '스타포스'
    parts.push(category)
    if (resource && !['없음', '미사용'].includes(resource)) {
      parts.push(resource)
      if (resource.length <= 50) category = resource
    }
    const { before_starforce_count: before, after_starforce_count: after } = row
    if (before != null || after != null) parts.push(`${before ?? '?'}성 → ${after ?? '?'}성`)
    if (row.destroy_defence === '사용') parts.push('파괴 방지')
    if (row.protect_shield === '사용') parts.push('프로텍트 실드')
  } else if (kind === 'soul-potential') {
    category = '소울 잠재능력 재설정'
    parts.push(category)
    if (row.soul_potential_grade) parts.push(row.soul_potential_grade)
    if (row.soul_potential_amplified_grade != null)
      parts.push(`증폭 ${row.soul_potential_amplified_grade}단계`)
  } else {
    if (kind === 'cube') {
      category = row.cube_type && row.cube_type.length <= 50 ? row.cube_type : '큐브·특수 재화'
      parts.push(row.cube_type || category)
    } else {
      category = row.potential_type === '에디셔널 잠재능력' ? '에디셔널 잠재능력 재설정' : '잠재능력 재설정'
      parts.push(category)
    }
    if (row.item_level) parts.push(`Lv. ${row.item_level}`)
    if (row.potential_option_grade) parts.push('잠재 ' + row.potential_option_grade)
    if (row.additional_potential_option_grade)
      parts.push('에디셔널 ' + row.additional_potential_option_grade)
  }
  if (row.item_upgrade_result) parts.push(row.item_upgrade_result)
  if (row.upgrade_guarantee) parts.push('확정 등급 상승')
  const suggestedMeso = unitPrice(kind, row)
  return { category, description: parts.join(' · '), ...(suggestedMeso && { suggestedMeso }) }
}

async function hash(kind: Kind, id: string) {
  const input = new TextEncoder().encode(JSON.stringify([kind, id]))
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')
}

function invalid(): never {
  throw Error('넥슨 강화 내역의 JSON 형식과 필수 항목을 확인하세요.')
}

export async function parseHistory(
  inputs: unknown[] | AsyncIterable<unknown>,
  character: { name: string; world: string },
) {
  const events = new Map<string, EnhanceEvent>()
  const nickname = character.name.trim().toLowerCase()
  const world = character.world.trim()
  let duplicates = 0
  let excluded = 0
  let partial = false
  let total = 0
  if (!nickname || !world || (Array.isArray(inputs) && !inputs.length)) invalid()
  for await (const input of inputs) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid()
    const page = input as Record<string, unknown>
    partial ||= !!page.next_cursor
    let recognized = false
    for (const [field, kind] of Object.entries(histories)) {
      if (!Object.hasOwn(page, field)) continue
      recognized = true
      const rows = page[field]
      if (!Array.isArray(rows)) invalid()
      total += rows.length
      if (total > 10_000) throw Error('강화 내역은 한 번에 10,000건까지 불러올 수 있습니다.')
      for (const value of rows) {
        const result = record.safeParse(value)
        if (!result.success) invalid()
        const row = result.data
        if (row.character_name.toLowerCase() !== nickname || (row.world_name && row.world_name !== world)) {
          excluded++
          continue
        }
        const fingerprint = await hash(kind, row.id)
        if (events.has(fingerprint)) {
          duplicates++
          continue
        }
        events.set(fingerprint, {
          fingerprint,
          kind,
          name: row.character_name,
          ...(row.world_name && { world: row.world_name }),
          target: row.target_item,
          ...(row.item_equipment_part && { equipmentPart: row.item_equipment_part }),
          occurredAt: new Date(row.date_create).toISOString(),
          ...describe(kind, row),
        })
      }
    }
    if (!recognized) invalid()
  }
  return {
    events: [...events.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    duplicates,
    excluded,
    partial,
  }
}
