import { useMemo, useState } from 'react'
import { expenseKinds, type Character } from '../../domain/model'
import { formatAmount, parseAmount } from '../../domain/money'
import { equipmentSlots } from '../../providers/itemIcons'
import { CharacterOptions, EntryForm, type EditorProps } from './controls'
import { auctionSuggestion, slotFor, type AuctionKind } from './auctionItems'
import { initialRow, purchaseIndex, reviewBatch, saveAuctionBatch, type BatchRow } from './auctionBatch'
import type { Receipt } from './auctionOcr'

export function AuctionBatchDialog({
  receipts,
  roster,
  initialOwner,
  locked,
  ...props
}: EditorProps & {
  receipts: Receipt[]
  roster: Character[]
  initialOwner: string
  locked: boolean
}) {
  const [owner, setOwner] = useState(initialOwner)
  const [rows, setRows] = useState(() => receipts.map(initialRow))
  const index = useMemo(() => purchaseIndex(props.data, owner), [props.data, owner])
  const [expanded, setExpanded] = useState<Set<number>>(
    () =>
      new Set(
        reviewBatch(props.data, initialOwner, rows, index).flatMap((r, i) =>
          r.error && !r.row.source.unverified ? [i] : [],
        ),
      ),
  )
  const review = reviewBatch(props.data, owner, rows, index)
  const selected = review.filter((r) => r.row.enabled && r.total)
  const itemCount = selected.reduce(
    (sum, { row, kind }) => sum + (kind === '장비' ? 1n : BigInt(parseAmount(row.quantity))),
    0n,
  )
  const duplicates = review.filter((r) => r.duplicate).length
  const errors = review.filter((r) => r.error && r.row.enabled).length
  const skipped = review.filter((r) => r.row.source.unverified).length
  const total = selected.reduce((sum, r) => sum + BigInt(r.total!), 0n)
  const mp = selected.reduce(
    (sum, { row }) => sum + (row.world && row.fee.trim() ? BigInt(parseAmount(row.fee)) : 0n),
    0n,
  )
  function update(i: number, patch: Partial<BatchRow>) {
    setRows((prev) => prev.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  }
  return (
    <EntryForm
      {...props}
      title="경매장 일괄 등록"
      submitLabel={selected.length + '건 일괄 등록'}
      submitDisabled={!selected.length || review.some((r) => r.error && r.row.enabled)}
      apply={() => saveAuctionBatch(props.data, owner, rows)}
    >
      <label className="wide">
        구매 캐릭터
        <select required disabled={locked} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <CharacterOptions data={props.data} characters={roster} />
        </select>
      </label>
      <div className="wide auction-summary" role="status">
        <strong>
          감지 {rows.length}건 · 선택 {selected.length}건 · 중복 {duplicates}건
          {errors > 0 && <span> · 확인 필요 {errors}건</span>}
          {skipped > 0 && <span> · 구매 미확인 {skipped}건</span>}
        </strong>
        <div>
          총 {formatAmount(itemCount)}개 · {formatAmount(total)} 메소
          {mp > 0n && ' · 관세 ' + formatAmount(mp) + ' MP'}
        </div>
        <small>
          구매일 00시로 저장합니다. 가격은 총액 기준이며 수량을 읽지 못하면 1개로 표시합니다. 오류가 있는
          행은 수정하거나 선택을 해제하세요.
        </small>
      </div>
      <datalist id="batch-slots">
        {equipmentSlots.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {review.map(({ row, kind, error, duplicate, total, unitPrice }, i) => {
        const suggestion = expanded.has(i) ? auctionSuggestion(row.name) : undefined
        const changeName = (name: string) => update(i, { name, slot: slotFor(name) || row.slot })
        return (
          <section className="wide auction-line" key={i} aria-label={i + 1 + '행'}>
            <div className="between">
              <label className="auction-toggle">
                <input
                  type="checkbox"
                  disabled={!!duplicate || row.source.unverified}
                  checked={row.enabled && !duplicate}
                  onChange={(e) => update(i, { enabled: e.target.checked })}
                />
                {i + 1}행
              </label>
              <strong className={error ? 'negative' : duplicate ? 'muted' : ''}>
                {duplicate ?? error ?? (row.enabled ? formatAmount(total!) + ' 메소' : '제외')}
              </strong>
            </div>
            <img src={row.source.preview} alt={i + 1 + '행 구매 내역'} />
            {row.source.unverified ? (
              <small className="muted">구매 완료 문구가 없어 제외했습니다.</small>
            ) : (
              <>
                <div className="between auction-caption">
                  <div>
                    <strong>{row.name || '이름 미확인'}</strong>
                    <small>
                      {[
                        kind || '미분류',
                        kind === '장비' ? row.slot : duplicate ? row.quantity + '개' : '',
                        row.day,
                        row.world ? (row.fee ? '관세 ' + row.fee + ' MP' : '월드통합 · 관세 미입력') : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                  <button
                    type="button"
                    aria-expanded={expanded.has(i)}
                    onClick={() =>
                      setExpanded((prev) => {
                        const next = new Set(prev)
                        if (next.has(i)) next.delete(i)
                        else next.add(i)
                        return next
                      })
                    }
                  >
                    {expanded.has(i) ? '접기' : '수정'}
                  </button>
                </div>
                {kind && kind !== '장비' && (!duplicate || expanded.has(i)) && (
                  <div className="auction-stack">
                    <label>
                      수량
                      <input
                        aria-label="수량"
                        value={row.quantity}
                        inputMode="numeric"
                        maxLength={60}
                        onChange={(e) => update(i, { quantity: e.target.value })}
                      />
                    </label>
                    <label>
                      금액 기준
                      <select
                        value={row.perUnit ? 'unit' : 'total'}
                        onChange={(e) => update(i, { perUnit: e.target.value === 'unit' })}
                      >
                        <option value="total">총액</option>
                        <option value="unit">단가</option>
                      </select>
                    </label>
                    <small>
                      {row.source.quantitySource &&
                        row.source.quantity === row.quantity &&
                        row.source.quantitySource + ' 인식 · '}
                      {!row.source.quantity && row.quantity === '1'
                        ? '수량 미인식 · 기본 1개'
                        : total &&
                          (unitPrice
                            ? '단가 ' +
                              formatAmount(unitPrice) +
                              ' 메소 × ' +
                              formatAmount(parseAmount(row.quantity)) +
                              '개'
                            : '묶음 총액으로 기록')}
                    </small>
                  </div>
                )}
                {expanded.has(i) && (
                  <div className="form-grid">
                    <label>
                      아이템명
                      <input
                        value={row.name}
                        maxLength={kind === '장비' ? 40 : 100}
                        onChange={(e) => changeName(e.target.value)}
                      />
                    </label>
                    <label>
                      구매 분류
                      <select
                        value={kind ?? ''}
                        onChange={(e) => update(i, { override: e.target.value as AuctionKind })}
                      >
                        <option value="" disabled>
                          분류 선택
                        </option>
                        {['장비', ...expenseKinds].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    {suggestion && (
                      <button className="wide" type="button" onClick={() => changeName(suggestion)}>
                        이름 후보 적용 · {suggestion}
                      </button>
                    )}
                    <label>
                      구매일
                      <input
                        type="date"
                        value={row.day}
                        onChange={(e) => update(i, { day: e.target.value })}
                      />
                    </label>
                    <label>
                      {row.perUnit && kind !== '장비' ? '단가' : '총액'} (메소)
                      <input
                        value={row.amount}
                        maxLength={60}
                        onChange={(e) => update(i, { amount: e.target.value })}
                      />
                    </label>
                    {kind === '장비' && (
                      <label>
                        장비 부위
                        <input
                          list="batch-slots"
                          maxLength={40}
                          value={row.slot}
                          onChange={(e) => update(i, { slot: e.target.value })}
                        />
                      </label>
                    )}
                    <label className="auction-toggle">
                      <input
                        type="checkbox"
                        checked={row.world}
                        onChange={(e) => update(i, { world: e.target.checked })}
                      />
                      월드통합 구매
                    </label>
                    {row.world && (
                      <label>
                        관세 (MP)
                        <input
                          value={row.fee}
                          placeholder="선택"
                          maxLength={60}
                          onChange={(e) => update(i, { fee: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                )}
                {duplicate && (
                  <small className="muted">
                    같은 캡처 또는 같은 캐릭터의 구매일·이름·수량·총액이 일치해 제외했습니다.
                  </small>
                )}
              </>
            )}
          </section>
        )
      })}
    </EntryForm>
  )
}
