import { useEffect, useRef, useState } from 'react'
import { FileJson, KeyRound, Search } from 'lucide-react'
import { useNexonAccess } from '../../components/NexonAccess'
import { Modal } from '../../components/shared'
import type { Character } from '../../domain/model'
import { parseHistory, type EnhanceEvent } from '../../providers/enhanceHistory'
import {
  firstHistoryDate,
  historyFiles,
  historyKinds,
  kstTime,
  historyPages,
} from '../../providers/privateHistory'
import { CharacterOptions, type EditorProps } from './controls'
import { HistoryReview } from './HistoryReview'
import { historyRange, type HoldingPeriod } from './historyPeriod'
import { HistoryTargetSummary, periodLabel } from './HistoryTargetSummary'
import type { Asset } from './portfolio'
import './history-import.css'

const kinds = Object.keys(historyKinds) as EnhanceEvent['kind'][]

export function HistoryImport({
  roster,
  initialOwner,
  equipment,
  liveLevel,
  ...props
}: EditorProps & {
  roster: Character[]
  initialOwner?: string
  liveLevel?: (itemId: string) => number | undefined
  equipment?: { asset: Asset; periods: HoldingPeriod[]; justRegistered?: boolean }
}) {
  const { connected, manage, run } = useNexonAccess()
  const baseline = useRef(props.data)
  const periods = equipment?.periods.filter((p) => roster.some((c) => c.id === p.characterId)) ?? []
  const [periodIndex, setPeriodIndex] = useState(0)
  const period = periods[periodIndex]
  const target = equipment && period ? { asset: equipment.asset, period } : undefined
  const [owner, setOwner] = useState(initialOwner)
  const character = roster.find((c) => c.id === (period?.characterId ?? owner)) ?? roster[0]
  const range = historyRange(period)
  const expired = range.from > range.date
  const [source, setSource] = useState<'api' | 'files'>(expired ? 'files' : 'api')
  const [from, setFrom] = useState(range.from)
  const [date, setDate] = useState(range.date)
  const min = period ? range.from : firstHistoryDate()
  const max = period ? range.date : kstTime(Date.now()).slice(0, 10)
  const invalidRange = !from || !date || from > date || from < min || date > max
  const [types, setTypes] = useState(kinds)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState<Awaited<ReturnType<typeof parseHistory>>>()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  function changePeriod(index: number) {
    const next = historyRange(periods[index])
    setPeriodIndex(index)
    setFrom(next.from)
    setDate(next.date)
    setFiles([])
    setSource(next.from > next.date ? 'files' : 'api')
    setError('')
  }

  async function read() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try {
      const inputs =
        source === 'files'
          ? await historyFiles(files)
          : historyPages({ from, date, types }, controller.signal)
      if (controller.signal.aborted) return
      const result = await parseHistory(inputs, character)
      if (controller.signal.aborted) return
      if (!result.events.length) {
        setError(
          result.excluded
            ? '선택한 캐릭터와 월드에 맞는 기록이 없습니다. 닉네임과 월드를 확인하세요.'
            : '조회한 강화 기록이 없습니다. 최근 기록은 반영까지 최대 30분 걸릴 수 있습니다.',
        )
        return
      }
      setFiles([])
      setReview(result)
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err instanceof DOMException
            ? '조회가 중단되었습니다. 기간을 나누어 다시 시도하세요.'
            : err instanceof SyntaxError
              ? '넥슨 확률 정보 응답 JSON을 확인하세요.'
              : err instanceof Error
                ? err.message
                : '강화 기록을 읽지 못했습니다.',
        )
    } finally {
      active.current = null
      setBusy(false)
    }
  }

  if (equipment && (!target || baseline.current !== props.data)) {
    return (
      <Modal title="장비 강화 내역 대조" close={props.close}>
        <p role="alert">
          {!target
            ? '대조할 수 있는 보유 기간이 없습니다. 구매와 처분 일시를 확인하세요.'
            : '장부가 변경되었습니다. 장비를 다시 선택하세요.'}
        </p>
      </Modal>
    )
  }
  if (review)
    return (
      <HistoryReview
        {...props}
        liveLevel={liveLevel}
        character={character}
        target={target}
        review={review}
        back={() => setReview(undefined)}
      />
    )
  return (
    <Modal
      title={
        equipment?.justRegistered
          ? '구매한 장비의 강화 내역을 확인할까요?'
          : target
            ? '장비 강화 내역 대조'
            : '강화 내역 가져오기'
      }
      close={props.close}
    >
      <div className="stack history-import">
        {target ? (
          <>
            {equipment?.justRegistered && (
              <p className="muted">
                구매를 저장했습니다. 지금 건너뛰어도 장비 목록에서 다시 확인할 수 있습니다.
              </p>
            )}
            {periods.length > 1 && (
              <label>
                대조할 보유 기간
                <select
                  value={periodIndex}
                  disabled={busy}
                  onChange={(e) => changePeriod(Number(e.target.value))}
                >
                  {periods.map((p, index) => (
                    <option key={p.start} value={index}>
                      {roster.find((c) => c.id === p.characterId)?.name} · {periodLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <HistoryTargetSummary target={target} character={character} />
            {expired && (
              <small>이 기간은 넥슨 조회 기한이 지났습니다. 보관한 JSON 파일로 대조하세요.</small>
            )}
          </>
        ) : (
          <label>
            강화한 캐릭터
            <select
              value={character.id}
              disabled={busy}
              onChange={(e) => {
                setOwner(e.target.value)
                setError('')
              }}
            >
              <CharacterOptions data={props.data} characters={roster} />
            </select>
          </label>
        )}
        <div className="history-tabs" role="group" aria-label="불러오는 방법">
          <button
            disabled={busy || expired}
            aria-pressed={source === 'api'}
            onClick={() => {
              setSource('api')
              setFiles([])
              setError('')
            }}
          >
            <KeyRound /> 넥슨 API
          </button>
          <button
            disabled={busy}
            aria-pressed={source === 'files'}
            onClick={() => {
              setSource('files')
              setError('')
            }}
          >
            <FileJson /> JSON 파일
          </button>
        </div>
        {source === 'api' ? (
          <>
            <div className="history-guide">
              <div className="between">
                <strong>{connected ? '개인 API 키 연결됨' : '본인 계정의 강화 내역을 조회합니다.'}</strong>
                {connected && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setError('')
                      manage()
                    }}
                  >
                    다른 키 연결
                  </button>
                )}
              </div>
              {(!target || !connected) && (
                <small>
                  {connected
                    ? '연결한 계정의 기록에서 선택한 캐릭터와 월드의 이력만 추립니다.'
                    : '불러오기를 누르면 개인 키를 연결하고 선택한 캐릭터와 월드의 이력만 추립니다.'}
                </small>
              )}
            </div>
            <div className="form-grid">
              <label>
                시작일 (한국 시간)
                <input
                  type="date"
                  value={from}
                  disabled={busy}
                  min={min}
                  max={date}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                종료일 (한국 시간)
                <input
                  type="date"
                  value={date}
                  disabled={busy}
                  min={from}
                  max={max}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </div>
            {invalidRange && (
              <small className="negative">
                조회 기간을 {min}부터 {max} 사이로 지정하세요.
              </small>
            )}
            <div className="history-kinds" role="group" aria-label="강화 종류">
              {kinds.map((kind) => (
                <label key={kind}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={types.includes(kind)}
                    onChange={(e) =>
                      setTypes(e.target.checked ? [...types, kind] : types.filter((t) => t !== kind))
                    }
                  />
                  {historyKinds[kind]}
                </label>
              ))}
            </div>
            <small className="muted">
              {range.clipped
                ? '보유 기간 중 최근 2년만 조회합니다.'
                : '최근 2년 이내 기록만 조회할 수 있습니다.'}{' '}
              종류마다 API를 1회 이상 호출합니다.
            </small>
          </>
        ) : (
          <div className="history-guide">
            <label>
              넥슨 강화 이력 JSON
              <input
                type="file"
                accept="application/json,.json"
                multiple
                disabled={busy}
                onChange={(e) => {
                  setFiles(Array.from(e.target.files ?? []))
                  setError('')
                }}
              />
            </label>
            <small>
              <a
                href="https://openapi.nexon.com/ko/game/maplestory/?id=17"
                target="_blank"
                rel="noreferrer"
              >
                넥슨 확률 정보 조회
              </a>
              에서 받은 스타포스·잠재능력·큐브·소울 응답 파일을 선택하세요. 여러 페이지를 함께 선택할 수
              있습니다. 파일은 이 브라우저에서만 읽습니다.
            </small>
          </div>
        )}
        <small className="muted">
          강화 당시 보유한 장비와 대조합니다. 스타포스와 잠재능력 예상 비용을 확인하고 수정한 뒤 적용할
          내역을 고르세요.
        </small>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            className="primary"
            onClick={() => {
              if (source === 'files') void read()
              else run(read)
            }}
            disabled={busy || (source === 'files' ? !files.length : invalidRange || !types.length)}
          >
            <Search />
            {busy ? '불러오는 중…' : '강화 내역 불러오기'}
          </button>
          <button onClick={props.close}>{equipment?.justRegistered && !busy ? '나중에' : '취소'}</button>
        </div>
      </div>
    </Modal>
  )
}
