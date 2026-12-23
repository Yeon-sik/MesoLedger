import { calculate, type ItemState } from '../../domain/ledger'
import type { AssetValuation, Data, ItemAsset, Transaction } from '../../domain/model'
import { lookup } from './transactions'

export const statusText = { held: '보유', sold: '판매', discarded: '폐기' }
export type TimelineEvent = Transaction | AssetValuation
export const eventDate = (entry: TimelineEvent) =>
  'occurredAt' in entry ? entry.occurredAt : entry.valuedAt
export interface Asset {
  item: ItemAsset
  state: ItemState
  history: TimelineEvent[]
  owner: string
  archived: boolean
  purchase: Transaction
  sale?: Transaction
  additions: bigint
  proceeds: bigint | null
}

export function portfolio(data: Data) {
  const names = lookup(data)
  const characters = new Map(data.characters.map((c) => [c.id, c]))
  const metadata = new Map(data.items.map((i) => [i.id, i]))
  const histories = new Map<string, TimelineEvent[]>()
  for (const entry of [...data.transactions, ...data.valuations]) {
    if (!entry.itemId) continue
    const history = histories.get(entry.itemId) ?? []
    history.push(entry)
    histories.set(entry.itemId, history)
  }
  const assets = calculate(data)
    .items.map((state): Asset => {
      const item = metadata.get(state.id)!
      const character = characters.get(state.characterId)!
      const owner =
        names.accounts.get(character.accountId) + ' · ' + names.characters.get(state.characterId)
      const history = histories.get(state.id)!.sort((a, b) => eventDate(a).localeCompare(eventDate(b)))
      const purchase = history.find(
        (entry): entry is Transaction => 'type' in entry && entry.type === 'purchase',
      )!
      const sale = history.find((entry): entry is Transaction => 'type' in entry && entry.type === 'sale')
      const additions = state.cost - BigInt(purchase.amount)
      const proceeds = sale ? BigInt(sale.amount) - BigInt(sale.fee ?? '0') : null
      return {
        item,
        state,
        history,
        owner,
        archived: character.archived,
        purchase,
        sale,
        additions,
        proceeds,
      }
    })
    .reverse()
  return { assets, names }
}
