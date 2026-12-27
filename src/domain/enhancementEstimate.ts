// Only one attempt is priced. Success, destruction and the resulting number of stars
// do not tell us what was paid. Price revisions and sources are listed in docs/NEXON.md.
export type Pricing =
  | { kind: 'manual'; reason: string }
  | { kind: 'starforce'; stars: number; safeguard: boolean; eventDiscount: number }
  | { kind: 'potential' | 'additional' | 'soul'; grade: string; zeroWeapon: boolean }

export type PricingEvent = { pricing: Pricing; itemLevel?: number; occurredAt: string }
export type StarDiscounts = { mvp: number; pcRoom: boolean }
export type Estimate = { amount?: string; basis: string }

export function parseEquipmentLevel(value?: string) {
  if (value && /^[1-9]\d{0,2}$/.test(value) && Number(value) <= 300) return Number(value)
}

const grades = ['레어', '에픽', '유니크', '레전드리']
// Rows correspond to 1–159, 160–199, 200–249 and 250–300. Columns are the pre-roll grade.
const potential = [
  [4_000_000, 16_000_000, 34_000_000, 40_000_000],
  [4_250_000, 17_000_000, 36_125_000, 42_500_000],
  [4_500_000, 18_000_000, 38_250_000, 45_000_000],
  [5_000_000, 20_000_000, 42_500_000, 50_000_000],
]
const additional = [
  [9_750_000, 27_300_000, 66_300_000, 78_000_000],
  [10_375_000, 29_050_000, 70_550_000, 83_000_000],
  [11_000_000, 30_800_000, 74_800_000, 88_000_000],
  [12_250_000, 34_300_000, 83_300_000, 98_000_000],
]
const soul = [20_000_000, 40_000_000, 65_000_000, 88_000_000]

// KMS patch completion times. Compare instants so a browser outside Korea uses the same table.
const lowStarChange = Date.parse('2024-01-25T10:00:00+09:00')
const highStarChange = Date.parse('2025-03-20T10:00:00+09:00')
const zeroChange = Date.parse('2026-12-17T09:00:00+09:00')

const highStarDivisors: Record<number, number> = { 17: 150, 18: 70, 19: 45, 21: 125 }

function maxStars(level: number, revised: boolean) {
  if (level < 95) return 5
  if (level < 108) return 8
  if (level < 118) return 10
  if (level < 128) return 15
  if (level < 138) return 20
  return revised ? 30 : 25
}

function baseCost(level: number, stars: number, revised: boolean) {
  const cubic = (Math.floor(level / 10) * 10) ** 3
  if (stars < 10) return Math.round((1000 + (cubic * (stars + 1)) / 36) / 100) * 100
  const divisor =
    stars < 15 ? [571, 314, 214, 157, 107][stars - 10] : revised ? (highStarDivisors[stars] ?? 200) : 200
  const cost = (cubic * (stars + 1) ** 2.7) / divisor
  return Math.round((1000 + cost) / 100) * 100
}

function starforce(
  { stars, eventDiscount, safeguard }: Extract<Pricing, { kind: 'starforce' }>,
  level: number,
  at: number,
  discounts: StarDiscounts,
): Estimate {
  const revised = at >= highStarChange
  if (at < lowStarChange) return { basis: '2024년 1월 개편 전 이력입니다. 금액을 직접 입력하세요.' }
  if (stars < 0 || stars >= maxStars(level, revised) || level < 10)
    return { basis: '강화 전 별 수와 장비 레벨을 확인하세요.' }
  if (safeguard && (stars < 15 || stars > (revised ? 17 : 16)))
    return { basis: '파괴 방지를 적용할 수 없는 구간입니다. 금액을 확인하세요.' }

  const base = baseCost(level, stars, revised)
  const mvp = stars < 17 ? discounts.mvp : 0
  const pc = stars < 17 && discounts.pcRoom ? 5 : 0
  const extra = safeguard ? (revised ? 2 : 1) : 0
  // MVP and PC-room benefits add. The event applies to the discounted base only.
  // Do the integer arithmetic before division, then drop a fractional meso once.
  const paid = Math.floor((base * (100 - mvp - pc) * (100 - eventDiscount)) / 10_000) + base * extra
  const basis = [
    'Lv. ' + level,
    stars + '성 기본 ' + base.toLocaleString('ko-KR'),
    mvp && 'MVP ' + mvp + '%',
    pc && 'PC방 5%',
    eventDiscount && '이벤트 ' + eventDiscount + '% 할인',
    extra && '파괴 방지 +' + extra * 100 + '%',
  ]
    .filter(Boolean)
    .join(' · ')
  return { basis, amount: paid ? String(paid) : undefined }
}

function reroll(table: number[], grade: string, basis: string): Estimate {
  const amount = table[grades.indexOf(grade)]
  return amount
    ? { amount: String(amount), basis }
    : { basis: '재설정 전 등급을 확인할 수 없어 금액을 비웠습니다.' }
}

export function estimateEnhancement(
  { pricing, itemLevel, occurredAt }: PricingEvent,
  equipmentLevel?: number,
  discounts: StarDiscounts = { mvp: 0, pcRoom: false },
): Estimate {
  if (pricing.kind === 'manual') return { basis: pricing.reason }
  if (pricing.kind === 'soul')
    return reroll(soul, pricing.grade, '소울 ' + pricing.grade + ' · 증폭 단계 무관 · 1회')

  const level = itemLevel ?? equipmentLevel
  if (!level) return { basis: '장비 레벨을 입력하면 예상액을 계산합니다.' }
  if (!Number.isInteger(level) || level < 1 || level > 300)
    return { basis: '레벨 1~300 장비만 계산할 수 있습니다.' }
  const at = Date.parse(occurredAt)
  if (pricing.kind === 'starforce') return starforce(pricing, level, at, discounts)

  const zero = level < 200 && pricing.zeroWeapon
  if (zero && at < zeroChange) return { basis: '가격 변경 전 제로 무기입니다. 금액을 직접 확인하세요.' }
  const band = [159, 199, 249, 300].findIndex((limit) => (zero ? 200 : level) <= limit)
  const table = pricing.kind === 'additional' ? additional : potential
  return reroll(
    table[band],
    pricing.grade,
    'Lv. ' + level + (zero ? ' (제로 200제 단가)' : '') + ' · 재설정 전 ' + pricing.grade + ' · 1회',
  )
}
