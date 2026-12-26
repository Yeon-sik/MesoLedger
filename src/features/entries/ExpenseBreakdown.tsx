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
  for (const event of asset.history) {
    if (!('type' in event) || event.type !== 'enhance') continue
    const categories = expenses[event.currency]
    const category = event.category.trim() || '기타 강화'
    categories.set(category, (categories.get(category) ?? 0n) + BigInt(event.amount))
  }
  const used = (Object.keys(expenses) as Currency[]).filter((currency) => expenses[currency].size)
  if (!used.length) return null

  return (
    <section className="gear-expenses" aria-label="항목별 추가 비용">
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
