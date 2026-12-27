import { formatAmount } from '../../domain/money'
import { parseEquipmentLevel } from '../../domain/enhancementEstimate'
import { cost, type ReviewRow, type ReviewSettings } from './historyReviewData'

export function EstimateSettings({
  settings,
  update,
  rows,
  targeted,
}: {
  settings: ReviewSettings
  update: (next: ReviewSettings) => void
  rows: ReviewRow[]
  targeted: boolean
}) {
  const { levels, discounts, canDiscount } = settings
  const visible = new Set(rows.map((row) => row.itemId))
  const inputs = [...levels].filter(([id]) => visible.has(id))
  if (!inputs.length && !canDiscount) return null

  return (
    <div className="estimate-settings">
      {inputs.map(([id, hint]) => (
        <label className="estimate-level" key={id}>
          {!targeted && <small>{hint.label}</small>}
          <span>장비 레벨 · {hint.source}</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={hint.value}
            placeholder="기본 착용 레벨"
            aria-invalid={!!hint.value && !parseEquipmentLevel(hint.value)}
            onChange={(e) => {
              const next = new Map(levels)
              next.set(id, { ...hint, value: e.target.value, source: '직접 입력' })
              update({ ...settings, levels: next })
            }}
          />
          {hint.value && !parseEquipmentLevel(hint.value) && (
            <small className="negative">1~300 사이의 정수를 입력하세요.</small>
          )}
        </label>
      ))}
      {canDiscount && (
        <>
          <label>
            MVP 할인
            <select
              value={discounts.mvp}
              onChange={(e) =>
                update({ ...settings, discounts: { ...discounts, mvp: Number(e.target.value) } })
              }
            >
              <option value="0">없음</option>
              <option value="3">실버 3%</option>
              <option value="5">골드 5%</option>
              <option value="10">다이아 이상 10%</option>
            </select>
          </label>
          <label>
            PC방 할인
            <select
              value={discounts.pcRoom ? '5' : '0'}
              onChange={(e) =>
                update({ ...settings, discounts: { ...discounts, pcRoom: e.target.value === '5' } })
              }
            >
              <option value="0">없음</option>
              <option value="5">프리미엄 5%</option>
            </select>
          </label>
        </>
      )}
      <small>
        이번 조회에만 적용하며 직접 수정한 금액은 유지합니다.
        {canDiscount && ' MVP와 PC방은 17성 도달까지 할인됩니다.'}
      </small>
    </div>
  )
}

export function HistoryPrice({
  row,
  disabled,
  edit,
}: {
  row: ReviewRow
  disabled: boolean
  edit: (input?: string) => void
}) {
  const { estimate, price, edited } = row
  if (!estimate) return null
  const invalid = cost(price) === null
  return (
    <>
      <div className="estimate-line">
        {estimate.amount && <strong>예상 {formatAmount(estimate.amount)} 메소</strong>}
        <small>{estimate.basis}</small>
      </div>
      <div className="history-price">
        <label>
          <span>사용 메소{edited && <small> · {price.trim() ? '직접 수정' : '사용 기록만'}</small>}</span>
          <input
            autoComplete="off"
            maxLength={60}
            value={price}
            placeholder="사용 기록만"
            disabled={disabled}
            aria-invalid={invalid}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        {estimate.amount && (
          <button type="button" disabled={disabled} onClick={() => edit(edited ? undefined : '')}>
            {edited ? '예상액 복원' : '금액 비우기'}
          </button>
        )}
      </div>
      {invalid && <small className="negative">양의 정수나 1억 5000만 형식으로 입력하세요.</small>}
    </>
  )
}
