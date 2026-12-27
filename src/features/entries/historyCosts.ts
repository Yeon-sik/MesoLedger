import { now, uid, type Character, type Data, type ItemAsset, type Transaction } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { validate } from '../../domain/validation'
import { ownedAt } from './transactions'
import { heldDuring, type HistoryTarget } from './historyPeriod'

export type HistoryEvent = {
  fingerprint: string
  name: string
  world?: string
  target: string
  occurredAt: string
  category: string
  description: string
}

function activeCharacter(data: Data, characterId: string) {
  if (data.profile.demo) return
  return data.characters.find((c) => c.id === characterId && !c.archived)
}

function matchesCharacter(character: Character, event: HistoryEvent) {
  return (
    character.name.toLowerCase() === event.name.trim().toLowerCase() &&
    (event.world === undefined || event.world.trim() === character.world)
  )
}

function validTime(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time) && time <= Date.now() && new Date(time).toISOString() === value
}

export const gearName = (name: string) => name.normalize('NFC').replace(/\s/g, '').toLowerCase()

type GearHistory = {
  items: ItemAsset[]
  changes: Transaction[]
  candidates: Map<number, ItemAsset[]>
}

// Canonical UTC timestamps sort chronologically. Include every change at the event time,
// leaving same-time ordering and transfer rules to the regular ledger replay.
function ownershipPeriod(changes: Transaction[], at: string) {
  let start = 0
  let end = changes.length
  while (start < end) {
    const middle = Math.floor((start + end) / 2)
    if (changes[middle].occurredAt <= at) start = middle + 1
    else end = middle
  }
  return start
}

/** One index per review. Never retain candidates across characters or ledger changes. */
export function historyCandidateLookup(data: Data, characterId: string) {
  const character = activeCharacter(data, characterId)
  const byName = new Map<string, GearHistory>()
  const byId = new Map<string, GearHistory>()
  for (const item of data.items) {
    const key = gearName(item.name)
    let group = byName.get(key)
    if (!group) {
      group = { items: [], changes: [], candidates: new Map() }
      byName.set(key, group)
    }
    group.items.push(item)
    byId.set(item.id, group)
  }
  for (const tx of data.transactions) {
    if (tx.itemId && tx.type !== 'enhance') byId.get(tx.itemId)?.changes.push(tx)
  }
  for (const { changes } of byName.values())
    changes.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))

  return (event: HistoryEvent): ItemAsset[] => {
    if (!character || !matchesCharacter(character, event) || !validTime(event.occurredAt)) return []
    const group = byName.get(gearName(event.target))
    if (!group) return []
    const period = ownershipPeriod(group.changes, event.occurredAt)
    if (!period) return []
    const cached = group.candidates.get(period)
    if (cached) return cached
    const subset = { ...data, items: group.items, transactions: group.changes, valuations: [] }
    const held = ownedAt(subset, characterId, event.occurredAt)
    const owned = new Set(held.map((item) => item.id))
    const matches = group.items.filter((item) => owned.has(item.id))
    group.candidates.set(period, matches)
    return matches
  }
}

export function historyCandidates(data: Data, characterId: string, event: HistoryEvent): ItemAsset[] {
  return historyCandidateLookup(data, characterId)(event)
}

export function saveHistoryCosts(
  data: Data,
  characterId: string,
  rows: { event: HistoryEvent; itemId: string; amount: string }[],
  target?: HistoryTarget,
): Data {
  const character = activeCharacter(data, characterId)
  if (!character) throw Error('개인 장부에서 활성 캐릭터를 선택하세요.')
  if (!rows.length) throw Error('등록할 강화 이력을 선택하세요.')
  const items = new Map(data.items.map((item) => [item.id, gearName(item.name)]))
  const timestamp = now()
  const added = rows.map(({ event, itemId, amount: input }): Transaction => {
    if (
      target &&
      (itemId !== target.asset.item.id ||
        characterId !== target.period.characterId ||
        !heldDuring(target.period, event.occurredAt))
    )
      throw Error('선택한 장비와 보유 기간에 해당하는 내역만 적용할 수 있습니다.')
    if (!matchesCharacter(character, event)) throw Error('강화 이력의 닉네임과 월드를 확인하세요.')
    if (!event.fingerprint) throw Error('강화 이력 식별자가 없습니다.')
    if (!validTime(event.occurredAt)) throw Error('강화 일시가 잘못되었거나 미래입니다.')
    if (items.get(itemId) !== gearName(event.target)) throw Error('강화 대상과 일치하는 장비를 선택하세요.')
    if (!event.category.trim()) throw Error('강화 항목을 확인하세요.')
    if (!input?.trim()) throw Error('지출 금액을 입력하거나 사용 기록만 선택하세요.')
    const amount = parseAmount(input)
    if (amount === '0' && input.trim() !== '0') throw Error('사용 기록만 남기려면 0을 입력하세요.')
    return {
      id: uid(),
      type: 'enhance',
      characterId,
      accountId: character.accountId,
      itemId,
      amount,
      currency: 'MESO',
      costLine: { quantity: '1', unitPrice: amount },
      enhanceFingerprint: event.fingerprint,
      category: event.category.trim(),
      description: event.description,
      occurredAt: event.occurredAt,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
  })
  // Validate the entire batch once. The ledger replay checks ownership at each timestamp,
  // and reference validation rejects duplicate source IDs across both new and saved rows.
  return validate({
    ...data,
    transactions: [...data.transactions, ...added],
    settings: { ...data.settings, lastCharacterId: characterId, lastCategory: added.at(-1)?.category },
  })
}
