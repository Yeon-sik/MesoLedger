import { useMemo, useState } from 'react'
import type { Character } from '../../domain/model'
import { parseEquipmentLevel } from '../../domain/enhancementEstimate'
import { formatAmount } from '../../domain/money'
import type { parseHistory } from '../../providers/enhanceHistory'
import { kstTime } from '../../providers/privateHistory'
import { EntryForm, type EditorProps } from './controls'
import { saveHistoryCosts } from './historyCosts'
import type { HistoryTarget } from './historyPeriod'
import { HistoryTargetSummary } from './HistoryTargetSummary'
import { EstimateSettings, HistoryPrice } from './HistoryEstimates'
import {
  canSelectTogether,
  cost,
  historyEntry,
  prepareHistory,
  priceRow,
  type ReviewRow,
  type ReviewSettings,
} from './historyReviewData'
import { Paged } from './Pager'

export function HistoryReview({
  review,
  character,
  target,
  liveLevel,
  back,
  ...props
}: EditorProps & {
  review: Awaited<ReturnType<typeof parseHistory>>
  character: Character
  target?: HistoryTarget
  liveLevel?: (itemId: string) => number | undefined
  back: () => void
}) {
  const [initial] = useState(() =>
    prepareHistory(props.data, character.id, review.events, target, liveLevel),
  )
  const [rows, setRows] = useState(initial.rows)
  const [settings, setSettings] = useState(initial.settings)
  const [confirmedEstimate, setConfirmedEstimate] = useState(false)
  const { counts } = initial
  const skipped = Object.entries({
    '구매 전': counts.beforePurchase,
    '보유 기간 밖': counts.outsidePeriod + counts.unmatched,
    '이미 등록': counts.duplicates,
    '다른 장비': counts.otherItem,
    '다른 캐릭터': review.excluded,
    '중복 응답': review.duplicates,
  })
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => reason + ' ' + count + '건')
    .join(' · ')
  const [confirmedWorld, setConfirmedWorld] = useState(false)
  const selected = rows.filter((row) => row.enabled)
  const automatic = selected.filter((row) => !row.edited && row.estimate?.amount)
  const autoTotal = automatic.reduce((total, row) => total + BigInt(row.price), 0n)
  const canRestore = (row: ReviewRow) => row.enabled && !row.price.trim() && !!row.estimate?.amount
  const restoreCount = selected.filter(canRestore).length
  const invalidLevel = selected.some((row) => {
    const level = settings.levels.get(row.itemId)?.value
    return level && !parseEquipmentLevel(level)
  })
  const prices = selected.map((row) => cost(row.price))
  const total = prices.reduce<bigint>((sum, price) => sum + BigInt(price ?? 0), 0n)
  const invalid = prices.includes(null)
  const missingWorld = selected.some(({ event }) => !event.world)

  const summaries = useMemo(() => {
    const counts = new Map<string, number>()
    for (const {
      event: { category },
    } of initial.rows)
      counts.set(category, (counts.get(category) ?? 0) + 1)
    return Array.from(counts, ([label, n]) => label + ' ' + n + '건').join(' · ')
  }, [initial])
  function replace(next: ReviewRow[]) {
    setRows(next)
    setConfirmedEstimate(false)
  }

  function recalculate(next: ReviewSettings) {
    setSettings(next)
    replace(rows.map((row) => priceRow(row, next)))
  }

  function change(
    row: ReviewRow,
    patch: Partial<Pick<ReviewRow, 'itemId' | 'enabled' | 'price' | 'edited'>>,
  ) {
    replace(rows.map((r) => (r === row ? priceRow({ ...r, ...patch }, settings) : r)))
  }
  return (
    <EntryForm
      {...props}
      title={target ? '이 장비에 강화 내역을 적용할까요?' : '강화 내역 확인'}
      submitLabel={selected.length + (target ? '건 이 장비에 적용' : '건 장부에 등록')}
      submitDisabled={
        !selected.length ||
        invalid ||
        invalidLevel ||
        (automatic.length > 0 && !confirmedEstimate) ||
        (missingWorld && !confirmedWorld)
      }
      apply={() => saveHistoryCosts(props.data, character.id, selected.map(historyEntry), target)}
    >
      {target && (
        <div className="wide">
          <HistoryTargetSummary target={target} character={character} />
        </div>
      )}
      <section className="wide history-guide history-summary">
        <div className="between">
          <strong>
            {target ? '적용 후보 ' : character.name + ' · ' + character.world + ' · '}
            {rows.length}건
          </strong>
          <button type="button" onClick={back}>
            다시 불러오기
          </button>
        </div>
        {summaries && <small>{summaries}</small>}
        {target ? (
          <>
            {skipped && <small>제외 · {skipped}</small>}
            {rows.length === 0 ? (
              <p>
                새로 적용할 내역이 없습니다. 장비명과 구매 일시를 확인하세요. 구매 정보는 장비 목록의 연필
                버튼으로 수정할 수 있습니다.
              </p>
            ) : (
              <p>넥슨 이력에는 개별 장비 번호가 없습니다. 이 장비에 쓴 내역만 고르세요.</p>
            )}
          </>
        ) : (
          <small>
            이미 등록 {counts.duplicates}건 · 장비 미연결 {counts.unmatched}건 · 중복 응답{' '}
            {review.duplicates}건 · 다른 캐릭터 {review.excluded}건
          </small>
        )}
        {review.partial && (
          <small>다음 페이지가 있는 응답입니다. 다른 페이지 파일도 함께 선택하면 중복을 제외합니다.</small>
        )}
        {!target && counts.unmatched > 0 && (
          <small>
            강화 시점에 보유한 같은 이름의 장비만 연결됩니다. 누락된 장비는 취득 기록을 먼저 등록하세요.
          </small>
        )}
        {!!rows.length && (
          <p>
            예상액은 실제 차감액과 다를 수 있습니다. 금액을 고치거나 비워서 사용 기록만 남길 수 있습니다.
          </p>
        )}
        <EstimateSettings settings={settings} update={recalculate} rows={rows} targeted={!!target} />
        {!!rows.length && (
          <div className="actions">
            <button
              type="button"
              disabled={!rows.some(canSelectTogether)}
              onClick={() =>
                replace(rows.map((row) => (canSelectTogether(row) ? { ...row, enabled: true } : row)))
              }
            >
              {target ? '겹치지 않는 후보 선택' : '자동 연결된 기록 선택'}
            </button>
            <button
              type="button"
              disabled={!selected.length}
              onClick={() => replace(rows.map((row) => ({ ...row, enabled: false })))}
            >
              전체 해제
            </button>
            {automatic.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  replace(
                    rows.map((row) =>
                      row.enabled && row.estimate?.amount && !row.edited
                        ? { ...row, price: '', edited: true }
                        : row,
                    ),
                  )
                }
              >
                선택한 예상액 {automatic.length}건 비우기
              </button>
            )}
            {restoreCount > 1 && (
              <button
                type="button"
                onClick={() =>
                  replace(
                    rows.map((row) =>
                      canRestore(row) ? priceRow({ ...row, edited: false }, settings) : row,
                    ),
                  )
                }
              >
                선택한 빈칸 {restoreCount}건 예상액 복원
              </button>
            )}
          </div>
        )}
        {rows.some((r) => r.choices.length > 1 || r.checkManual) && (
          <small>같은 날 수기 비용이 있거나 동명 장비가 여러 개면 개별 선택이 필요합니다.</small>
        )}
      </section>
      <Paged rows={rows}>
        {(slice) => (
          <div className="wide history-events">
            {slice.map((row) => {
              const { event, itemId, choices, duplicate, enabled } = row
              return (
                <section
                  className="history-event"
                  key={event.fingerprint}
                  aria-label={event.target + ' ' + event.category}
                >
                  <div className="between">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={
                          target
                            ? event.target + ' · ' + event.category + ' · ' + kstTime(event.occurredAt)
                            : undefined
                        }
                        checked={enabled}
                        disabled={!itemId}
                        onChange={(e) => change(row, { enabled: e.target.checked })}
                      />
                      {target ? event.description.replace(/^넥슨 · /, '') : event.target}
                    </label>
                    <small className="muted">{kstTime(event.occurredAt)} KST</small>
                  </div>
                  {!target ? (
                    <small>
                      {event.description}
                      {event.equipmentPart && ' · ' + event.equipmentPart}
                    </small>
                  ) : (
                    event.equipmentPart && (
                      <small className="muted">넥슨 장비 분류 · {event.equipmentPart}</small>
                    )
                  )}
                  {duplicate ? (
                    <span className="badge">이미 등록됨</span>
                  ) : !choices.length ? (
                    <small className="muted">보유 장비 없음 · 제외</small>
                  ) : (
                    <>
                      {row.checkManual && (
                        <small className="negative">
                          같은 날 수기 강화 기록이 있습니다. 중복 지출인지 확인하세요.
                        </small>
                      )}
                      {target && row.manual && (
                        <details className="history-existing">
                          <summary>수기 비용 {row.manual.length}건 비교</summary>
                          {row.manual.map((tx) => (
                            <div key={tx.id}>
                              {kstTime(tx.occurredAt).slice(11)} · {tx.category} · {formatAmount(tx.amount)}{' '}
                              {tx.currency === 'MESO' ? '메소' : tx.currency === 'KRW' ? '원' : 'MP'}
                            </div>
                          ))}
                        </details>
                      )}
                      {target && choices.length > 1 && (
                        <div className="history-existing">
                          <strong className="negative">
                            당시 같은 이름의 장비 {choices.length}개를 보유했습니다.
                          </strong>
                          {choices.map((choice) => (
                            <div key={choice.id}>
                              {choice.id === itemId ? '이 장비' : '다른 장비'} · {choice.label}
                            </div>
                          ))}
                        </div>
                      )}
                      {!target && choices.length > 1 && (
                        <label>
                          같은 이름의 장비 선택
                          <select
                            value={itemId}
                            onChange={(e) => change(row, { itemId: e.target.value, enabled: false })}
                          >
                            <option value="">취득일과 부위를 확인하세요</option>
                            {choices.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {itemId && (
                        <HistoryPrice
                          row={row}
                          disabled={!enabled && !canSelectTogether(row)}
                          edit={(price) =>
                            change(row, { edited: price !== undefined, price: price ?? '', enabled: true })
                          }
                        />
                      )}
                    </>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </Paged>
      <div className="history-guide wide">
        {target && (
          <div className="history-cost-preview">
            <span>현재 원가 {formatAmount(target.asset.state.cost)} 메소</span>
            <strong>
              적용 후 원가{' '}
              {invalid ? '금액 확인 필요' : formatAmount(target.asset.state.cost + total) + ' 메소'}
            </strong>
          </div>
        )}
        <strong role="status">
          선택 {selected.length}건 · 사용 기록만 {prices.filter((v) => v === '0').length}건 ·{' '}
          {invalid ? '금액 확인 필요' : formatAmount(total) + ' 메소'}
        </strong>
        {automatic.length > 0 && (
          <label>
            <input
              type="checkbox"
              checked={confirmedEstimate}
              onChange={(e) => setConfirmedEstimate(e.target.checked)}
            />
            자동 계산한 {automatic.length}건의 예상 비용 {formatAmount(autoTotal)} 메소를 확인했습니다.
          </label>
        )}
        {missingWorld && (
          <label>
            <input
              type="checkbox"
              checked={confirmedWorld}
              onChange={(e) => setConfirmedWorld(e.target.checked)}
            />
            월드 정보가 없는 기록이 {character.world}의 {character.name} 내역임을 확인했습니다.
          </label>
        )}
      </div>
    </EntryForm>
  )
}
