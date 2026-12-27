import { z } from 'zod'
import type { Pricing } from '../domain/enhancementEstimate'

// Only the enhancement price and its applicable pre-attempt stars matter. The same
// list can also contain destruction probability, recovery discounts or success rates.
const field = z.union([z.string().max(200), z.number()]).nullish()
const eventList = z.array(z.object({ cost_discount_rate: field, starforce_event_range: field }))

function includesStar(value: unknown, stars: number): boolean | undefined {
  const text = String(value ?? '').replace(/[성★\s]/gu, '')
  if (!text || ['전체', '전구간', '전체구간'].includes(text)) return true
  if (/^\d{1,2}(,\d{1,2})*$/.test(text)) return text.split(',').map(Number).includes(stars)
  const range = /^(\d{1,2})[~～-](\d{1,2})$/.exec(text)
  if (range && +range[1] <= +range[2]) return +range[1] <= stars && stars <= +range[2]
  const bound = /^(\d{1,2})(이하|이상)$/.exec(text)
  if (bound) return bound[2] === '이하' ? stars <= +bound[1] : stars >= +bound[1]
}

function discountAt(events: unknown, stars: number) {
  if (events == null) return 0
  if (!Array.isArray(events) || events.length > 100) return
  const parsed = eventList.safeParse(events)
  if (!parsed.success) return
  let discount = 0
  for (const event of parsed.data) {
    const value = String(event.cost_discount_rate ?? '').trim()
    if (!value || value === '없음') continue
    const applies = includesStar(event.starforce_event_range, stars)
    if (applies === false) continue
    if (!/^\d{1,3}(?:\.0+)?\s*%?$/.test(value)) return
    const rate = Number(value.replace('%', ''))
    if (!rate) continue
    if (applies === undefined || rate > 100 || (discount && rate !== discount)) return
    discount = rate
  }
  return discount
}

type Flag = string | null | undefined
export function applied(value: Flag): boolean | undefined {
  const text = (value ?? '').replace(/\s/g, '')
  if (!text || text === '일반장비') return false
  const flag = text.replace(/^(슈페리얼(?:장비|아이템)?|파괴방지(?:필드이벤트)?|프로텍트실드)/, '')
  if (!flag) return true
  if (/^(?:0|X|N|false|미적용|미사용|미해당|해당없음|없음|아님|아니오)$/.test(flag)) return false
  if (/^(?:1|O|Y|true|적용|사용|해당|있음|예)$/.test(flag)) return true
}

export function standardResource(value: Flag) {
  return !value || ['없음', '미사용', '메소'].includes(value)
}

export function starforcePricing(row: {
  before_starforce_count?: number | null
  superior_item_flag?: Flag
  upgrade_item?: Flag
  destroy_defence?: Flag
  event_field_flag?: Flag
  protect_shield?: Flag
  starforce_event_list?: unknown
}): Pricing {
  if (!standardResource(row.upgrade_item) || applied(row.protect_shield) === true)
    return { kind: 'manual', reason: '주문서나 특수 재화 사용분은 메소로 환산하지 않습니다.' }
  if (applied(row.superior_item_flag) !== false)
    return { kind: 'manual', reason: '슈페리얼 여부를 확인하세요. 일반 장비만 자동 계산합니다.' }
  const stars = row.before_starforce_count
  if (stars == null || stars > 29) return { kind: 'manual', reason: '강화 전 별 수를 확인할 수 없습니다.' }
  const safeguard = applied(row.destroy_defence)
  if (safeguard === undefined || (safeguard && applied(row.event_field_flag) !== false))
    return { kind: 'manual', reason: '유료 파괴 방지 여부를 확인하고 금액을 직접 입력하세요.' }
  const eventDiscount = discountAt(row.starforce_event_list, stars)
  if (eventDiscount === undefined)
    return { kind: 'manual', reason: '이벤트 할인율이나 적용 구간이 불명확합니다. 비용을 직접 확인하세요.' }
  return { kind: 'starforce', stars, safeguard, eventDiscount }
}
