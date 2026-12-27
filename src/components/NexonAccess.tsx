import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, KeyRound, ShieldCheck } from 'lucide-react'
import { connectNexon, disconnectNexon } from '../providers/nexon'
import { NexonError } from '../providers/nexonClient'
import { Modal } from './shared'

type Action = () => void
type Access = {
  connected: boolean
  revision: number
  manage: Action
  disconnect: Action
  run: (action: Action, purpose?: 'roster') => void
}
const AccessContext = createContext<Access | null>(null)

export function useNexonAccess() {
  const access = useContext(AccessContext)
  if (!access) throw Error('넥슨 연결 상태를 확인할 수 없습니다.')
  return access
}

// One dialog outside all ledger forms. React state, props and saved data never contain the key.
export function NexonAccess({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false)
  const [revision, setRevision] = useState(0)
  const [prompt, setPrompt] = useState<{ after?: Action; purpose?: 'roster' }>()
  function disconnect() {
    disconnectNexon()
    setConnected(false)
    setRevision((value) => value + 1)
    setPrompt(undefined)
  }
  useEffect(() => {
    const dismiss = () => setPrompt(undefined)
    window.addEventListener('pagehide', disconnect)
    window.addEventListener('popstate', dismiss)
    return () => {
      window.removeEventListener('pagehide', disconnect)
      window.removeEventListener('popstate', dismiss)
      disconnectNexon()
    }
  }, [])

  return (
    <AccessContext.Provider
      value={{
        connected,
        revision,
        manage: () => setPrompt({}),
        disconnect,
        run: (action, purpose) => {
          if (connected) action()
          else setPrompt({ after: action, purpose })
        },
      }}
    >
      {children}
      {prompt && (
        <KeyDialog
          resume={!!prompt.after}
          roster={prompt.purpose === 'roster'}
          close={() => setPrompt(undefined)}
          ready={() => {
            if (connected) setRevision((value) => value + 1)
            setConnected(true)
            setPrompt(undefined)
            prompt.after?.()
          }}
        />
      )}
    </AccessContext.Provider>
  )
}

function KeyDialog({
  resume,
  roster,
  ready,
  close,
}: {
  resume: boolean
  roster: boolean
  ready: Action
  close: Action
}) {
  const { connected, disconnect } = useNexonAccess()
  const field = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    field.current?.focus()
    return () => active.current?.abort()
  }, [])
  async function verify() {
    const input = field.current
    if (!input || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try {
      const checking = connectNexon(input.value, controller.signal)
      input.value = ''
      await checking
      if (!controller.signal.aborted) ready()
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof NexonError ? e.message : '연결을 확인하지 못했습니다. 다시 시도하세요.')
        setBusy(false)
        input.focus()
      }
    } finally {
      active.current = null
    }
  }
  return (
    <Modal
      title={connected ? '넥슨 API 연결 관리' : '넥슨 API 연결'}
      close={() => {
        active.current?.abort()
        close()
      }}
    >
      <div className="stack nexon-key">
        <div className="row">
          <ShieldCheck size={20} aria-hidden />
          <strong>
            {connected
              ? '이 탭에 개인 키가 연결되어 있습니다.'
              : roster
                ? '보유 캐릭터를 불러와 선택한 캐릭터만 등록합니다.'
                : '본인이 발급받은 메이플스토리 키를 사용하세요.'}
          </strong>
        </div>
        <p>
          츄츄지지에서 쓰던 본인의 메이플스토리 API 키를 그대로 입력할 수 있습니다. 같은 키를 쓰면 두
          사이트의 호출량이 합산됩니다.
        </p>
        <label>
          {connected ? '새 개인 API 키' : '개인 API 키'}
          <input
            ref={field}
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={busy}
            placeholder="live_…"
            aria-describedby="key-handling"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void verify()
              }
            }}
          />
        </label>
        <small className="muted" id="key-handling">
          키는 넥슨으로만 전송하며 장부와 백업에 저장하지 않습니다. 새로고침하거나 탭을 닫으면 연결이
          해제됩니다.{' '}
          {roster
            ? '키 확인과 캐릭터 목록 조회에 각각 1회씩 사용합니다.'
            : '연결 확인에 공지 목록 조회 1회를 사용합니다.'}
        </small>
        <details>
          <summary>API 키 확인 및 발급 방법</summary>
          <p>
            넥슨 Open API의 내 애플리케이션에서 본인이 등록한 앱을 선택하고 기본 정보의 API 키를 복사하세요.
            츄츄지지에서 넥슨 로그인만 사용했다면 별도로 발급한 키가 필요합니다. 키를 다른 사람과 공유하지
            마세요.
          </p>
          <div className="row">
            <a href="https://openapi.nexon.com/ko/my-application/" target="_blank" rel="noreferrer">
              내 애플리케이션 <ExternalLink size={14} />
            </a>
            <a
              href="https://openapi.nexon.com/ko/guide/prepare-in-advance/"
              target="_blank"
              rel="noreferrer"
            >
              발급 가이드 <ExternalLink size={14} />
            </a>
          </div>
        </details>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="primary" disabled={busy} onClick={() => void verify()}>
            <KeyRound />{' '}
            {busy ? '연결 확인 중…' : connected ? '키 변경' : resume ? '연결 후 조회' : '연결 확인'}
          </button>
          {connected && (
            <button type="button" className="danger" onClick={disconnect}>
              연결 해제
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              active.current?.abort()
              close()
            }}
          >
            취소
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function NexonSettings({ children }: { children?: ReactNode }) {
  const { connected, manage, disconnect } = useNexonAccess()
  return (
    <section className="panel stack" aria-label="넥슨 Open API">
      <div className="between">
        <h2>
          <KeyRound /> 개인 넥슨 API
        </h2>
        <span className="badge">{connected ? '이 탭에서 연결됨' : '연결 안 됨'}</span>
      </div>
      <p className="muted">
        보유 캐릭터 등록, 장착 장비 조회와 본인 강화 내역에 사용합니다. 키는 새로고침하면 지워집니다. 직접
        입력과 파일 가져오기는 키 없이 사용할 수 있습니다.
      </p>
      <div className="actions">
        {children}
        <button type="button" onClick={manage}>
          {connected ? '키 변경' : '개인 키 연결'}
        </button>
        {connected && (
          <button type="button" onClick={disconnect}>
            연결 해제
          </button>
        )}
      </div>
    </section>
  )
}
