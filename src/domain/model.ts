import { z } from 'zod'

export const uid = () => crypto.randomUUID()
export const now = () => new Date().toISOString()
export const SCHEMA_VERSION = 2
export const txLabels = {
  boss: '보스 수익',
  hunt: '사냥 수익',
  sale: '아이템 매각',
  other: '기타 메소 유입',
  purchase: '아이템 구매',
  enhance: '장비 강화',
  expense: '소비성 지출',
  cash: '캐시 결제',
  charge: '메이플포인트 충전',
  exchange: '공식 통화 교환',
  pcbang: 'PC방 결제',
  transfer: '캐릭터 간 이전',
  accountTransfer: '계정 내 재화 이전',
  opening: '시작 잔액',
  adjustment: '잔액 조정',
  discard: '장비 폐기',
  itemTransfer: '장비 이전',
} as const
export type TxType = keyof typeof txLabels
export const currencies = ['MESO', 'KRW', 'MP'] as const
const currency = z.enum(currencies)
export type Currency = z.infer<typeof currency>
const id = z.uuid()
const name = z.string().trim().min(1).max(40)
const memo = z.string().max(1000)
const category = z.string().trim().max(50)
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/)
const amount = z.string().regex(/^(0|[1-9]\d{0,29})$/, '금액은 30자리 이내 정수로 입력하세요.')
const date = z.iso
  .datetime()
  .refine(
    (x) => Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x,
    '일시 형식을 확인하세요.',
  )
const obj = z.strictObject
const profile = obj({ id, name, demo: z.boolean() })
const account = obj({ id, name })
const character = obj({
  id,
  accountId: id,
  name,
  world: name,
  job: name,
  level: z.number().int().min(1).max(999).optional(),
  role: z.enum(['본캐', '부캐', '주보캐']),
  memo,
  createdAt: date,
  archived: z.boolean(),
})
const wallet = obj({ id, characterId: id, currency })
const item = obj({ id, name, slot: name, memo, equipmentLevel: z.int().min(1).max(300).optional() })
export const expenseKinds = ['소비 아이템', '기타 아이템', '캐시 아이템'] as const
export type ExpenseKind = (typeof expenseKinds)[number]
export function isExpenseKind(value: string): value is ExpenseKind {
  return expenseKinds.some((kind) => kind === value)
}
const transaction = obj({
  id,
  type: z.enum(Object.keys(txLabels) as [TxType, ...TxType[]]),
  amount,
  currency,
  occurredAt: date,
  accountId: id,
  characterId: id,
  itemId: id.optional(),
  category,
  description: memo,
  relatedId: id.optional(),
  createdAt: date,
  updatedAt: date,
  fee: amount.optional(),
  toCharacterId: id.optional(),
  toCurrency: currency.optional(),
  toAmount: amount.optional(),
  decrease: z.boolean().optional(),
  auctionFingerprint: fingerprint.optional(),
  enhanceFingerprint: fingerprint.optional(),
  expenseName: z.string().trim().min(1).max(100).optional(),
  costLine: obj({ unitPrice: amount.optional(), quantity: amount }).optional(),
})
const session = obj({
  id,
  characterId: id,
  start: date,
  end: date.optional(),
  activity: z.enum(['보스', '사냥', '이벤트', '기타']),
  category,
  pcbang: z.boolean(),
  transactionId: id.optional(),
})
const valuation = obj({ id, itemId: id, amount, valuedAt: date })
const scenario = obj({
  id,
  name,
  investment: amount,
  weekly: amount,
  maintenance: amount,
  resale: amount,
  weeks: z.number().int().min(1).max(5200),
  balance: amount,
})
const settings = obj({
  theme: z.enum(['dark', 'light']),
  unit: z.enum(['full', 'compact']),
  categories: z.array(category.min(1)).max(500),
  lastCharacterId: id.optional(),
  lastCategory: category.optional(),
  hourlyValue: amount.optional(),
})
export const dataSchema = obj({
  profile,
  accounts: z.array(account),
  characters: z.array(character),
  wallets: z.array(wallet),
  items: z.array(item),
  transactions: z.array(transaction),
  sessions: z.array(session),
  valuations: z.array(valuation),
  scenarios: z.array(scenario),
  settings,
})
const metadata = obj({
  format: z.literal('meso-ledger'),
  schemaVersion: z.literal(SCHEMA_VERSION),
  exportedAt: date,
})
export const backupSchema = metadata.extend(dataSchema.shape)
export type Data = z.infer<typeof dataSchema>
export type BackupMetadata = z.infer<typeof metadata>
export type Profile = Data['profile']
export type GameAccount = Data['accounts'][number]
export type Character = Data['characters'][number]
export type Wallet = Data['wallets'][number]
export type ItemAsset = Data['items'][number]
export type Transaction = Data['transactions'][number]
export type PlaySession = Data['sessions'][number]
export type PcbangSession = PlaySession & { pcbang: true }
export type AssetValuation = Data['valuations'][number]
export type Scenario = Data['scenarios'][number]
export type AppSettings = Data['settings']
export const makeWallets = (characterId: string): Wallet[] =>
  currencies.map((currency) => ({ id: uid(), characterId, currency }))
export const emptyData = (): Data => ({
  profile: { id: uid(), name: '내 장부', demo: false },
  accounts: [],
  characters: [],
  wallets: [],
  items: [],
  transactions: [],
  sessions: [],
  valuations: [],
  scenarios: [],
  settings: { theme: 'dark', unit: 'compact', categories: [] },
})
