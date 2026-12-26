import { useEffect, useMemo, useState } from 'react'
import { format, parseISO, subMinutes } from 'date-fns'
import { Play, Square, Plus, Clock3 } from 'lucide-react'
import { AmountField, Modal, type PageProps } from '../../components/shared'
import { useBookScope } from '../../components/BookScope'
import { Help } from '../../components/Help'
import { uid, type Data, type PlaySession } from '../../domain/model'
import { parseAmount, formatAmount } from '../../domain/money'
import { Chart } from './Chart'
import { clock, duration, localInput } from './math'
import { Metric, useSummary } from './Summary'
import { characterNames, charactersIn, timeCharts } from './reports'
import { initialInfo, sessionData, sessionTime, type SessionInfo } from './sessions'

const displayTime = (date: string) => format(parseISO(date), 'yyyy.MM.dd HH:mm:ss')
const message = (error: unknown) => (error instanceof Error ? error.message : '기록을 확인하세요.')

function Info({
  data,
  players,
  value,
  onChange,
  original,
}: {
  data: Data
  players: Data['characters']
  value: SessionInfo
  onChange: (info: SessionInfo) => void
  original?: string
}) {
  const listId = original ? 'ml-edit-categories' : 'ml-start-categories'
  const names = characterNames(data)
  return (
    <div className="form-grid">
      <label>
        플레이 캐릭터
        <select
          required
          value={value.characterId}
          onChange={(e) => onChange({ ...value, characterId: e.target.value })}
        >
          <option value="">선택하세요</option>
          {players.map((c) => (
            <option key={c.id} value={c.id}>
              {names.get(c.id)}
            </option>
          ))}
        </select>
      </label>
      <label>
        활동 유형
        <select
          value={value.activity}
          onChange={(e) => onChange({ ...value, activity: e.target.value as PlaySession['activity'] })}
        >
          {['보스', '사냥', '이벤트', '기타'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        카테고리 (선택)
        <input
          list={listId}
          maxLength={50}
          placeholder="수익 기록과 같은 이름"
          value={value.category}
          onChange={(e) => onChange({ ...value, category: e.target.value })}
        />
      </label>
      <datalist id={listId}>
        {[
          ...new Set([
            ...data.settings.categories,
            ...data.transactions
              .filter((t) => t.characterId === value.characterId && t.type === 'boss' && t.category)
              .map((t) => t.category),
          ]),
        ].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </datalist>
      <label className="ml-check">
        <input
          type="checkbox"
          checked={value.pcbang}
          onChange={(e) => onChange({ ...value, pcbang: e.target.checked })}
        />{' '}
        PC방 이용
      </label>
    </div>
  )
}

type TimeProps = Pick<PageProps, 'data' | 'save'>
type PlayerProps = TimeProps & { players: Data['characters'] }

function SessionEditor({
  data,
  players,
  save,
  previous,
  close,
}: { previous?: PlaySession; close: () => void } & PlayerProps) {
  const payment = data.transactions.find((t) => t.id === previous?.transactionId)
  const [info, setInfo] = useState<SessionInfo>(
    previous
      ? {
          activity: previous.activity,
          category: previous.category,
          characterId: previous.characterId,
          pcbang: previous.pcbang,
        }
      : initialInfo(data, players),
  )
  const [start, setStart] = useState(previous ? localInput(parseISO(previous.start)) : '')
  const [stopTime] = useState(() => previous?.end ?? new Date().toISOString())
  const [end, setEnd] = useState(() => localInput(parseISO(stopTime)))
  const [charge, setCharge] = useState(payment?.amount ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const stopping = previous && !previous.end
  async function submit() {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const record: PlaySession = {
        ...info,
        id: previous?.id ?? uid(),
        start: sessionTime(start, previous?.start),
        end: sessionTime(end, previous ? stopTime : undefined),
      }
      if (Date.parse(record.end!) <= Date.parse(record.start))
        throw new Error('종료 시각은 시작 시각보다 늦어야 합니다.')
      const next = sessionData(data, record, charge, previous)
      if (
        payment &&
        !next.transactions.some((t) => t.id === payment.id) &&
        !confirm('연결된 PC방 결제 기록도 함께 삭제합니다. 계속할까요?')
      )
        return
      if (await save(next, '플레이 기록을 저장했습니다.')) close()
      else setError('날짜가 겹치거나 저장에 실패했습니다. 다른 플레이 기록과 저장 상태를 확인하세요.')
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={stopping ? '타이머 종료' : previous ? '플레이 기록 수정' : '플레이 시간 입력'}
      close={close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Info
          data={data}
          players={players}
          value={info}
          onChange={setInfo}
          original={previous?.characterId ?? 'manual'}
        />
        {!previous && (
          <div className="ml-title">
            <span className="muted">종료 시각 기준</span>
            <div className="ml-switch" role="group" aria-label="플레이 시간 빠른 입력">
              {[30, 60, 120].map((minutes) => {
                const startAt = subMinutes(parseISO(end), minutes)
                const from =
                  startAt.getFullYear() > 0 && startAt.getFullYear() <= 9999 ? localInput(startAt) : ''
                return (
                  <button
                    key={minutes}
                    type="button"
                    disabled={!from}
                    aria-pressed={!!from && start === from}
                    onClick={() => setStart(from)}
                  >
                    {minutes}분
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div className="form-grid">
          <label>
            시작 시각
            <input
              type="datetime-local"
              step="1"
              value={start}
              required
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            종료 시각
            <input
              type="datetime-local"
              step="1"
              value={end}
              required
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        {info.pcbang && (
          <>
            <AmountField
              label="PC방 결제 금액 (원, 선택)"
              value={charge}
              onChange={setCharge}
              required={false}
            />
            <p className="muted">
              {payment
                ? '연결된 결제를 함께 수정합니다. 금액을 지우면 삭제 여부를 확인합니다.'
                : '장부에 이미 기록한 결제는 비워 두세요. 입력한 금액은 시작 시각의 PC방 결제로 추가합니다.'}
            </p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            {stopping ? '기록 계속' : '취소'}
          </button>
          <button type="submit" disabled={busy} className="primary">
            {stopping ? '종료하고 저장' : '시간 저장'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Timer({
  data,
  players,
  save,
  running,
  edit,
  remove,
}: { running?: PlaySession; edit: () => void; remove: () => void } & PlayerProps) {
  const [info, setInfo] = useState(() => initialInfo(data, players))
  const { accountId, characterId, select } = useBookScope()
  const owner = running && data.characters.find((c) => c.id === running.characterId)
  const outside =
    owner && ((characterId && owner.id !== characterId) || (accountId && owner.accountId !== accountId))
  const [active, setActive] = useState('')
  const [time, setTime] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setTime(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  async function begin() {
    if (busy) return
    setBusy(true)
    try {
      const session = { ...info, id: uid(), start: new Date().toISOString() }
      setActive(session.id)
      setTime(Date.now())
      await save(sessionData(data, session, ''), '타이머를 시작했습니다.')
    } finally {
      setBusy(false)
    }
  }
  if (running)
    return (
      <section className="panel stack">
        <div className="between">
          <h3>
            {outside
              ? '다른 캐릭터의 타이머 작동 중'
              : running.id === active
                ? '타이머 작동 중'
                : '진행 중인 기록을 찾았습니다'}
          </h3>
          <span className="badge">
            {running.activity}
            {running.pcbang ? ' · PC방' : ''}
          </span>
        </div>
        <div className="ml-title">
          <div className="ml-counter">{clock(Math.max(0, time - Date.parse(running.start)))}</div>
          <Help label="타이머">
            창을 닫은 시간도 포함합니다. 종료할 때 실제 종료 시각을 바꿀 수 있습니다.
          </Help>
        </div>
        <p>
          {characterNames(data).get(running.characterId)} · {running.category || '미분류'} ·{' '}
          {displayTime(running.start)} 시작
        </p>
        <div className="row">
          {outside && owner ? (
            <button onClick={() => select(owner.accountId, owner.id)}>{owner.name} 보기</button>
          ) : (
            running.id !== active && (
              <button onClick={() => setActive(running.id)}>
                <Play size={15} /> 이어가기
              </button>
            )
          )}
          <button className="primary" onClick={edit}>
            <Square size={15} /> 타이머 종료
          </button>
          <button className="danger" onClick={remove}>
            기록 취소
          </button>
        </div>
      </section>
    )
  return (
    <section className="panel stack">
      <div className="between">
        <div className="ml-title">
          <h3 className="row">
            <Clock3 size={18} /> 플레이 타이머
          </h3>
          <Help label="플레이 타이머">창을 닫아도 계속됩니다. 종료 후 플레이 시간에 합산합니다.</Help>
        </div>
        <button onClick={edit}>
          <Plus size={16} /> 수동 입력
        </button>
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void begin()
        }}
      >
        <Info data={data} players={players} value={info} onChange={setInfo} />
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>
            <Play size={16} /> 타이머 시작
          </button>
        </div>
      </form>
    </section>
  )
}

function HourlyValue({ data, save, value }: TimeProps & { value: string }) {
  const [raw, setRaw] = useState(data.settings.hourlyValue ?? '')
  const [error, setError] = useState('')
  async function apply() {
    try {
      const hourlyValue = raw.trim() ? parseAmount(raw) : undefined
      setError('')
      await save({ ...data, settings: { ...data.settings, hourlyValue } }, '시간당 가치를 저장했습니다.')
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        e.preventDefault()
        void apply()
      }}
    >
      <div className="between">
        <div className="ml-title">
          <h3>가정한 기회비용</h3>
          <Help label="기회비용">
            플레이 시간에 시간당 가치를 곱한 가정값입니다. 실지출과 분리하며 비워서 저장하면 가정을
            해제합니다.
          </Help>
        </div>
        <strong>{value}</strong>
      </div>
      <div className="ml-apply">
        <AmountField label="시간당 가치 (원)" value={raw} onChange={setRaw} required={false} />
        <button>가치 저장</button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export function Time({ data, save, go }: PageProps) {
  const { result, filters, invalid, amount } = useSummary(data, true)
  const { accountId, characterId } = useBookScope()
  const players = charactersIn(data, { accountId, characterId }).filter((c) => !c.archived)
  const charts = useMemo(() => timeCharts(data, result), [data, result])
  const running = data.sessions.find((s) => !s.end)
  const [editor, setEditor] = useState<PlaySession | 'new' | null>(null)
  const previous = editor && editor !== 'new' ? editor : undefined
  // A timer remains attached to its original character even when stopped from another account.
  const editorPlayers =
    previous && !players.some((c) => c.id === previous.characterId)
      ? data.characters.filter((c) => c.id === previous.characterId)
      : players
  const names = characterNames(data)
  const payments = new Map(data.transactions.map((t) => [t.id, t]))
  async function remove(s: PlaySession) {
    const text = s.end ? '플레이 기록을 삭제합니다.' : '진행 중인 타이머를 저장하지 않고 취소합니다.'
    if (
      !confirm(text + (s.transactionId ? ' 연결된 PC방 결제는 거래 장부에 남습니다.' : '') + ' 계속할까요?')
    )
      return
    await save(
      { ...data, sessions: data.sessions.filter((x) => x.id !== s.id) },
      '시간 기록을 삭제했습니다.',
    )
  }
  return (
    <div className="stack ml-insights">
      {!running && !players.length ? (
        <section className="panel empty">
          <p>기록을 시작하려면 활성 캐릭터가 필요합니다.</p>
          <button onClick={() => go('characters')}>캐릭터 관리</button>
        </section>
      ) : (
        <Timer
          key={accountId + ':' + characterId}
          data={data}
          players={players}
          save={save}
          running={running}
          edit={() => setEditor(running ?? 'new')}
          remove={() => running && void remove(running)}
        />
      )}
      {editor && (
        <SessionEditor
          data={data}
          players={editorPlayers}
          save={save}
          previous={previous}
          close={() => setEditor(null)}
        />
      )}
      <div className="between">
        <h2>플레이 분석</h2>
        {running && players.length > 0 && (
          <button onClick={() => setEditor('new')}>
            <Plus size={16} /> 수동 입력
          </button>
        )}
      </div>
      {filters}
      {!invalid && (
        <>
          <div className="ml-metrics">
            <Metric label="플레이 시간" featured>
              {duration(result.timeMs)}
            </Metric>
            <Metric
              label="시간당 활동 순수익"
              color={result.hourlyIncome !== null && result.hourlyIncome < 0n ? 'negative' : ''}
            >
              {result.hourlyIncome === null ? '—' : amount(result.hourlyIncome, true) + ' 메소'}
            </Metric>
            <Metric label="PC방 이용" note={`결제 ${amount(result.ledger.pcbang)}원`}>
              {duration(result.pcMs)}
            </Metric>
            <Metric
              label="PC방 시간당 실지출"
              help="조회 기간에 결제한 PC방 금액을 해당 기간에 이용한 시간으로 나누고 소수점 이하는 버립니다."
            >
              {result.hourlyPc === null ? '—' : amount(result.hourlyPc) + '원'}
            </Metric>
          </div>
          <HourlyValue
            key={data.settings.hourlyValue}
            data={data}
            save={save}
            value={result.opportunity === null ? '미설정' : amount(result.opportunity) + '원'}
          />
          <section className="panel stack">
            <h3>플레이 기록</h3>
            {result.slices.length === 0 ? (
              <p className="empty">조회 기간에 종료한 플레이 기록이 없습니다.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>캐릭터</th>
                      <th>활동</th>
                      <th>시작 · 종료</th>
                      <th className="num">기간 내 시간</th>
                      <th className="num">연결 결제</th>
                      <th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...result.slices]
                      .sort((a, b) => b.start - a.start)
                      .map(({ session: s, ms }) => (
                        <tr key={s.id}>
                          <th scope="row">{names.get(s.characterId)}</th>
                          <td>
                            {s.activity}
                            {s.pcbang && ' · PC방'}
                            <br />
                            {s.category}
                          </td>
                          <td>
                            {displayTime(s.start)}
                            <br />
                            {displayTime(s.end!)}
                          </td>
                          <td className="num">{clock(ms)}</td>
                          <td className="num">
                            {s.transactionId
                              ? formatAmount(payments.get(s.transactionId)!.amount) + '원'
                              : '—'}
                          </td>
                          <td>
                            <div className="row">
                              <button onClick={() => setEditor(s)}>수정</button>
                              <button className="danger" onClick={() => void remove(s)}>
                                삭제
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="grid2 ml-charts">
            <Chart title="날짜별 플레이" data={charts.daily} labels={['전체', 'PC방']} unit="시간" />
            <Chart title="시간대별 플레이" data={charts.hours} labels={['플레이']} unit="시간" />
            <Chart title="캐릭터별 플레이" data={charts.characters} labels={['플레이']} unit="시간" />
            <Chart
              title="활동별 플레이"
              data={charts.categories}
              labels={['플레이']}
              unit="시간"
              kind="pie"
            />
            <div className="wide">
              <Chart title="PC방 결제 내역" data={charts.costs} labels={['결제액']} unit="원" />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
