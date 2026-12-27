import { useState } from 'react'
import { AmountField } from '../../components/shared'
import type { Currency, Data, ExpenseKind, Transaction } from '../../domain/model'
import { matchesSearch } from '../../domain/search'
import { Money } from './controls'
import { previewAmount } from './transactions'

import { catalog, aliases } from './expenseCatalog'

export function ExpenseFields({
  kind,
  source,
  data,
  characterId,
  price,
  setPrice,
  currency,
  setCurrency,
}: {
  kind: ExpenseKind
  source?: Transaction
  data: Data
  characterId: string
  price: string
  setPrice: (price: string) => void
  currency: Currency
  setCurrency: (currency: Currency) => void
}) {
  const groups = catalog[kind]
  const [group, selectGroup] = useState(Object.keys(groups)[0])
  const [name, setName] = useState(source?.category === kind ? (source.expenseName ?? '') : '')
  const [byTotal, setByTotal] = useState(
    source?.category === kind && !!source.costLine && !source.costLine.unitPrice,
  )
  const [quantity, setQuantity] = useState(
    source?.category === kind ? (source.costLine?.quantity ?? '1') : '1',
  )
  const recent = [
    ...new Set(
      data.transactions
        .filter((t) => t.characterId === characterId && t.category === kind && t.expenseName)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((t) => t.expenseName!),
    ),
  ].slice(0, 6)
  const options = name.trim()
    ? [...new Set([...recent, ...Object.values(groups).flat()])]
        .filter((n) => matchesSearch(name, n, aliases[n] ?? ''))
        .slice(0, 10)
    : group === '최근'
      ? recent
      : groups[group]
  const unit = previewAmount(price),
    count = previewAmount(quantity)
  return (
    <>
      <div className="wide stack entry-inset">
        <label>
          아이템명
          <input
            required
            name="expenseName"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="이름이나 별칭 검색 또는 직접 입력"
          />
        </label>
        <div className="tx-choices" role="group" aria-label="추천 분류">
          {[...(recent.length ? ['최근'] : []), ...Object.keys(groups)].map((g) => (
            <button
              type="button"
              key={g}
              aria-pressed={!name && group === g}
              onClick={() => {
                selectGroup(g)
                setName('')
              }}
            >
              {g}
            </button>
          ))}
        </div>
        {options.length > 0 && (
          <div className="actions expense-options">
            {options.map((n) => (
              <button type="button" key={n} aria-pressed={name === n} onClick={() => setName(n)}>
                {n}
              </button>
            ))}
          </div>
        )}
        <small className="muted">지난 이벤트 포함 · 목록에 없는 이름도 그대로 저장됩니다.</small>
      </div>
      <label className="wide">
        금액 기준
        <select
          name="priceMode"
          value={byTotal ? 'total' : 'unit'}
          onChange={(e) => setByTotal(e.target.value === 'total')}
        >
          <option value="unit">단가 (1개당)</option>
          <option value="total">총액 (수량 전체)</option>
        </select>
      </label>
      <AmountField
        label={byTotal ? '묶음 총액' : '단가'}
        value={price}
        onChange={setPrice}
        steps={currency === 'MESO'}
      />
      <label>
        수량
        <input
          name="quantity"
          inputMode="numeric"
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </label>
      <label>
        결제 수단
        <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
          <option value="MESO">메소</option>
          <option value="MP">메이플포인트</option>
          <option value="KRW">원화 (캐시 결제)</option>
        </select>
      </label>
      <div className="tx-preview" aria-live="polite">
        총 지출{' '}
        <strong>
          {unit && count ? (
            <Money data={data} currency={currency} value={byTotal ? unit : unit * count} />
          ) : (
            '—'
          )}
        </strong>
      </div>
      <small className="wide muted">
        {currency === 'MESO'
          ? '장비 비용에 이미 포함한 재료는 중복 입력하지 마세요.'
          : currency === 'MP'
            ? '사용한 MP만 차감합니다. 충전 금액은 다시 입력하지 마세요.'
            : '실제로 지불한 원화만 기록하세요. 충전한 MP를 썼다면 메이플포인트를 선택하세요.'}
      </small>
    </>
  )
}
