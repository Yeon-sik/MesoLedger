import { subDays, subHours } from 'date-fns'
import { emptyData, makeWallets, uid, type Data, type Transaction } from './model'
export function sampleData(): Data {
  const data = emptyData()
  const today = new Date()
  const day = (n: number) => subDays(today, n).toISOString()
  const accountId = uid()
  data.profile = { ...data.profile, demo: true, name: '예시 장부' }
  data.accounts = [{ id: accountId, name: '모험가' }]
  data.characters = ['별빛나래', '달빛소다', '단풍조각'].map((name, i) => ({
    id: uid(),
    accountId,
    name,
    world: i === 2 ? '루나' : '스카니아',
    job: ['비숍', '나이트로드', '아델'][i],
    level: [283, 266, 254][i],
    memo: '',
    createdAt: day(165),
    archived: false,
    role: i === 0 ? '본캐' : i === 1 ? '부캐' : '주보캐',
  }))
  data.wallets = data.characters.flatMap((c) => makeWallets(c.id))
  const add = (
    i: number,
    days: number,
    type: Transaction['type'],
    amount: number,
    category: string,
    extra: Partial<Transaction> = {},
  ) => {
    const t: Transaction = {
      id: uid(),
      type,
      accountId,
      characterId: data.characters[i].id,
      currency: 'MESO',
      occurredAt: day(days),
      amount: String(amount),
      description: '',
      category,
      createdAt: day(days),
      updatedAt: day(days),
      ...extra,
    }
    data.transactions.push(t)
    return t.id
  }
  const hundred = 100000000
  add(0, 164, 'opening', 150 * hundred, '시작 잔액')
  for (let i = 0; i < 23; i++) {
    const days = 155 - i * 7
    const who = i % 3
    add(who, days, 'boss', (8 + (i % 5)) * hundred, '주간 보스')
    add(0, days - 1, 'hunt', ((i % 4) + 1) * hundred, '사냥')
    add(who, days - 1, 'expense', ((i % 3) + 1) * 25000000, '소모품')
    const payment = i % 4 === 0 ? add(who, days, 'pcbang', 4000, 'PC방', { currency: 'KRW' }) : undefined
    data.sessions.push({
      id: uid(),
      characterId: data.characters[who].id,
      start: subHours(subDays(today, days), 2).toISOString(),
      end: day(days),
      category: '주간 보스',
      activity: '보스',
      pcbang: !!payment,
      transactionId: payment,
    })
  }
  ;['새벽의 지팡이', '은하 망토', '별무리 반지'].forEach((name, i) => {
    const itemId = uid()
    data.items.push({ name, id: itemId, slot: ['무기', '망토', '반지'][i], memo: '' })
    add(i, 140 - i * 40, 'purchase', [100, 20, 12][i] * hundred, '장비', { itemId })
    add(i, 120 - i * 40, 'enhance', [20, 3, 1][i] * hundred, '강화', { itemId })
    if (i === 0)
      data.valuations.push({ id: uid(), itemId, amount: String(140 * hundred), valuedAt: day(1) })
    if (i === 1) add(i, 12, 'sale', 30 * hundred, '장비', { itemId, fee: String(hundred) })
  })
  data.settings.categories = ['주간 보스', '사냥', '소모품', '장비', '강화', 'PC방']
  return data
}
