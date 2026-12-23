import {
  emptyData,
  makeWallets,
  uid,
  type Data,
  type PlaySession,
  type Transaction,
  type TxType,
} from '../../src/domain/model'

export const day = (d: number) => new Date(2025, 2, d, 12).toISOString()
export const eok = (n: number) => String(n * 100_000_000)

export function register(d: Data, name = '유월', accountId: string = uid()) {
  if (!d.accounts.some((a) => a.id === accountId)) d.accounts.push({ id: accountId, name: '계정 ' + name })
  const character = {
    id: uid(),
    accountId,
    name,
    world: '별빛',
    job: '마법사',
    memo: '',
    createdAt: day(1),
    archived: false,
    role: '본캐' as const,
  }
  d.characters.push(character)
  d.wallets.push(...makeWallets(character.id))
  return character
}

export function fixture() {
  const d = emptyData()
  register(d)
  return d
}

export function item(d: Data) {
  const id = uid()
  d.items.push({ id, name: '가상 장비', slot: '반지', memo: '' })
  return { itemId: id }
}

export function record(d: Data, type: TxType, amount: string, fields: Partial<Transaction> = {}) {
  const c = d.characters[0]
  const time = day(d.transactions.length + 1)
  const tx: Transaction = {
    id: uid(),
    type,
    amount,
    currency: 'MESO',
    characterId: c.id,
    accountId: c.accountId,
    category: '',
    description: '',
    occurredAt: time,
    createdAt: time,
    updatedAt: time,
    ...fields,
  }
  d.transactions.push(tx)
  return tx
}

export function session(d: Data, start: string, end?: string, fields: Partial<PlaySession> = {}) {
  const s: PlaySession = {
    id: uid(),
    start,
    end,
    characterId: d.characters[0].id,
    activity: '사냥',
    category: '',
    pcbang: false,
    ...fields,
  }
  d.sessions.push(s)
  return s
}
