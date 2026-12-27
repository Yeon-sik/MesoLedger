import { useMemo, useState } from 'react'
import type { Character, Data } from '../../domain/model'
import { formatAmount, parseAmount } from '../../domain/money'
import type { EnhanceEvent, parseHistory } from '../../providers/enhanceHistory'
import { kstTime } from '../../providers/privateHistory'
import { EntryForm, type EditorProps } from './controls'
import { historyCandidateLookup, saveHistoryCosts } from './historyCosts'
import { Paged } from './Pager'

function prepare(data: Data, owner: string, events: EnhanceEvent[]) {
  const findCandidates = historyCandidateLookup(data, owner)
  const choicesByPeriod = new Map<ReturnType<typeof findCandidates>, { id: string; label: string }[]>()
  const imported = new Set<string>()
  const manual = new Set<string>()
  const acquired = new Map<string, string>()
  for (const tx of data.transactions) {
    if (tx.enhanceFingerprint) imported.add(tx.enhanceFingerprint)
    else if (tx.type === 'enhance' && tx.characterId === owner)
      manual.add(tx.itemId + kstTime(tx.occurredAt).slice(0, 10))
    if (tx.type === 'purchase' && tx.itemId) acquired.set(tx.itemId, kstTime(tx.occurredAt))
  }
  return events.map((event) => {
    const duplicate = imported.has(event.fingerprint)
    const candidates = duplicate ? [] : findCandidates(event)
    let choices = choicesByPeriod.get(candidates)
    if (!choices) {
      choices = candidates.map(({ id, slot }) => ({
        id,
        label: slot + ' · ' + acquired.get(id) + ' 취득 · ' + id.slice(0, 6),
      }))
      if (candidates.length) choicesByPeriod.set(candidates, choices)
    }
    const day = manual.size ? kstTime(event.occurredAt).slice(0, 10) : ''
    return {
      event,
      duplicate,
      choices,
      itemId: candidates.length === 1 ? candidates[0].id : '',
      checkManual: !!manual.size && candidates.some((item) => manual.has(item.id + day)),
      enabled: false,
      price: '',
    }
  })
}
type Row = ReturnType<typeof prepare>[number]

function cost(input: string) {
  if (!input.trim()) return '0'
  try {
    const amount = parseAmount(input)
    return amount === '0' ? null : amount
  } catch {
    return null
  }
}

