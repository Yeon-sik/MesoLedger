import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { z } from 'zod'
import { Modal } from '../../components/shared'
import { changes, koreaDate, resultSchema, type Gear } from '../../providers/equipment'

type Result = z.infer<typeof resultSchema>
function Difference({ before, after }: { before: Gear[]; after: Gear[] }) {
  const diff = changes(before, after)
  if (!diff.length) return <p className="muted">변동 없음</p>
  return (
    <div className="stack">
      {diff.map(({ slot, kind, old, next, fields }) => (
        <div key={slot}>
          <strong>
            {slot} · {kind}
          </strong>
          <p>
            {old?.name ?? '미장착'} → {next?.name ?? '미장착'}
          </p>
          {old &&
            next &&
            fields.map((key) => (
              <p key={key}>
                <b>{key}</b> {old.fields[key] || '없음'} → {next.fields[key] || '없음'}
              </p>
            ))}
        </div>
      ))}
    </div>
  )
}
function Results({ profile, frames }: Result) {
  const current = frames[0].items
  const [slot, filter] = useState('')
  const select = (items: Gear[]) => (slot ? items.filter((i) => i.slot === slot) : items)
  const slots = [...new Set(frames.flatMap((f) => f.items?.map((i) => i.slot) ?? []))]
  return (
    <>
      <h3>
        {profile.name} · {profile.world} · Lv. {profile.level} {profile.job}
      </h3>
      <label>
        장비 부위 필터
        <select value={slot} onChange={(e) => filter(e.target.value)}>
          <option value="">모든 부위</option>
          {slots.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <h3>현재 장비 정보 · {current?.length ?? 0}개</h3>
      {current &&
        select(current).map((i) => (
          <details key={i.slot}>
            <summary>
              {i.slot} · {i.name} {i.fields['스타포스'] && '★' + i.fields['스타포스']}
            </summary>
            {Object.entries(i.fields).map(
              ([k, v]) =>
                v && (
                  <p key={k}>
                    <strong>{k}</strong> {v}
                  </p>
                ),
            )}
          </details>
        ))}
      {current && !select(current).length && <p>현재 장착된 장비가 없습니다.</p>}
      {frames.length > 1 && (
        <>
          <h3>장비 변동 추이</h3>
          <p className="muted">
            조회 시점 사이의 차이입니다. 프리셋 변경도 포함되며 같은 이름의 장비 교체와 강화는 구분할 수
            없습니다.
          </p>
          {frames.slice(1).map((frame, i) => {
            const newer = frames[i]
            return (
              <section className="panel stack" key={frame.day}>
                <strong>
                  {frame.day} → {newer.day || '현재'}
                </strong>
                {frame.items && newer.items ? (
                  <Difference before={select(frame.items)} after={select(newer.items)} />
                ) : (
                  <p>해당 날짜의 장비 정보가 없어 비교를 건너뛰었습니다.</p>
                )}
              </section>
            )
          })}
        </>
      )}
    </>
  )
}
export function NexonEquipment({ initial, close }: { initial: string; close: () => void }) {
  const [name, setName] = useState(initial)
  const [period, setPeriod] = useState('date')
  const [day, setDay] = useState(koreaDate(7))
  const [result, setResult] = useState<Result>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function search() {
    if (controller.current) return
    const dates =
      period === 'date'
        ? [day]
        : period === 'week'
          ? [1, 2, 3, 4, 5, 6, 7].map(koreaDate)
          : period === 'month'
            ? [7, 14, 21, 28].map(koreaDate)
            : []
    const cancel = new AbortController()
    controller.current = cancel
    setBusy(true)
    fail('')
    setResult(undefined)
    try {
      const response = await fetch('http://127.0.0.1:4397/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), dates }),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(90000)]),
      })
      const json = await response.json()
      if (!response.ok) {
        fail(json.error || '조회할 수 없습니다.')
        return
      }
      const parsed = resultSchema.parse(json)
      for (const f of parsed.frames) if (f.items) changes([], f.items)
      setResult(parsed)
    } catch (e) {
      if (!cancel.signal.aborted)
        fail(
          e instanceof z.ZodError
            ? '장비 응답 형식을 확인하세요.'
            : e instanceof TypeError
              ? '로컬 연결 프로그램 실행과 브라우저의 로컬 네트워크 접근 권한을 확인하세요.'
              : (e as Error).message,
        )
    } finally {
      controller.current = null
      setBusy(false)
    }
  }
  return (
    <Modal title="넥슨 캐릭터 검색" close={close}>
      <div className="stack">
        <p>
          검색할 때만 이 PC의 연결 프로그램을 통해 넥슨에 닉네임과 조회 날짜를 보냅니다. 결과는 창을 닫으면
          사라지며 장부 금액은 바뀌지 않습니다.
        </p>
        <details open={!!error}>
          <summary>처음 연결하는 방법</summary>
          <p>
            메소장부 프로젝트의 .env.local에 발급받은 NEXON_API_KEY를 설정하고 터미널에서{' '}
            <code>npm run nexon</code>을 실행하세요. 같은 PC에서 사용하며 종료는 Ctrl+C입니다.
          </p>
          <a
            href="https://github.com/Yeon-sik/MesoLedger/blob/main/docs/NEXON.md"
            target="_blank"
            rel="noreferrer"
          >
            설치 및 키 설정 안내 ↗
          </a>
        </details>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void search()
          }}
        >
          <label>
            검색할 닉네임
            <input
              required
              maxLength={40}
              value={name}
              disabled={busy}
              onChange={(e) => {
                setName(e.target.value)
                setResult(undefined)
              }}
            />
          </label>
          <div className="form-grid">
            <label>
              비교 기간
              <select
                disabled={busy}
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value)
                  setResult(undefined)
                }}
              >
                <option value="current">현재만</option>
                <option value="date">특정 날짜와 비교</option>
                <option value="week">최근 7일 · 매일</option>
                <option value="month">최근 4주 · 매주</option>
              </select>
            </label>
            {period === 'date' && (
              <label>
                비교일 (한국 시간)
                <input
                  type="date"
                  required
                  max={koreaDate(1)}
                  disabled={busy}
                  value={day}
                  onChange={(e) => {
                    setDay(e.target.value)
                    setResult(undefined)
                  }}
                />
              </label>
            )}
          </div>
          <button disabled={busy || !name.trim()} className="primary">
            <Search />
            {busy ? '조회 중…' : '장비 조회'}
          </button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {result && <Results {...result} />}
        <small className="muted">
          Data based on NEXON Open API · 캐시 장비 제외 · 최신 반영에 약 15분이 걸릴 수 있습니다. 전일
          정보는 한국 시간 오전 2시 이후 확인하세요.
        </small>
      </div>
    </Modal>
  )
}
