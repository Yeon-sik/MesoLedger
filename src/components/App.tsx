import { useState, useEffect, useRef, useCallback } from 'react'
import {
  LayoutDashboard,
  ArrowLeftRight,
  UsersRound,
  Swords,
  Timer,
  ChartNoAxesCombined,
  Calculator,
  Settings2,
  Menu,
  X,
  Plus,
  Sun,
  Moon,
  BookOpen,
  HardDrive,
  ChevronRight,
  Check,
  DatabaseBackup,
  Search,
  Keyboard,
  KeyRound,
} from 'lucide-react'
import { matchesSearch } from '../domain/search'
import { load, save as commit, subscribe, type Snapshot } from '../database'
import { type Data } from '../domain/model'
import { sampleData } from '../domain/demo'
import { appPages, appUrl, href, type Page } from '../site'
import { ErrorContext, Modal, type PageProps } from './shared'
import { Help } from './Help'
import { Characters, Transactions, Items, QuickTransaction } from '../features/entries'
import { RosterButton } from '../features/entries/RosterImport'
import { Dashboard, Analytics, Scenarios, Time } from '../features/insights'
import { Settings } from './Settings'
import { NexonAccess, useNexonAccess } from './NexonAccess'
import { BookScopeProvider, ScopeBar } from './BookScope'

