import type { Currency, Data } from '../../domain/model'
import { Money } from './controls'
import type { Asset } from './portfolio'
import './expense-breakdown.css'

const labels: Record<Currency, string> = { MESO: '메소', MP: 'MP', KRW: '현금' }

export function ExpenseBreakdown({ asset, data }: { asset: Asset; data: Data }) {
  const expenses: Record<Currency, Map<string, bigint>> = {
    MESO: new Map(),
    MP: new Map(),
    KRW: new Map(),
  }
  const usage = new Map<string, number>()
  let unpriced = 0
  let imported = 0
  let importedMeso = 0n
  for (const event of asset.history) {
    if (!('type' in event) || event.type !== 'enhance') continue
    const category = event.category.trim() || '기타 강화'
    if (event.enhanceFingerprint) {
      imported++
      if (event.currency === 'MESO') importedMeso += BigInt(event.amount)
    }
    if (event.enhanceFingerprint && event.amount === '0') {
      unpriced++
      usage.set(category, (usage.get(category) ?? 0) + 1)
      continue
    }
    const categories = expenses[event.currency]
    categories.set(category, (categories.get(category) ?? 0n) + BigInt(event.amount))
  }
  const used = (Object.keys(expenses) as Currency[]).filter((currency) => expenses[currency].size)
  if (!used.length && !unpriced) return null

  return (
    <section className="gear-expenses" aria-label="항목별 추가 비용">
      {imported > 0 && (
        <div className="gear-imported">
          <span>
            넥슨 강화 이력 {imported}건 · 금액 입력 {imported - unpriced}건
          </span>
          <strong>
            원가에 포함된 금액 <Money data={data} value={importedMeso} />
          </strong>
        </div>
      )}
      {unpriced > 0 && (
        <div role="group" aria-label="금액 미입력 사용 기록">
          <strong>사용 기록만 {unpriced}건</strong>
          {Array.from(usage, ([category, count]) => (
            <div className="muted" key={category}>
              {category} · {count}건
            </div>
          ))}
        </div>
      )}
      {used.map((currency) => {
        const rows = Array.from(expenses[currency])
        const total = rows.reduce((sum, [, amount]) => sum + amount, 0n)
        return (
          <dl key={currency}>
            <div>
              <dt>{labels[currency]} 추가 비용</dt>
              <dd>
                <Money data={data} value={total} currency={currency} />
              </dd>
            </div>
            {rows.map(([category, amount]) => (
              <div key={category}>
                <dt>{category}</dt>
                <dd>
                  <Money data={data} value={amount} currency={currency} />
                </dd>
              </div>
            ))}
          </dl>
        )
      })}
    </section>
  )
}
