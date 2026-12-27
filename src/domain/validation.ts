import { calculate } from './ledger'
import {
  currencies as walletCurrencies,
  dataSchema,
  isExpenseKind,
  type Currency,
  type Data,
  type Transaction,
  type TxType,
} from './model'

const currencies: Record<TxType, Currency[]> = {
  boss: ['MESO'],
  hunt: ['MESO'],
  other: ['MESO'],
  sale: ['MESO'],
  purchase: ['MESO'],
  enhance: ['MESO', 'MP', 'KRW'],
  discard: ['MESO'],
  itemTransfer: ['MESO'],
  expense: ['MESO', 'MP'],
  exchange: ['MESO', 'MP'],
  transfer: ['MESO', 'MP'],
  accountTransfer: ['MESO', 'MP'],
  opening: ['MESO', 'MP'],
  adjustment: ['MESO', 'MP'],
  charge: ['KRW'],
  cash: ['KRW'],
  pcbang: ['KRW'],
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function validateShape(t: Transaction) {
  check(currencies[t.type].includes(t.currency), '거래 유형에 맞는 통화를 선택하세요.')
  if (t.enhanceFingerprint)
    check(
      t.type === 'enhance' && t.costLine && !t.auctionFingerprint,
      '강화 이력은 단가와 수량이 있는 장비 강화 거래에만 연결할 수 있습니다.',
    )
  if (t.type === 'discard' || t.type === 'itemTransfer') {
    check(t.amount === '0', '장비 이전·폐기 금액은 0이어야 합니다.')
  } else if (t.enhanceFingerprint && t.amount === '0') {
    check(
      t.currency === 'MESO' && t.costLine?.quantity === '1' && t.costLine.unitPrice === '0',
      '금액이 없는 강화 이력은 메소 단가 0, 수량 1로만 기록할 수 있습니다.',
    )
  } else if (t.type !== 'opening' && t.type !== 'purchase') {
    check(BigInt(t.amount) > 0n, '거래 금액은 0보다 커야 합니다.')
  }
  if (t.type === 'sale') {
    check(BigInt(t.fee ?? '0') <= BigInt(t.amount), '수수료가 판매가보다 큽니다.')
  } else {
    check(t.fee === undefined, '판매 거래에만 수수료를 입력할 수 있습니다.')
  }
  if (t.type !== 'adjustment')
    check(t.decrease === undefined, '잔액 조정에만 감소 여부를 지정할 수 있습니다.')
  if (t.type === 'enhance' && t.currency !== 'MESO')
    check(t.costLine, '메이플포인트와 원화 장비 비용에는 단가와 수량이 필요합니다.')
  if (t.expenseName) {
    check(
      (t.type === 'expense' || t.type === 'cash') && isExpenseKind(t.category) && t.costLine,
      '아이템 지출의 유형, 분류, 단가와 수량을 확인하세요.',
    )
  }
  if (t.costLine) {
    check(
      t.type === 'enhance' || t.expenseName,
      '장비 추가 비용 또는 아이템 지출에만 단가와 수량을 입력할 수 있습니다.',
    )
    const count = BigInt(t.costLine.quantity)
    if (t.costLine.unitPrice === undefined) {
      check(
        t.expenseName && count > 1n && BigInt(t.amount) % count !== 0n,
        '묶음 지출의 총액과 수량을 확인하세요.',
      )
    } else {
      check(
        BigInt(t.costLine.unitPrice) * count === BigInt(t.amount),
        '단가와 수량을 곱한 값이 거래 금액과 일치하지 않습니다.',
      )
    }
  }
  const itemTx = ['purchase', 'sale', 'enhance', 'discard', 'itemTransfer'].includes(t.type)
  check(itemTx === !!t.itemId, '거래의 연결 장비가 올바르지 않습니다.')
  const transfer = ['transfer', 'accountTransfer', 'itemTransfer'].includes(t.type)
  check(transfer === !!t.toCharacterId, '이전 거래의 받는 캐릭터를 확인하세요.')
  if (t.type === 'exchange' || t.type === 'charge') {
    const target = t.currency === 'MP' ? 'MESO' : 'MP'
    check(
      t.toCurrency === target && t.toAmount && BigInt(t.toAmount) > 0n,
      '충전·교환 후 받을 통화와 금액을 확인하세요.',
    )
  } else {
    check(!t.toAmount && !t.toCurrency, '충전·교환 거래에만 받을 금액을 입력할 수 있습니다.')
  }
}

function validateTransactions(data: Data) {
  const characters = new Map(data.characters.map((c) => [c.id, c]))
  const transactionIds = new Set(data.transactions.map((t) => t.id))
  const items = new Set(data.items.map((i) => i.id))
  const purchased = new Map<string, number>()
  const closed = new Map<string, number>()
  const openings = new Set<string>()
  const signatures = new Map<string, boolean>()
  const enhancements = new Set<string>()
  for (const t of data.transactions) {
    validateShape(t)
    if (t.enhanceFingerprint) {
      check(!enhancements.has(t.enhanceFingerprint), '이미 등록된 강화 이력입니다.')
      enhancements.add(t.enhanceFingerprint)
    }
    check(
      characters.get(t.characterId)?.accountId === t.accountId,
      '거래의 계정과 캐릭터가 일치하지 않습니다.',
    )
    if (t.relatedId)
      check(
        t.relatedId !== t.id && transactionIds.has(t.relatedId),
        '관련 거래가 없거나 자기 자신을 참조합니다.',
      )
    if (t.toCharacterId) {
      const recipient = characters.get(t.toCharacterId)
      check(recipient && recipient.id !== t.characterId, '다른 캐릭터에게만 이전할 수 있습니다.')
      if (t.type === 'accountTransfer')
        check(recipient.accountId === t.accountId, '계정 내 이전은 같은 계정의 캐릭터에게만 가능합니다.')
    }
    if (t.type === 'opening') {
      const key = t.characterId + t.currency
      check(
        !openings.has(key),
        '캐릭터·통화별 시작 잔액은 한 번만 등록할 수 있습니다. 기존 거래를 수정해 주세요.',
      )
      openings.add(key)
    }
    if (t.itemId) {
      check(items.has(t.itemId), '거래가 참조하는 장비가 없습니다.')
      if (t.type === 'purchase') purchased.set(t.itemId, Date.parse(t.occurredAt))
      if (t.type === 'sale' || t.type === 'discard') closed.set(t.itemId, Date.parse(t.occurredAt))
    }
    const key = JSON.stringify([
      Date.parse(t.occurredAt),
      t.type,
      t.characterId,
      t.amount,
      t.currency,
      t.itemId,
      t.toCharacterId,
      t.toCurrency,
      t.toAmount,
      t.decrease ?? false,
      t.fee ?? '0',
      t.category.trim(),
      t.description.trim(),
      t.expenseName,
      t.costLine?.unitPrice,
      t.costLine?.quantity,
    ])
    // Different source IDs can represent two real attempts within one second.
    // Keep the ordinary duplicate check whenever either transaction was entered by hand.
    check(
      !signatures.has(key) || (signatures.get(key) && t.enhanceFingerprint),
      '같은 시각에 동일한 거래가 이미 있습니다. 발생 일시 또는 설명을 확인하세요.',
    )
    signatures.set(key, !!t.enhanceFingerprint)
  }
  check(items.size === purchased.size, '취득 거래가 없는 장비가 있습니다.')
  for (const v of data.valuations) {
    const at = Date.parse(v.valuedAt)
    check(purchased.has(v.itemId), '평가 대상 장비의 취득 기록이 없습니다.')
    check(
      at >= purchased.get(v.itemId)! && at <= (closed.get(v.itemId) ?? Infinity),
      '장비 보유 기간 안의 평가 일시를 입력하세요.',
    )
  }
  // This replay also checks owner transitions and invalidates edits/deletes
  // that would strand an enhancement, transfer or sale.
  calculate(data)
}

function validateSessions(data: Data, characters: Set<string>) {
  const transactions = new Map(data.transactions.map((t) => [t.id, t]))
  const linked = new Set<string>()
  const sessions = [...data.sessions].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  let until = -Infinity
  for (const session of sessions) {
    check(characters.has(session.characterId), '플레이 기록의 캐릭터를 찾을 수 없습니다.')
    const start = Date.parse(session.start)
    const end = session.end ? Date.parse(session.end) : Infinity
    check(start >= until, '다른 플레이 기록이나 실행 중인 타이머와 시간이 겹칩니다.')
    check(end > start, '종료 시각은 시작 시각보다 늦어야 합니다.')
    check(
      !session.end || end - start <= 366 * 86_400_000,
      '366일을 초과하는 플레이 기록은 나누어 입력하세요.',
    )
    if (session.transactionId) {
      const payment = transactions.get(session.transactionId)
      check(
        session.pcbang && payment?.type === 'pcbang' && payment.characterId === session.characterId,
        'PC방 결제와 플레이 기록의 캐릭터를 확인하세요.',
      )
      check(!linked.has(session.transactionId), '같은 PC방 결제를 여러 기록에 연결할 수 없습니다.')
      linked.add(session.transactionId)
    }
    until = end
  }
}

/** Validate an entire candidate state before committing any part of it. */
export function validate(input: unknown): Data {
  const result = dataSchema.safeParse(input)
  if (!result.success) {
    const path = result.error.issues[0]?.path.join('.') || 'data'
    throw new Error('데이터 형식이 잘못되었습니다. 필수 항목과 값의 범위를 확인하세요 (' + path + ').')
  }
  return validateReferences(result.data)
}

/** Only pass data already parsed by dataSchema or backupSchema. */
export function validateReferences(data: Data): Data {
  const ids = new Set([data.profile.id.toLowerCase()])
  for (const group of [
    data.accounts,
    data.characters,
    data.wallets,
    data.items,
    data.transactions,
    data.sessions,
    data.valuations,
    data.scenarios,
  ]) {
    for (const entity of group) {
      const id = entity.id.toLowerCase()
      check(!ids.has(id), '중복된 고유 ID가 있습니다.')
      ids.add(id)
    }
  }
  const accounts = new Set(data.accounts.map((a) => a.id))
  const characters = new Set(data.characters.map((c) => c.id))
  const nicknames = new Set(data.characters.map((c) => JSON.stringify([c.accountId, c.world, c.name])))
  check(
    new Set(data.accounts.map((a) => a.name)).size === data.accounts.length,
    '같은 이름의 계정이 있습니다. 계정 이름을 구분해 주세요.',
  )
  check(nicknames.size === data.characters.length, '같은 계정과 월드에 닉네임이 중복됩니다.')
  check(
    new Set(data.settings.categories).size === data.settings.categories.length,
    '중복된 카테고리가 있습니다.',
  )
  for (const c of data.characters) check(accounts.has(c.accountId), '캐릭터가 속한 계정이 없습니다.')
  if (data.settings.lastCharacterId)
    check(characters.has(data.settings.lastCharacterId), '최근 선택 캐릭터가 없습니다.')
  const wallets = new Set<string>()
  for (const w of data.wallets) {
    check(characters.has(w.characterId), '지갑의 소유 캐릭터가 없습니다.')
    const key = w.characterId + w.currency
    check(!wallets.has(key), '같은 캐릭터에 동일 통화 지갑이 중복됩니다.')
    wallets.add(key)
  }
  check(
    wallets.size === characters.size * walletCurrencies.length,
    '캐릭터마다 메소·포인트·원화 지갑이 필요합니다.',
  )
  validateTransactions(data)
  validateSessions(data, characters)
  return data
}
