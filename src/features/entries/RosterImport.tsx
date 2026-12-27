import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ListChecks, Search, UsersRound } from 'lucide-react'
import { useBookScope } from '../../components/BookScope'
import { useNexonAccess } from '../../components/NexonAccess'
import { Modal, type PageProps } from '../../components/shared'
import { matchesSearch } from '../../domain/search'
import { NexonError } from '../../providers/nexonClient'
import { requestRoster } from '../../providers/nexonRoster'
import { type EditorProps } from './controls'
import { Paged } from './Pager'
import { initialDestinations, previewRoster, type RosterRow } from './rosterData'
import { RosterReview, type RosterPlan } from './RosterReview'
import './roster.css'

type LaunchProps = PageProps & { onRegistered?: () => void }

export function RosterButton({ onRegistered, ...props }: LaunchProps) {
  const { connected, revision, run } = useNexonAccess()
  const [openedAt, open] = useState<number>()
  const scope = useBookScope()
  if (props.data.profile.demo) return null
  const save: PageProps['save'] = async (next) => {
    const added = next.characters.slice(props.data.characters.length)
    if (!(await props.save(next, '캐릭터 ' + added.length + '명을 등록했습니다.'))) return false
    const account = added[0].accountId
    scope.select(
      added.every((c) => c.accountId === account) ? account : '',
      added.length === 1 ? added[0].id : '',
    )
    if (onRegistered) onRegistered()
    else props.go('characters')
    return true
  }
  return (
    <>
      <button className="roster-launch" type="button" onClick={() => run(() => open(revision), 'roster')}>
        <ListChecks aria-hidden /> API로 캐릭터 등록
      </button>
      {connected &&
        openedAt === revision &&
        createPortal(<RosterImport {...props} save={save} close={() => open(undefined)} />, document.body)}
    </>
  )
}

function RosterImport(props: EditorProps) {
  const { manage } = useNexonAccess()
  const [attempt, retry] = useState(0)
  const [error, fail] = useState('')
  const [result, setResult] = useState<Awaited<ReturnType<typeof requestRoster>>>()
  useEffect(() => {
    const controller = new AbortController()
    requestRoster(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult(value)
      },
      (reason) => {
        if (!controller.signal.aborted)
          fail(
            reason instanceof NexonError ? reason.message : '목록을 불러오지 못했습니다. 다시 시도하세요.',
          )
      },
    )
    return () => controller.abort()
  }, [attempt])

  if (result?.characters.length) return <RosterPicker {...props} result={result} />
  return (
    <Modal title="API로 캐릭터 등록" close={props.close}>
      <div className="stack">
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : result ? (
          <p role="status">연결한 키의 계정에 캐릭터가 없습니다. 캐릭터를 보유한 계정의 키를 확인하세요.</p>
        ) : (
          <p role="status">넥슨에서 보유 캐릭터를 불러오는 중…</p>
        )}
        <div className="actions">
          {(error || result) && (
            <>
              <button
                type="button"
                onClick={() => {
                  fail('')
                  setResult(undefined)
                  retry(attempt + 1)
                }}
              >
                다시 조회
              </button>
              <button
                type="button"
                onClick={() => {
                  props.close()
                  manage()
                }}
              >
                다른 키 연결
              </button>
            </>
          )}
          <button type="button" onClick={props.close}>
            취소
          </button>
        </div>
      </div>
    </Modal>
  )
}

function RosterPicker({
  result,
  ...props
}: EditorProps & { result: Awaited<ReturnType<typeof requestRoster>> }) {
  const [preview] = useState(() => previewRoster(props.data, result.characters))
  const [plan, setPlan] = useState<RosterPlan>(() => ({
    targets: initialDestinations(props.data, preview),
    roles: {},
  }))
  const [query, search] = useState('')
  const [selected, select] = useState(new Set<string>())
  const [reviewing, review] = useState(false)
  const term = query.trim()
  const { rows, groups, duplicates } = preview
  const existing = rows.filter((row) => row.existing).length
  const visible = rows.filter(({ character: c }) => matchesSearch(term, c.name, c.world, c.job))
  const toggle = (items: RosterRow[], enabled: boolean) => {
    const next = new Set(selected)
    for (const item of items) {
      if (item.existing) continue
      if (enabled) next.add(item.key)
      else next.delete(item.key)
    }
    select(next)
  }
  return reviewing ? (
    <RosterReview
      {...props}
      plan={plan}
      selected={rows.filter((row) => selected.has(row.key))}
      back={(draft) => {
        setPlan(draft)
        review(false)
      }}
    />
  ) : (
    <Modal title="API로 캐릭터 등록" close={props.close}>
      <div className="roster-picker stack">
        <p className="muted">
          메이플 계정 {groups.length}개 · 캐릭터 {rows.length}명 · 이미 등록 {existing}명
        </p>
        {result.invalid > 0 && (
          <small className="muted">정보가 부족한 {result.invalid}건을 제외했습니다.</small>
        )}
        {duplicates > 0 && <small className="muted">중복 응답 {duplicates}건을 제외했습니다.</small>}
        {existing === rows.length ? (
          <p role="status">모든 캐릭터가 이미 등록되었거나 보관 중입니다.</p>
        ) : (
          <label className="roster-search">
            <Search aria-hidden size={18} />
            <input
              type="search"
              aria-label="가져올 캐릭터 검색"
              placeholder="닉네임, 월드, 직업 검색"
              value={query}
              onChange={(event) => search(event.target.value)}
            />
          </label>
        )}
        {!visible.length && <p role="status">조건에 맞는 캐릭터가 없습니다.</p>}
        {groups.map((group) => {
          const matches = visible.filter((row) => row.character.group === group)
          if (!matches.length) return null
          const available = matches.filter((row) => !row.existing)
          const all = available.every((row) => selected.has(row.key))
          const title = '메이플 계정 ' + group
          return (
            <section key={group} className="roster-group" aria-label={title}>
              <div className="between">
                <h3>
                  <UsersRound size={17} aria-hidden />
                  {title} <span className="muted">{matches.length}명</span>
                </h3>
                {!!available.length && (
                  <button type="button" onClick={() => toggle(available, !all)}>
                    {term ? '검색 결과' : '전체'} {all ? '해제' : '선택'}
                  </button>
                )}
              </div>
              <Paged key={term} rows={matches}>
                {(slice) =>
                  slice.map((row) => {
                    const { key, character: c, existing: saved } = row
                    return (
                      <label key={key} className="roster-row">
                        <input
                          type="checkbox"
                          aria-label={c.name + ' · ' + c.world}
                          disabled={!!saved}
                          checked={selected.has(key)}
                          onChange={(event) => toggle([row], event.target.checked)}
                        />
                        <span className="roster-name">
                          <strong>{c.name}</strong>
                          <small>
                            {c.world} · {c.job}
                          </small>
                        </span>
                        <span className="roster-level">Lv. {c.level}</span>
                        {saved && (
                          <span className="roster-known">{saved.archived ? '보관 중' : '이미 등록'}</span>
                        )}
                      </label>
                    )
                  })
                }
              </Paged>
            </section>
          )
        })}
        <div className="actions roster-footer">
          <button className="primary" type="button" disabled={!selected.size} onClick={() => review(true)}>
            {selected.size}명 등록 설정
          </button>
          <button type="button" onClick={props.close}>
            취소
          </button>
          {selected.size > 0 && (
            <button type="button" onClick={() => select(new Set())}>
              선택 초기화
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
