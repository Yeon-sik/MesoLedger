import { expenseKinds, isExpenseKind, type Data, type ExpenseKind } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { aliases, catalog } from './expenseCatalog'
import { record } from './transactions'

export type AuctionKind = '장비' | ExpenseKind
const normalize = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
const known = new Map<string, ExpenseKind>()
const names = new Map<string, string>()
for (const kind of expenseKinds) {
  for (const name of Object.values(catalog[kind]).flat()) {
    const key = normalize(name)
    if (known.has(key)) continue
    known.set(key, kind)
    names.set(key, name)
    for (const alias of aliases[name]?.split('|') ?? []) known.set(normalize(alias), kind)
  }
}

// One inserted, omitted or misread character. Never guess a different numeric tier.
function oneError(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return a.slice(i + Number(a.length >= b.length)) === b.slice(i + Number(b.length >= a.length))
}

export function auctionSuggestion(name: string) {
  const key = normalize(name)
  if (key.length < 5 || known.has(key)) return
  let candidate: string | undefined
  for (const [target, label] of names) {
    if (!oneError(key, target)) continue
    if (candidate) return
    candidate = label
  }
  return candidate
}

export function splitAuctionName(raw: string) {
  const text = raw.normalize('NFKC').trim()
  const match = text.match(/(?:\s*[x×X]\s*([\d,]+)|\s*\(\s*([\d,]+)\s*개?\s*\)|\s+([\d,]+)\s*개)$/)
  const count = match?.[1] ?? match?.[2] ?? match?.[3]
  if (match && count && /^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(count) && match.index) {
    return { name: text.slice(0, match.index).trim(), quantity: count.replaceAll(',', '') }
  }
  return { name: text, quantity: undefined }
}

export function slotFor(name: string) {
  name = normalize(name)
  if (
    /^(제네시스|아케인셰이드|앱솔랩스|파프니르).*(스태프|완드|소드|보우|너클|대거|블레이드|튜너|건|캐논|에인션트보우|샤이닝로드|아대|케인|창|폴암|도끼|둔기)$/.test(
      name,
    )
  )
    return '무기'
  const parts = [
    '펜던트',
    '벨트',
    '귀고리',
    '망토',
    '장갑',
    '신발',
    '엠블렘',
    '어깨장식',
    '포켓 아이템',
    '한벌옷',
    '눈장식',
    '얼굴장식',
    '모자',
    '상의',
    '하의',
  ]
  if (/링$|반지$/.test(name)) return '반지'
  return parts.find((part) => name.endsWith(normalize(part))) ?? ''
}

export function classifyAuction(
  name: string,
  data: Data,
  owner: string,
  enhanced = false,
): AuctionKind | undefined {
  const key = normalize(name)
  if (!key) return
  if (enhanced) return '장비'
  let latest = '',
    previous: ExpenseKind | undefined
  for (const t of data.transactions) {
    if (
      t.characterId === owner &&
      t.expenseName &&
      t.updatedAt >= latest &&
      normalize(t.expenseName) === key &&
      isExpenseKind(t.category)
    ) {
      latest = t.updatedAt
      previous = t.category
    }
  }
  if (previous) return previous
  const exact = known.get(key)
  if (exact) return exact
  const candidate = auctionSuggestion(name)
  if (candidate) return known.get(normalize(candidate))
  if (
    /^(캐시|코디|스페셜라벨|마스터라벨)|(?:헤어쿠폰|성형외과쿠폰|염색쿠폰|로얄스타일|마스터피스|생명의물|펫장비|패스포인트|패스)$/.test(
      key,
    )
  )
    return '캐시 아이템'
  if (
    /(?:금고티켓|골드리치티켓|교환권|입장권|이용권|선택권|레시피|각인의인장|소울인챈터|스크롤(?:\d+%)?|주문서(?:\d+%)?|물약|비약|엘릭서|포션|젬스톤|환생의불꽃|부스터|쿠폰)$/.test(
      key,
    )
  )
    return '소비 아이템'
  if (
    /(?:에르다조각|씨앗|주문의정수|크리스탈원석|아이템결정|씨앗오일|꽃오일|광석|원석|마법의가루(?:\(.+\))?)$/.test(
      key,
    )
  )
    return '기타 아이템'
  if (
    slotFor(name) ||
    /^(제네시스|아케인셰이드|앱솔랩스|파프니르|루타비스|에테르넬)/.test(key) ||
    data.items.some((i) => normalize(i.name) === key)
  )
    return '장비'
}

export function auctionPrice(amount: string, quantity: string, perUnit: boolean) {
  const paid = BigInt(parseAmount(amount)),
    count = BigInt(parseAmount(quantity))
  if (!paid || !count) throw Error('금액과 수량은 0보다 커야 합니다.')
  if (!perUnit && paid % count)
    throw Error('총액이 수량으로 나누어지지 않습니다. 금액과 수량을 확인하거나 묶음 1건으로 기록하세요.')
  const unitPrice = perUnit ? paid : paid / count
  return { unitPrice: String(unitPrice), total: parseAmount(String(unitPrice * count)) }
}

export function saveAuctionExpense(
  data: Data,
  form: FormData,
  {
    kind,
    characterId,
    amount,
    quantity,
    perUnit,
    world,
    fee,
    memo,
  }: {
    kind: ExpenseKind
    characterId: string
    amount: string
    quantity: string
    perUnit: boolean
    world: boolean
    fee: string
    memo: string
  },
) {
  const { unitPrice } = auctionPrice(amount, quantity, perUnit)
  const draft = {
    type: 'expense' as const,
    characterId,
    expenseKind: kind,
    amount: unitPrice,
    fee: '0',
    toAmount: '',
  }
  const fields = new FormData()
  fields.set('when', String(form.get('when') ?? ''))
  fields.set('expenseName', String(form.get('expenseName') ?? ''))
  fields.set('quantity', quantity)
  fields.set(
    'description',
    [world ? '월드통합 구매' : '경매장 구매', memo.trim()].filter(Boolean).join(' · '),
  )
  const next = record(data, fields, { ...draft, currency: 'MESO' })
  if (!world || !fee.trim() || parseAmount(fee) === '0') return next
  fields.set('relatedId', next.transactions.at(-1)!.id)
  fields.set('quantity', '1')
  fields.set('description', '월드통합 관세')
  return record(next, fields, { ...draft, currency: 'MP', amount: fee })
}