export function HistoryReview({
  review,
  character,
  back,
  ...props
}: EditorProps & {
  review: Awaited<ReturnType<typeof parseHistory>>
  character: Character
  back: () => void
}) {
  const [rows, setRows] = useState(() => prepare(props.data, character.id, review.events))
  const [confirmedWorld, setConfirmedWorld] = useState(false)
  const selected = rows.filter((row) => row.enabled)
  const canFill = (row: Row) => row.enabled && !row.price.trim() && !!row.event.suggestedMeso
  const fillCount = selected.filter(canFill).length
  const prices = selected.map((row) => cost(row.price))
  const total = prices.reduce<bigint>((sum, price) => sum + BigInt(price ?? 0), 0n)
  const invalid = prices.includes(null)
  const missingWorld = selected.some(({ event }) => !event.world)
  const duplicates = rows.filter((row) => row.duplicate).length
  const unmatched = rows.filter((row) => !row.duplicate && !row.choices.length).length
  const summaries = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { category } of review.events) counts.set(category, (counts.get(category) ?? 0) + 1)
    return Array.from(counts, ([label, n]) => label + ' ' + n + '건').join(' · ')
  }, [review])
  function change(row: Row, patch: Partial<Pick<Row, 'itemId' | 'enabled' | 'price'>>) {
    setRows((prev) => prev.map((r) => (r === row ? { ...r, ...patch } : r)))
  }
  const canSelect = (row: Row) => row.choices.length === 1 && !row.checkManual
  return (
    <EntryForm
      {...props}
      title="강화 내역 확인"
      submitLabel={selected.length + '건 장부에 등록'}
      submitDisabled={!selected.length || invalid || (missingWorld && !confirmedWorld)}
      apply={() =>
        saveHistoryCosts(
          props.data,
          character.id,
          selected.map(({ event, itemId, price }) => ({
            event,
            itemId,
            amount: price.trim() || '0',
          })),
        )
      }
    >
      <section className="wide history-guide history-summary">
        <div className="between">
          <strong>
            {character.name} · {character.world} · {rows.length}건
          </strong>
          <button type="button" onClick={back}>
            다시 불러오기
          </button>
        </div>
        <small>{summaries}</small>
        <small>
          이미 등록 {duplicates}건 · 장비 미연결 {unmatched}건 · 중복 응답 {review.duplicates}건 · 다른
          캐릭터 {review.excluded}건
        </small>
        {review.partial && (
          <small>다음 페이지가 있는 응답입니다. 다른 페이지 파일도 함께 선택하면 중복을 제외합니다.</small>
        )}
        {unmatched > 0 && (
          <small>
            강화 시점에 보유한 같은 이름의 장비만 연결됩니다. 누락된 장비는 취득 기록을 먼저 등록하세요.
          </small>
        )}
        <p>
          넥슨은 실제 차감액을 제공하지 않습니다. 메소를 비워 두면 사용 기록만 저장하고 잔액과 원가는 그대로
          유지합니다.
        </p>
        {rows.some((row) => row.event.suggestedMeso) && (
          <small>
            참고 단가는 잠재능력 1회 기준입니다. 할인, 등급 상승, 묶음 재설정 여부를 확인한 뒤 실제
            지출액으로 수정하세요.
          </small>
        )}
        <div className="actions">
          <button
            type="button"
            disabled={!rows.some(canSelect)}
            onClick={() => setRows(rows.map((row) => (canSelect(row) ? { ...row, enabled: true } : row)))}
          >
            자동 연결된 기록 선택
          </button>
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => setRows(rows.map((row) => ({ ...row, enabled: false })))}
          >
            전체 해제
          </button>
          {fillCount > 1 && (
            <button
              type="button"
              onClick={() =>
                setRows(
                  rows.map((row) => (canFill(row) ? { ...row, price: row.event.suggestedMeso! } : row)),
                )
              }
            >
              선택한 빈칸 {fillCount}건에 참고 단가 입력
            </button>
          )}
        </div>
        <small>같은 날 수기로 입력한 강화 비용이 있거나 장비가 여러 개면 직접 선택하세요.</small>
      </section>
      <Paged rows={rows}>
        {(slice) => (
          <div className="wide history-events">
            {slice.map((row) => {
              const { event, itemId, choices, duplicate, enabled, price } = row
              const bad = cost(price) === null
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
                        checked={enabled}
                        disabled={!itemId}
                        onChange={(e) => change(row, { enabled: e.target.checked })}
                      />
                      {event.target}
                    </label>
                    <small className="muted">{kstTime(event.occurredAt)} KST</small>
                  </div>
                  <small>{event.description}</small>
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
                      {choices.length > 1 && (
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
                        <div className="history-price">
                          <label>
                            사용 메소
                            <input
                              autoComplete="off"
                              maxLength={60}
                              value={price}
                              placeholder="사용 기록만"
                              aria-invalid={bad}
                              onChange={(e) => change(row, { price: e.target.value, enabled: true })}
                            />
                          </label>
                          {event.suggestedMeso && (
                            <button
                              type="button"
                              onClick={() => change(row, { price: event.suggestedMeso, enabled: true })}
                            >
                              참고 단가 {formatAmount(event.suggestedMeso, 'compact')} 입력
                            </button>
                          )}
                        </div>
                      )}
                      {bad && (
                        <small className="negative">양의 정수나 1억 5000만 형식으로 입력하세요.</small>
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
        <strong role="status">
          선택 {selected.length}건 · 사용 기록만 {prices.filter((v) => v === '0').length}건 ·{' '}
          {invalid ? '금액 확인 필요' : formatAmount(total) + ' 메소'}
        </strong>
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
