import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, History, Search, Shield, UserRoundPlus } from 'lucide-react'
import type { z } from 'zod'
import { Help } from '../../components/Help'
import { Modal } from '../../components/shared'
import {
  changes,
  koreaDate,
  optionText,
  resultSchema,
  type Gear,
  type NexonProfile,
} from '../../providers/equipment'
import { requestNexon } from '../../providers/nexon'
import { publicRelay } from '../../providers/nexonConfig'
import { GearIcon, IconSource } from './GearArt'
import './nexon-equipment.css'

type Result = z.infer<typeof resultSchema>
type Frame = Result['frames'][number]
type Change = ReturnType<typeof changes>[number]

// Standalone fixture. It never reads the ledger or goes through the relay.
const staff = (stars: number): Gear => ({
  slot: '무기',
  name: '제네시스 스태프',
  fields: {
    스타포스: String(stars),
    잠재능력: '레전드리 / 마력 +12% / 보스 공격 시 데미지 +30%',
    에디셔널: '에픽 / 마력 +6%',
  },
})
const hat = (potential: string): Gear => ({
  slot: '모자',
  name: '하이네스 던위치햇',
  fields: { 스타포스: '18', 잠재능력: potential, '주문서 강화': '11' },
})
const ring: Gear = {
  slot: '반지1',
  name: '가디언 엔젤 링',
  fields: { 스타포스: '18', 잠재능력: '유니크 / INT +9%' },
}
const cape: Gear = {
  slot: '망토',
  name: '앱솔랩스 메이지케이프',
  fields: { 스타포스: '17', 잠재능력: '에픽 / INT +6%' },
}
const oldRing: Gear = { slot: '반지1', name: '실버블라썸 링', fields: { 스타포스: '10' } }
const firstHat = hat('유니크 / INT +9%')
const example: Result = {
  profile: { name: '단풍연습생', world: '루나', level: 275, job: '비숍' },
  frames: [
    { day: '2025-11-22', preset: 1, items: [staff(22), hat('레전드리 / INT +12%'), ring, cape] },
    { day: '2025-11-15', preset: 1, items: [staff(17), firstHat, oldRing, cape] },
    { day: '2025-11-08', preset: 2, items: [staff(17), firstHat, ring] },
    { day: '2025-11-01', preset: 2, items: [staff(17), firstHat, ring, cape] },
  ],
}

function GearRow({ item, diff }: { item: Gear; diff?: Change }) {
  const { slot, name, fields } = item
  const { old, next } = diff ?? {}
  const keys = [...new Set([...Object.keys(old?.fields ?? {}), ...Object.keys(fields)])]
  const stars = fields['스타포스']
  const starChange = old && next && diff?.fields.includes('스타포스')
  return (
    <details className="ml-gear-row">
      <summary>
        <span className="ml-gear-glyph" aria-hidden>
          <GearIcon slot={slot} name={name} icon={item.icon} />
        </span>
        <span className="ml-gear-title">
          <span>
            {slot}
            {diff && <b>{diff.kind}</b>}
          </span>
          {diff && old?.name !== next?.name ? (
            <span>
              {old?.name ?? '미장착'} → {next?.name ?? '미장착'}
            </span>
          ) : (
            name
          )}
        </span>
        {starChange ? (
          <span className="ml-gear-stars">
            ★ {old.fields['스타포스'] || '–'} → {next.fields['스타포스'] || '–'}
          </span>
        ) : stars && stars !== '0' && (!diff || next) ? (
          <span className="ml-gear-stars">★ {stars}</span>
        ) : null}
        <ChevronDown size={17} aria-hidden />
      </summary>
      <dl className="ml-gear-options">
        {old && next && old.name !== next.name && (
          <div data-changed="true">
            <dt>교체</dt>
            <dd className="gear-swap">
              <GearIcon slot={slot} name={old.name} icon={old.icon} />
              <ArrowRight size={16} aria-hidden />
              <GearIcon slot={slot} name={next.name} icon={next.icon} />
            </dd>
          </div>
        )}
        {keys.map((key) => {
          const changed = diff?.fields.includes(key)
          if (!old?.fields[key] && !fields[key]) return null
          return (
            <div key={key} data-changed={changed}>
              <dt>{key}</dt>
              <dd>
                {changed
                  ? (optionText(key, old?.fields[key]) || '없음') +
                    ' → ' +
                    (optionText(key, next?.fields[key]) || '없음')
                  : optionText(key, fields[key])}
              </dd>
            </div>
          )
        })}
        {!keys.some((key) => old?.fields[key] || fields[key]) && (
          <div>
            <dt>옵션</dt>
            <dd>정보 없음</dd>
          </div>
        )}
      </dl>
    </details>
  )
}

