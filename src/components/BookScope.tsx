import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, UsersRound, UserRound } from 'lucide-react'
import type { Data } from '../domain/model'

type Selection = { accountId: string; characterId: string }
type Scope = Selection & { select: (accountId: string, characterId?: string) => void }
const BookScope = createContext<Scope | null>(null)

export function useBookScope() {
  const scope = useContext(BookScope)
  if (!scope) throw Error('장부 범위를 찾을 수 없습니다.')
  return scope
}

function initialSelection(key: string, data: Data): Selection {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof saved?.accountId === 'string' && typeof saved.characterId === 'string') return saved
  } catch {
    // Keep selection in React when browser storage is unavailable.
  }
  const last =
    !data.profile.demo && data.characters.find((c) => c.id === data.settings.lastCharacterId && !c.archived)
  return last ? { accountId: last.accountId, characterId: last.id } : { accountId: '', characterId: '' }
}

export function BookScopeProvider({ data, children }: { data: Data; children: ReactNode }) {
  const key = 'ml.scope.' + data.profile.id
  const [chosen, setChosen] = useState(() => initialSelection(key, data))
  const accountId = data.accounts.some((a) => a.id === chosen.accountId) ? chosen.accountId : ''
  const characterId = data.characters.some((c) => c.id === chosen.characterId && c.accountId === accountId)
    ? chosen.characterId
    : ''
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify({ accountId, characterId }))
    } catch {
      // Per-tab navigation still works without sessionStorage.
    }
  }, [key, accountId, characterId])
  const select = (accountId: string, characterId = '') => setChosen({ accountId, characterId })
  return <BookScope.Provider value={{ accountId, characterId, select }}>{children}</BookScope.Provider>
}

export function ScopeBar({ data }: { data: Data }) {
  const { accountId, characterId, select } = useBookScope()
  if (!data.accounts.length) return null
  const accounts = data.accounts.filter((a) => !accountId || a.id === accountId)
  return (
    <div role="group" aria-label="장부 범위" className="book-scope">
      <label>
        <UsersRound aria-hidden />
        <select aria-label="기준 계정" value={accountId} onChange={(e) => select(e.target.value)}>
          <option value="">전체 계정</option>
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <ChevronRight aria-hidden />
      <label>
        <UserRound aria-hidden />
        <select
          aria-label="기준 캐릭터"
          value={characterId}
          onChange={(e) => {
            const character = data.characters.find((c) => c.id === e.target.value)
            select(character?.accountId ?? accountId, character?.id)
          }}
        >
          <option value="">전체 캐릭터</option>
          {accounts.map((a) => (
            <optgroup key={a.id} label={a.name}>
              {data.characters
                .filter((c) => c.accountId === a.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.world}
                    {c.archived ? ' (보관)' : ''}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
    </div>
  )
}
