import { now, uid, type Currency, type Data, type Transaction } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { validate } from '../../domain/validation'

export type CostLine = {
  category: string
  currency: Currency
  unitPrice: string
  quantity: string
  description: string
}

type EquipmentCosts = {
  characterId: string
  occurredAt: string
  purchase?: {
    name: string
    slot: string
    memo: string
    amount: string
    world?: boolean
    equipmentLevel?: number
  }
  itemId?: string
  lines: CostLine[]
}

function amounts(line: CostLine) {
  const unitPrice = parseAmount(line.unitPrice)
  const quantity = parseAmount(line.quantity)
  if (unitPrice === '0' || quantity === '0') throw Error('단가와 수량은 0보다 커야 합니다.')
  const amount = BigInt(unitPrice) * BigInt(quantity)
  if (amount.toString().length > 30) throw Error('항목별 합계는 30자리 이내로 입력하세요.')
  return { unitPrice, quantity, amount }
}

export function lineAmount(line: CostLine): bigint {
  return amounts(line).amount
}

function expense(line: CostLine) {
  const { unitPrice, quantity, amount } = amounts(line)
  const category = line.category.trim()
  if (!category) throw Error('추가 비용 항목을 입력하세요.')
  return {
    category,
    currency: line.currency,
    description: line.description.trim(),
    amount: amount.toString(),
    costLine: { unitPrice, quantity },
  }
}

// Coalesce identical materials within this input only. Never merge past transactions.
function batch(lines: CostLine[]) {
  const grouped = new Map<string, ReturnType<typeof expense>>()
  for (const line of lines) {
    const row = expense(line)
    const key = JSON.stringify([row.category, row.currency, row.costLine.unitPrice, row.description])
    const previous = grouped.get(key)
    if (previous) {
      const quantity = BigInt(previous.costLine.quantity) + BigInt(row.costLine.quantity)
      grouped.set(key, expense({ ...line, quantity: quantity.toString() }))
    } else grouped.set(key, row)
  }
  return [...grouped.values()]
}

export function saveEquipmentCosts(data: Data, args: EquipmentCosts): Data {
  const { characterId, occurredAt, purchase, lines } = args
  const character = data.characters.find((c) => c.id === characterId && !c.archived)
  if (!character) throw Error('활성 캐릭터를 선택하세요.')
  if (purchase && args.itemId) throw Error('기존 장비는 구매 비용을 다시 등록할 수 없습니다.')
  const itemId = purchase ? uid() : args.itemId
  if (!itemId) throw Error('비용을 기록할 장비를 선택하세요.')
  if (!purchase && !lines.length) throw Error('추가 비용을 한 건 이상 입력하세요.')
  if (Date.parse(occurredAt) > Date.now()) throw Error('미래 일시는 기록할 수 없습니다.')

  const timestamp = now()
  const common = {
    characterId,
    accountId: character.accountId,
    itemId,
    occurredAt,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  const transactions = [...data.transactions]
  let items = data.items
  if (purchase) {
    const { name, slot, memo, equipmentLevel } = purchase
    if (!name.trim() || !slot.trim()) throw Error('아이템명과 장비 부위를 입력하세요.')
    items = [
      ...items,
      {
        id: itemId,
        name: name.trim(),
        slot: slot.trim(),
        memo: memo.trim(),
        ...(equipmentLevel != null && { equipmentLevel }),
      },
    ]
    transactions.push({
      ...common,
      id: uid(),
      type: 'purchase',
      amount: parseAmount(purchase.amount),
      currency: 'MESO',
      category: purchase.world ? '월드통합 구매' : '장비',
      description: '',
    })
  }
  // Same timestamp and insertion order ensure the ledger replays the purchase first.
  for (const row of batch(lines)) {
    transactions.push({ ...common, id: uid(), type: 'enhance', ...row })
  }
  return validate({
    ...data,
    items,
    transactions,
    settings: {
      ...data.settings,
      lastCharacterId: characterId,
      lastCategory: transactions.at(-1)?.category,
    },
  })
}

export function updateCostLine(data: Data, tx: Transaction, line: CostLine, occurredAt: string): Data {
  const current = data.transactions.find((t) => t.id === tx.id)
  if (!current?.costLine || current.type !== 'enhance')
    throw Error('수정할 장비 추가 비용을 찾을 수 없습니다.')
  if (Date.parse(occurredAt) > Date.now()) throw Error('미래 일시는 기록할 수 없습니다.')
  const updated = { ...current, ...expense(line), occurredAt, updatedAt: now() }
  return validate({
    ...data,
    transactions: data.transactions.map((t) => (t.id === current.id ? updated : t)),
  })
}
