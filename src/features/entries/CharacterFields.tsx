import { Check, Pencil, Plus, Search, UsersRound } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Help } from '../../components/Help'
import type { Character, Data, GameAccount } from '../../domain/model'
import type { NexonProfile } from '../../providers/equipment'
import { requestNexon } from '../../providers/nexon'
import { useNexonAccess } from '../../components/NexonAccess'

export function AccountField({
  accounts,
  initialId,
  fixed,
}: {
  accounts: GameAccount[]
  initialId: string
  fixed: boolean
}) {
  const [account, setAccount] = useState(initialId || accounts[0]?.id)
  const [mode, setMode] = useState<'existing' | 'new' | 'confirmed'>(accounts.length ? 'existing' : 'new')
  const [alias, setAlias] = useState(accounts.length ? '' : '내 계정')
  const input = useRef<HTMLInputElement>(null)

  // Select on commit so a later frame cannot steal focus from the nickname.
  useLayoutEffect(() => {
    if (mode === 'new') input.current?.select()
  }, [mode])
  return (
    <div className="wide ml-register-row">
      {mode !== 'existing' ? (
        <label>
          계정 이름
          <input
            ref={input}
            name="alias"
            required
            maxLength={40}
            autoComplete="off"
            placeholder="예: 주계정"
            readOnly={mode === 'confirmed'}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
        </label>
      ) : (
        <label>
          계정
          <select name="account" required value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts
              .filter((a) => !fixed || a.id === initialId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {!fixed && mode === 'existing' && (
        <button type="button" onClick={() => setMode('new')}>
          <Plus /> 계정 추가
        </button>
      )}
      {mode === 'new' && accounts.length > 0 && (
        <button type="button" onClick={() => setMode('existing')}>
          <UsersRound /> 기존 계정
        </button>
      )}
      {mode === 'confirmed' && (
        <button type="button" onClick={() => setMode('new')}>
          <Pencil /> 이름 수정
        </button>
      )}
      {mode === 'new' && !accounts.length && (
        <button
          type="button"
          disabled={!alias.trim()}
          onClick={() => {
            setAlias(alias.trim())
            setMode('confirmed')
            input.current?.form?.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
          }}
        >
          <Check /> 계정 추가
        </button>
      )}
    </div>
  )
}

export function ProfileFields({
  data,
  edit,
  profile,
}: {
  data: Data
  edit?: Character
  profile?: NexonProfile
}) {
  const { run } = useNexonAccess()
  const initial = edit ?? profile
  const [name, setName] = useState(initial?.name ?? '')
  const [world, setWorld] = useState(initial?.world ?? '')
  const [job, setJob] = useState(initial?.job ?? '')
  const [level, setLevel] = useState(String(initial?.level ?? ''))
  const [result, setResult] = useState<NexonProfile>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const nickname = useRef<HTMLInputElement>(null)
  useEffect(() => () => controller.current?.abort(), [])

  function clearLookup() {
    controller.current?.abort()
    controller.current = null
    setResult(undefined)
    setBusy(false)
    fail('')
  }
  function search() {
    if (controller.current) return
    if (!name.trim()) {
      nickname.current?.focus()
      fail('검색할 닉네임을 입력하세요.')
      return
    }
    run(lookup)
  }
  async function lookup() {
    if (controller.current) return
    const cancel = new AbortController()
    controller.current = cancel
    setBusy(true)
    fail('')
    setResult(undefined)
    try {
      const response = await requestNexon(
        { name: name.trim(), dates: [], profileOnly: true },
        cancel.signal,
      )
      if (cancel.signal.aborted) return
      setResult(response.profile)
    } catch (e) {
      if (!cancel.signal.aborted)
        fail(
          e instanceof Error &&
            !(e instanceof TypeError || e instanceof DOMException || e instanceof SyntaxError)
            ? e.message
            : '넥슨 연결을 확인하세요. 직접 입력할 수 있습니다.',
        )
    } finally {
      if (controller.current === cancel) {
        controller.current = null
        setBusy(false)
      }
    }
  }
  function apply(found: NexonProfile) {
    setName(found.name)
    setWorld(found.world)
    setJob(found.job)
    setLevel(String(found.level))
    clearLookup()
  }
  return (
    <>
      <div className="wide ml-register-row">
        <label>
          닉네임
          <input
            ref={nickname}
            name="name"
            required
            maxLength={40}
            autoComplete="off"
            value={name}
            onChange={(e) => {
              clearLookup()
              setName(e.target.value)
            }}
            onKeyDown={(e) => {
              if (!edit && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void search()
              }
            }}
            placeholder="캐릭터 닉네임"
          />
        </label>
        {!edit && (
          <div className="ml-register-search">
            <button type="button" disabled={busy} onClick={() => void search()}>
              <Search />
              {busy ? '검색 중…' : '넥슨 캐릭터 검색'}
            </button>
            <Help label="넥슨 캐릭터 검색">
              본인의 API 키로 넥슨에 닉네임을 보내 월드·직업·레벨을 찾습니다. 검색 없이 직접 입력해도
              됩니다.
            </Help>
          </div>
        )}
      </div>
      {error && (
        <p className="wide ml-register-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="wide between ml-register-result">
          <div role="status">
            <b>{result.name}</b> <strong>Lv. {result.level}</strong>
            <p>
              {result.world} · {result.job}
            </p>
          </div>
          <button type="button" onClick={() => apply(result)}>
            <Check />
            정보 적용
          </button>
        </div>
      )}
      <label>
        월드
        <input
          name="world"
          required
          list="worlds"
          maxLength={40}
          value={world}
          onChange={(e) => setWorld(e.target.value)}
          placeholder="예: 루나"
        />
        <datalist id="worlds">
          {[...new Set(data.characters.map((c) => c.world))].map((w) => (
            <option key={w} value={w} />
          ))}
        </datalist>
      </label>
      <label>
        직업
        <input
          name="job"
          required
          list="ml-character-jobs"
          maxLength={40}
          value={job}
          onChange={(e) => setJob(e.target.value)}
          placeholder="예: 비숍"
        />
        <datalist id="ml-character-jobs">
          {[...new Set(data.characters.map((c) => c.job))].map((j) => (
            <option key={j} value={j} />
          ))}
        </datalist>
      </label>
      <label>
        레벨
        <input
          name="level"
          type="number"
          min={1}
          max={999}
          step={1}
          placeholder="선택"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        />
      </label>
    </>
  )
}