function Snapshot({ frame }: { frame: Frame }) {
  return (
    <span>
      {frame.day || '현재'}
      {frame.preset != null && <small>프리셋 {frame.preset}</small>}
    </span>
  )
}

function Results({ profile, frames, fetchedAt }: Result & { fetchedAt?: string }) {
  const [slot, filter] = useState('')
  const [changedOnly, setChangedOnly] = useState(true)
  const periods = frames.slice(1).map((before, i) => {
    const after = frames[i]
    return {
      before,
      after,
      diff: before.items && after.items ? changes(before.items, after.items) : null,
    }
  })
  const [index, setIndex] = useState(() => periods.findIndex((p) => p.diff !== null))
  const period = periods[index]
  const snapshot = period?.after ?? frames[0]
  const changed = new Map(period?.diff?.map((d) => [d.slot, d]))
  const slots = new Set(frames.flatMap((frame) => frame.items?.map((i) => i.slot) ?? []))
  const items = [...(snapshot.items ?? [])]
  for (const diff of changed.values()) {
    if (diff.old && !diff.next) items.push(diff.old)
  }
  const shown = items.filter(
    (i) => (!slot || i.slot === slot) && (!period || !changedOnly || changed.has(i.slot)),
  )
  return (
    <section className="ml-gear-results" aria-label="장비 정보">
      <div className="between ml-gear-profile">
        <div>
          <h3>
            {profile.name} {!fetchedAt && <span className="badge">예시</span>}
          </h3>
          <small>
            {profile.world} · Lv. {profile.level} {profile.job}
          </small>
        </div>
        {fetchedAt && <small>조회 {fetchedAt} KST</small>}
        <button aria-pressed={!period} onClick={() => setIndex(-1)}>
          <Shield /> 현재 장비 정보 {frames[0].items?.length ?? '–'}개
        </button>
      </div>
      {periods.length > 0 && (
        <>
          <div className="row">
            <h3>장비 변동 추이</h3>
            <Help label="장비 비교">
              한국 시간 기준으로 앞뒤 두 시점의 착용 장비를 비교합니다. 프리셋 전환에 따른 차이도
              포함됩니다. 같은 이름의 장비를 교체했는지 강화했는지, 정확히 언제 바뀌었는지는 알 수 없습니다.
            </Help>
          </div>
          <div className="ml-gear-periods" role="group" aria-label="비교 구간">
            {periods.map(({ before, after, diff }, i) => (
              <button
                key={before.day}
                disabled={!diff}
                aria-pressed={index === i}
                onClick={() => setIndex(i)}
              >
                <small>
                  {before.day.slice(5).replace('-', '.')} → {after.day.slice(5).replace('-', '.') || '현재'}
                </small>
                <b>{diff ? diff.length + '개 변동' : '자료 없음'}</b>
              </button>
            ))}
          </div>
          {periods.some((p) => !p.diff) && (
            <small className="muted">자료가 없는 구간은 비교를 건너뛰었습니다.</small>
          )}
        </>
      )}
      <div className="between ml-gear-controls">
        <div className="ml-gear-dates" aria-live="polite">
          {period && (
            <>
              <Snapshot frame={period.before} />
              <ArrowRight size={17} aria-label="부터" />
            </>
          )}
          <Snapshot frame={snapshot} />
        </div>
        <div className="row">
          <select aria-label="장비 부위 필터" value={slot} onChange={(e) => filter(e.target.value)}>
            <option value="">모든 부위</option>
            {[...slots].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {period && (
            <label>
              <input
                type="checkbox"
                checked={changedOnly}
                onChange={(e) => setChangedOnly(e.target.checked)}
              />
              변경만 보기
            </label>
          )}
        </div>
      </div>
      <div className="ml-gear-rows">
        {shown.map((item) => (
          <GearRow key={index + item.slot} item={item} diff={changed.get(item.slot)} />
        ))}
        {!shown.length && (
          <p className="empty">
            {!snapshot.items
              ? '장비 정보가 없습니다.'
              : period && changedOnly
                ? '변동 없음'
                : '장착된 장비가 없습니다.'}
          </p>
        )}
      </div>
    </section>
  )
}

export function NexonEquipment({
  initial,
  close,
  startDemo = false,
  onRegister,
}: {
  initial: string
  close: () => void
  startDemo?: boolean
  onRegister?: (profile: NexonProfile) => void
}) {
  const [demo, setDemo] = useState(startDemo)
  const [name, setName] = useState(initial)
  const [period, setPeriod] = useState('date')
  const [day, setDay] = useState(koreaDate(7))
  const [result, setResult] = useState<Result & { fetchedAt: string }>()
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
      const parsed = await requestNexon({ name: name.trim(), dates }, cancel.signal)
      if (cancel.signal.aborted) return
      for (const f of parsed.frames) if (f.items) changes([], f.items)
      const fetchedAt = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date())
      setResult({ ...parsed, fetchedAt })
    } catch (e) {
      if (!cancel.signal.aborted)
        fail(
          e instanceof TypeError && !publicRelay
            ? '연결 프로그램을 찾지 못했습니다. 처음 연결하는 방법을 확인하세요.'
            : e instanceof Error && e.name === 'Error'
              ? e.message
              : '넥슨 연결을 확인하고 다시 조회하세요.',
        )
    } finally {
      controller.current = null
      setBusy(false)
    }
  }
  return (
    <Modal title={demo ? '예시 장비 비교' : '넥슨 캐릭터 검색'} close={close} readOnly>
      <div className="ml-gear">
        <div role="group" aria-label="조회 방식" className="ml-gear-modes">
          <button aria-pressed={!demo} disabled={busy} onClick={() => setDemo(false)}>
            <Search />
            넥슨 조회
          </button>
          <button aria-pressed={demo} disabled={busy} onClick={() => setDemo(true)}>
            <History />
            예시 장비 비교
          </button>
        </div>
        {demo ? (
          <Results key="example" {...example} />
        ) : (
          <>
            <form
              className="ml-gear-search"
              onChange={() => {
                setResult(undefined)
                fail('')
              }}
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
                  autoComplete="off"
                  placeholder="캐릭터 닉네임"
                  disabled={busy}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                비교 기간
                <select disabled={busy} value={period} onChange={(e) => setPeriod(e.target.value)}>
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
                    onChange={(e) => setDay(e.target.value)}
                  />
                </label>
              )}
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
            <div className="between ml-gear-assist">
              <details>
                <summary>{publicRelay ? '장비 조회 안내' : '처음 연결하는 방법'}</summary>
                {publicRelay ? (
                  <p>
                    개인 API 키 없이 조회할 수 있습니다. 이용량이 많으면 보안 확인이 표시되거나 조회가 잠시
                    제한될 수 있습니다. 장부 입력과 저장은 계속 사용할 수 있습니다.
                  </p>
                ) : (
                  <p>
                    메소장부 폴더의 <code>.env.local</code>에 발급받은 <code>NEXON_API_KEY</code>를 설정하고
                    같은 PC에서 <code>npm run nexon</code>을 실행하세요. 종료는 Ctrl+C입니다.
                  </p>
                )}
                <a href="https://openapi.nexon.com/ko/game/maplestory/" target="_blank" rel="noreferrer">
                  넥슨 Open API ↗
                </a>
              </details>
              <div className="row">
                <small>{publicRelay ? '넥슨 Open API' : 'PC 연결 필요'} · 조회 전용</small>
                <Help label="넥슨 조회 안내">
                  조회할 때만 {publicRelay ? '메소장부 조회 서버를' : '이 PC의 연결 프로그램을'} 통해 넥슨에
                  닉네임과 날짜를 보냅니다. 조회 결과는 장부에 자동 저장되지 않습니다. 캐시 장비는 제외하며
                  최신 반영에 약 15분이 걸릴 수 있습니다. 전일 정보는 한국 시간 오전 2시 이후 확인하세요.
                </Help>
              </div>
            </div>
            {result && onRegister && (
              <button type="button" onClick={() => onRegister(result.profile)}>
                <UserRoundPlus /> 이 캐릭터 추가
              </button>
            )}
            {result && <Results key="lookup" {...result} />}
          </>
        )}
        <IconSource />
      </div>
    </Modal>
  )
}
