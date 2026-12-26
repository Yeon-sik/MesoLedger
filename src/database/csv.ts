import { txLabels, type Data, type Transaction } from '../domain/model'

// The CSV targets human readers in spreadsheet programs. JSON is the lossless format.
function cell(raw: string | undefined): string {
  const value = (raw ?? '').replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
  const leading = value.replace(/^[\s\p{Cf}]+/u, '')
  // Keep formula triggers inert in Excel, including full-width input. Also prevent
  // Excel's default 15-significant-digit conversion from rounding large amounts.
  const asText = /^[=+@＝＋＠－-]/.test(leading) || /^\d{16,}$/.test(value)
  return `"${asText ? '\t' : ''}${value.replaceAll('"', '""')}"`
}

function row(values: (string | undefined)[]): string {
  return values.map(cell).join(',') + '\r\n'
}

export function exportCsv(data: Data, transactions: Transaction[] = data.transactions): string {
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const characters = new Map(data.characters.map((c) => [c.id, c]))
  const items = new Map(data.items.map((i) => [i.id, i.name]))
  const header = row([
    '거래 ID',
    '발생 일시(UTC)',
    '거래 유형',
    '계정',
    '월드',
    '캐릭터',
    '금액',
    '통화',
    '구분',
    '장비',
    '판매 수수료',
    '이전 대상',
    '받은 금액',
    '받은 통화',
    '카테고리',
    '설명',
    '계정 ID',
    '캐릭터 ID',
    '장비 ID',
    '이전 대상 ID',
    '관련 거래 ID',
    '생성 일시(UTC)',
    '수정 일시(UTC)',
    '장비 비용 단가',
    '장비 비용 수량',
    '지출 아이템명',
    '아이템 단가',
    '아이템 수량',
  ])
  const lines = transactions.map((t) => {
    const character = characters.get(t.characterId)
    return row([
      t.id,
      t.occurredAt,
      txLabels[t.type],
      accounts.get(t.accountId),
      character?.world,
      character?.name,
      t.amount,
      t.currency,
      t.type === 'adjustment' ? (t.decrease ? '감소' : '증가') : '',
      t.itemId && items.get(t.itemId),
      t.fee,
      t.toCharacterId && characters.get(t.toCharacterId)?.name,
      t.toAmount,
      t.toCurrency,
      t.category,
      t.description,
      t.accountId,
      t.characterId,
      t.itemId,
      t.toCharacterId,
      t.relatedId,
      t.createdAt,
      t.updatedAt,
      t.itemId ? t.costLine?.unitPrice : undefined,
      t.itemId ? t.costLine?.quantity : undefined,
      t.expenseName,
      t.expenseName ? t.costLine?.unitPrice : undefined,
      t.expenseName ? t.costLine?.quantity : undefined,
    ])
  })
  return '\uFEFF' + header + lines.join('')
}