const views = {
  '': Dashboard,
  transactions: Transactions,
  characters: Characters,
  items: Items,
  time: Time,
  analytics: Analytics,
  scenarios: Scenarios,
  settings: Settings,
}
const icons = {
  '': LayoutDashboard,
  transactions: ArrowLeftRight,
  characters: UsersRound,
  items: Swords,
  time: Timer,
  analytics: ChartNoAxesCombined,
  scenarios: Calculator,
  settings: Settings2,
}
const pages = Object.keys(views) as Page[]
const keywords: Record<Page, string> = {
  '': '수입 지출 주간 메소 요약',
  transactions: '내역 거래내역 원장 CSV',
  characters: '월드 계정 장비정보 넥슨 검색 API로 캐릭터 등록 보유 캐릭터 가져오기',
  items: '인벤토리 비교 변동 이력 강화 판매 평가',
  time: '플레이 기록 타이머',
  analytics: '분석 주보 보스 사냥',
  scenarios: '시나리오 회수기간',
  settings: '백업 복원 테마 설정 초기화 JSON 넥슨 API 키 연결',
}
function PageFinder({ go, close }: { go: (page: Page) => void; close: () => void }) {
  const [query, search] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  const results = pages.filter((p) => matchesSearch(query, appPages[p], keywords[p]))
  return (
    <Modal title="메뉴 찾기" close={close} readOnly>
      <div className="stack">
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="메뉴 검색"
          aria-expanded="true"
          aria-controls="page-options"
          aria-activedescendant={results.length ? 'page-' + active : undefined}
          value={query}
          placeholder="메뉴 이름, 초성, 백업, 주보…"
          onChange={(e) => {
            search(e.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !results.length) return
            if (event.key === 'Enter') go(results[active])
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const next = (active + (event.key === 'ArrowUp' ? -1 : 1) + results.length) % results.length
              setActive(next)
              document.getElementById('page-' + next)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <div id="page-options" role="listbox" aria-label="메뉴" className="page-options">
          {results.map((p, i) => {
            const Icon = icons[p]
            return (
              <button
                key={p}
                id={'page-' + i}
                role="option"
                tabIndex={-1}
                aria-selected={active === i}
                onPointerMove={() => setActive(i)}
                onClick={() => go(p)}
              >
                <Icon />
                {appPages[p]}
                <ChevronRight />
              </button>
            )
          })}
        </div>
        {!results.length && <p className="empty">일치하는 메뉴가 없습니다.</p>}
        <div className="row muted finder-keys">
          <Keyboard size={17} />
          <kbd>↑ ↓</kbd> 선택 <kbd>Enter</kbd> 이동 <kbd>Esc</kbd> 닫기
        </div>
      </div>
    </Modal>
  )
}
const messageOf = (err: unknown) => (err instanceof Error ? err.message : '저장소를 사용할 수 없습니다.')
export default function App({ initial }: { initial: Page }) {
  return (
    <NexonAccess>
      <Ledger initial={initial} />
    </NexonAccess>
  )
}

function Ledger({ initial }: { initial: Page }) {
  const nexon = useNexonAccess()
  const [page, setPage] = useState(initial)
  const [menu, toggle] = useState(false)
  const [finder, find] = useState(false)
  const [quick, open] = useState(false)
  const [book, setBook] = useState<Snapshot>()
  const [error, fail] = useState('')
  const [toast, notify] = useState('')
  const [conflict, setConflict] = useState(false)
  const pending = useRef(false)
  const isDemo = new URLSearchParams(location.search).get('demo') === '1'
  const mode = isDemo ? '데모 장부' : '내 장부'
  const active = useRef(-1)
  const opener = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    let alive = true
    let stop = () => {}
    async function init() {
      let first = await load(isDemo)
      if (!alive) return
      if (isDemo && !first.data.characters.length) {
        try {
          first = await commit(sampleData(), first.revision, true)
        } catch (e) {
          first = await load(true)
          if (!first.data.characters.length) throw e
        }
      }
      if (!alive) return
      active.current = first.revision
      setBook(first)
      stop = subscribe(
        (next) => {
          if (!alive || next.revision === active.current || pending.current) return
          // Preserve a filled form. Refuse stale writes until explicitly refreshed.
          if (
            document.querySelector(
              'dialog[open]:not([data-readonly]), form:focus-within:not(dialog[data-readonly] form)',
            )
          ) {
            setConflict(true)
            fail('다른 탭에서 변경했습니다. 입력을 복사한 뒤 새로고침하세요.')
            return
          }
          active.current = next.revision
          setBook(next)
          notify('다른 탭의 변경을 반영했습니다.')
        },
        (e) => fail(e.message),
        isDemo,
      )
    }
    init().catch((e) => fail(messageOf(e)))
    return () => {
      alive = false
      stop()
    }
  }, [isDemo])
  useEffect(() => {
    const theme = book?.data.settings.theme
    if (!theme) return
    document.documentElement.dataset.theme = theme
    if (!isDemo)
      try {
        localStorage.setItem('meso-theme', theme)
      } catch {
        /* IndexedDB is authoritative. */
      }
  }, [book, isDemo])
  useEffect(() => {
    const pop = () => {
      setPage(pages.find((p) => appUrl(p) === location.pathname) ?? '')
      open(false)
      toggle(false)
      find(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return
      if (event.key === 'Escape' && menu) {
        toggle(false)
        opener.current?.focus()
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        toggle(false)
        find(true)
      }
      if (
        !menu &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'n' &&
        !document.querySelector('dialog[open]') &&
        !(event.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
      ) {
        event.preventDefault()
        open(true)
      }
    }
    const desktop = matchMedia('(min-width: 1001px)')
    const resize = () => {
      if (desktop.matches) toggle(false)
    }
    desktop.addEventListener('change', resize)
    window.addEventListener('popstate', pop)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('keydown', key)
      desktop.removeEventListener('change', resize)
    }
  }, [menu])
  useEffect(() => {
    if (menu) document.querySelector<HTMLButtonElement>('#navigation .mobile')?.focus()
  }, [menu])
  useEffect(() => {
    document.title = appPages[page] + ' · 메소장부'
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [page])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => notify(''), 3000)
      return () => clearTimeout(t)
    }
  }, [toast])
  const go = useCallback(
    (target: string) => {
      const p = target === 'dashboard' ? '' : (target as Page)
      if (!pages.includes(p)) return
      toggle(false)
      open(false)
      find(false)
      if (!conflict) fail('')
      if (p !== page) history.pushState({}, '', appUrl(p, isDemo))
      setPage(p)
    },
    [isDemo, page, conflict],
  )
  if (!book)
    return (
      <div className="loading">
        {error ? (
          <div role="alert" className="stack">
            <p>{error}</p>
            <button onClick={() => location.reload()}>다시 시도</button>
            <a href={href('guide/backup/')}>저장소 도움말</a>
          </div>
        ) : (
          '장부를 불러오는 중…'
        )}
      </div>
    )
  const { data, revision } = book
  const save = async (next: Data, message = '저장 완료') => {
    if (pending.current || conflict) return false
    pending.current = true
    try {
      const updated = await commit(next, revision, isDemo)
      active.current = updated.revision
      setBook(updated)
      notify(message)
      fail('')
      return true
    } catch (err) {
      fail(messageOf(err))
      return false
    } finally {
      pending.current = false
    }
  }
  const props: PageProps = {
    data,
    save,
    go,
    quick: () => {
      if (!conflict) fail('')
      open(true)
    },
  }
  const View = views[page]
  const light = data.settings.theme === 'light'
  return (
    <ErrorContext.Provider value={error}>
      <div className="app-shell">
        {menu && <button className="scrim" aria-label="메뉴 닫기" onClick={() => toggle(false)} />}
        <aside className={menu ? 'side show' : 'side'} id="navigation">
          <div className="between">
            <a className="brand" href={href()}>
              <img width="32" height="32" alt="" src={href('favicon.svg')} />
              메소장부
            </a>
            <button
              className="mobile icon"
              onClick={() => {
                toggle(false)
                opener.current?.focus()
              }}
              aria-label="닫기"
            >
              <X />
            </button>
          </div>
          <button
            className="find-page"
            onClick={() => {
              toggle(false)
              find(true)
            }}
            aria-keyshortcuts="Control+k Meta+k"
          >
            <Search />
            메뉴 찾기<kbd>Ctrl K</kbd>
          </button>
          <nav aria-label="주 메뉴">
            {pages.map((p) => {
              const Icon = icons[p]
              return (
                <a
                  key={p}
                  href={appUrl(p, isDemo)}
                  onClick={(e) => {
                    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                      e.preventDefault()
                      go(p)
                    }
                  }}
                  aria-current={page === p ? 'page' : undefined}
                >
                  <Icon size={19} />
                  {appPages[p]}
                </a>
              )
            })}
          </nav>
          <div className="side-bottom">
            <button
              className="nexon-status"
              data-connected={nexon.connected}
              onClick={() => {
                toggle(false)
                nexon.manage()
              }}
            >
              <KeyRound size={18} />
              {nexon.connected ? '넥슨 API 연결됨' : '넥슨 API 연결'}
            </button>
            <a href={href('guide/')}>
              <BookOpen size={18} />
              이용 가이드
            </a>
            <button onClick={() => go('settings')}>
              <HardDrive size={18} />
              {mode} · 이 기기에 저장
            </button>
          </div>
        </aside>
        <main className="workspace" ref={main} tabIndex={-1} id="main" inert={menu}>
          <div className="topbar between">
            <div className="row">
              <button
                className="mobile icon"
                aria-controls="navigation"
                aria-label="메뉴 열기"
                aria-expanded={menu}
                ref={opener}
                onClick={() => toggle(true)}
              >
                <Menu />
              </button>
              <h1>{appPages[page]}</h1>
            </div>
            <div className="row">
              <button
                className="icon"
                aria-label={light ? '다크 테마' : '라이트 테마'}
                onClick={() =>
                  save({ ...data, settings: { ...data.settings, theme: light ? 'dark' : 'light' } })
                }
              >
                {light ? <Moon size={19} /> : <Sun size={19} />}
              </button>
              <button className="primary" onClick={props.quick} title="빠른 거래 추가 (N)">
                <Plus size={18} />
                거래 추가<kbd>N</kbd>
              </button>
            </div>
          </div>
          {isDemo && (
            <div className="notice between">
              <strong>데모 모드 · 예시 데이터</strong>
              <a href={appUrl(page)}>내 장부로 돌아가기 →</a>
            </div>
          )}
          {error && (
            <div role="alert" className="error between">
              {error}
              <button onClick={() => (conflict ? location.reload() : fail(''))}>
                {conflict ? '새로고침' : '닫기'}
              </button>
            </div>
          )}
          <BookScopeProvider key={data.profile.id} data={data}>
            {page !== 'settings' && page !== 'scenarios' && <ScopeBar data={data} />}
            <div className="page-content" key={page}>
              {page === '' && !data.characters.length ? <Welcome {...props} /> : <View {...props} />}
            </div>
            {finder && <PageFinder go={go} close={() => find(false)} />}
            {quick && <QuickTransaction {...props} close={() => open(false)} />}
          </BookScopeProvider>
          {toast && (
            <div className="toast" role="status">
              <Check size={17} />
              {toast}
            </div>
          )}
        </main>
      </div>
    </ErrorContext.Provider>
  )
}
function Welcome(props: PageProps) {
  const { data, go } = props
  return (
    <section className="panel welcome stack">
      <div className="welcome-start stack">
        <h2>첫 캐릭터로 장부 시작하기</h2>
        <div className="actions">
          <button className="primary" onClick={() => go('characters')}>
            {data.accounts.length ? '캐릭터 등록하기' : '계정과 캐릭터 등록'}
            <ChevronRight size={17} />
          </button>
          <RosterButton {...props} />
          <a className="btn" href={appUrl('', true)}>
            데모 둘러보기
          </a>
        </div>
      </div>
      <div className="welcome-steps">
        <button onClick={() => go('items')}>
          <Swords />
          장비 등록
          <ChevronRight />
        </button>
        <button onClick={() => go('settings')}>
          <DatabaseBackup />
          백업 복원
          <ChevronRight />
        </button>
      </div>
      <div className="row muted">
        <HardDrive size={18} />이 브라우저에 자동 저장
        <Help label="내 장부">
          캐릭터의 시작 잔액은 거래 추가에서 입력합니다. 이 브라우저의 사이트 데이터를 지우기 전에는{' '}
          <a href={href('guide/backup/')}>JSON 백업</a>을 받아 두세요.
        </Help>
      </div>
    </section>
  )
}
