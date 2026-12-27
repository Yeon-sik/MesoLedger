import { NexonEquipment } from './NexonEquipment'
import { useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Crown,
  History as HistoryIcon,
  Pencil,
  Plus,
  Search,
  Shield,
  Swords,
  Trash2,
  UserRound,
  UserRoundPlus,
  UsersRound,
} from 'lucide-react'
import { Help } from '../../components/Help'
import { useBookScope } from '../../components/BookScope'
import type { PageProps } from '../../components/shared'
import type { Character, GameAccount } from '../../domain/model'
import type { NexonProfile } from '../../providers/equipment'
import { AccountField, ProfileFields } from './CharacterFields'
import { Chart } from '../insights/Chart'
import { duration } from '../insights/math'
import { characterDetail, hasHistory, removeCharacter, saveAccount, saveCharacter } from './characterData'
import { EntryForm, Money, displayDate, field, type EditorProps } from './controls'
import type { Draft } from './transactions'
import { QuickTransaction } from './TransactionDialog'
import { History } from './TransactionList'
import { Paged } from './Pager'
import { RosterButton } from './RosterImport'
import './characters.css'

function AccountEditor({ edit, ...props }: EditorProps & { edit?: GameAccount }) {
  return (
    <EntryForm
      {...props}
      title={edit ? '계정 수정' : '계정 추가'}
      submitLabel="계정 저장"
      apply={(form) => saveAccount(props.data, field(form, 'name'), edit)}
    >
      <label className="wide">
        계정 이름
        <input
          required
          name="name"
          autoComplete="off"
          maxLength={40}
          defaultValue={edit?.name}
          placeholder="예: 주계정"
        />
      </label>
    </EntryForm>
  )
}

function CharacterEditor({
  edit,
  initialAccount,
  profile,
  ...props
}: EditorProps & { edit?: Character; initialAccount: string; profile?: NexonProfile }) {
  const { data } = props
  const fixedAccount = edit && hasHistory(data, edit.id)
  return (
    <EntryForm
      {...props}
      title={edit ? '캐릭터 수정' : '캐릭터 추가'}
      submitLabel="캐릭터 저장"
      apply={(form) => saveCharacter(data, form, edit)}
    >
      <AccountField
        accounts={data.accounts}
        initialId={edit?.accountId || initialAccount}
        fixed={!!fixedAccount}
      />
      <ProfileFields data={data} edit={edit} profile={profile} />
      <label>
        분류
        <select name="role" defaultValue={edit?.role ?? '본캐'}>
          <option>본캐</option>
          <option>부캐</option>
          <option>주보캐</option>
        </select>
      </label>
      <label className="wide">
        메모 (선택)
        <textarea name="memo" rows={2} maxLength={1000} defaultValue={edit?.memo} />
      </label>
      {fixedAccount && (
        <p className="wide muted">거래 또는 시간 기록이 연결된 캐릭터는 소속 계정을 변경할 수 없습니다.</p>
      )}
    </EntryForm>
  )
}

export function FirstCharacter({
  close,
  save,
  afterSave,
  ...props
}: EditorProps & { afterSave: () => void; profile?: NexonProfile }) {
  const saved = useRef(false)
  const scope = useBookScope()
  return (
    <CharacterEditor
      {...props}
      initialAccount={scope.accountId}
      save={async (next, message) => {
        saved.current = await save(next, message)
        const character = next.characters.at(-1)
        if (saved.current && character) scope.select(character.accountId, character.id)
        return saved.current
      }}
      close={() => {
        close()
        if (saved.current) afterSave()
      }}
    />
  )
}

function Detail({ character, ...props }: PageProps & { character: Character }) {
  const { data } = props
  const [draft, open] = useState<Draft | null>(null)
  const { ledger, trend, rows, names, held, playTime } = useMemo(
    () => characterDetail(data, character.id),
    [data, character.id],
  )
  return (
    <div className="stack entry-detail">
      <div className="between">
        <h3>{character.name} 상세</h3>
        {!character.archived && (
          <button onClick={() => open({ characterId: character.id })}>
            <Plus size={16} />이 캐릭터로 기록
          </button>
        )}
      </div>
      <p className="muted">
        등록일 {displayDate(character.createdAt)}
        {character.memo && ' · ' + character.memo}
      </p>
      <dl className="entry-stats">
        <div>
          <dt>보유 메소</dt>
          <dd>
            <Money data={data} value={ledger.balance} />
          </dd>
        </div>
        <div>
          <dt>누적 활동 수익</dt>
          <dd>
            <Money data={data} value={ledger.income} />
          </dd>
        </div>
        <div>
          <dt>누적 취득·강화비</dt>
          <dd>
            <Money data={data} value={ledger.investment} />
          </dd>
        </div>
        <div>
          <dt>실현손익</dt>
          <dd>
            <Money data={data} value={ledger.realized} signed />
          </dd>
        </div>
        <div>
          <dt>평가손익{ledger.unvalued > 0 && ' · 미평가 ' + ledger.unvalued + '개'}</dt>
          <dd>
            <Money data={data} value={ledger.unrealized} signed />
          </dd>
        </div>
        <div>
          <dt>플레이 시간</dt>
          <dd>{duration(playTime)}</dd>
        </div>
      </dl>
      <div className="grid2">
        <Chart title="월별 활동 수익" labels={['활동 수익']} data={trend} />
        <div className="panel stack">
          <h3>보유 장비 {held.length}개</h3>
          <p className="muted">
            현재 보유 원가 <Money data={data} value={ledger.heldCost} />
          </p>
          {held.map((i) => (
            <div className="between" key={i.id}>
              <span>{names.items.get(i.id)}</span>
              <Money data={data} value={i.cost} />
            </div>
          ))}
          <button onClick={() => props.go('items')}>장비 자산 관리</button>
        </div>
      </div>
      <div className="between">
        <h3>아이템 지출</h3>
        {!character.archived && (
          <button
            onClick={() => open({ characterId: character.id, type: 'expense', expenseKind: '소비 아이템' })}
          >
            <Plus size={16} />
            아이템 지출 추가
          </button>
        )}
      </div>
      <dl className="entry-stats">
        {(['MESO', 'MP', 'KRW'] as const).map((currency) => (
          <div key={currency}>
            <dt>{{ MESO: '메소', MP: '메이플포인트', KRW: '원화' }[currency]}</dt>
            <dd>
              <Money
                data={data}
                currency={currency}
                value={rows.reduce(
                  (sum, t) => (t.expenseName && t.currency === currency ? sum + BigInt(t.amount) : sum),
                  0n,
                )}
              />
            </dd>
          </div>
        ))}
      </dl>
      <h3>거래 내역</h3>
      <History {...props} rows={rows} names={names} open={open} />
      {draft && <QuickTransaction {...props} close={() => open(null)} draft={draft} />}
    </div>
  )
}

type Editor =
  { kind: 'account'; edit?: GameAccount } | { kind: 'character'; edit?: Character; profile?: NexonProfile }

export function Characters(props: PageProps) {
  const [lookup, setLookup] = useState<{ initial: string; startDemo?: boolean } | null>(null)
  const { data, save } = props
  const [editor, setEditor] = useState<Editor | null>(null)
  const [selected, select] = useState('')
  const { accountId: account, characterId, select: setAccount } = useBookScope()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const close = () => setEditor(null)
  const saveEditor: PageProps['save'] = async (next, message) => {
    const ok = await save(next, message)
    if (!ok) return false
    if (editor?.kind === 'account' && !editor.edit) setAccount(next.accounts.at(-1)?.id ?? '')
    if (editor?.kind === 'character') {
      const character = editor.edit
        ? next.characters.find((c) => c.id === editor.edit?.id)
        : next.characters.at(-1)
      if (character) setAccount(character.accountId, character.id)
      setSearch('')
      setStatus('')
    }
    return true
  }
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const rows = data.characters.filter(
    (c) =>
      (!account || account === c.accountId) &&
      (!characterId || c.id === characterId) &&
      (!status || c.archived === (status === 'archived')) &&
      [c.name, c.world, c.job, c.role].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  const canDelete = data.accounts.filter((a) => !data.characters.some((c) => c.accountId === a.id))
  function deleteAccount(a: GameAccount) {
    if (!window.confirm(a.name + ' 계정을 삭제할까요?')) return
    void save(
      { ...data, accounts: data.accounts.filter((item) => item.id !== a.id) },
      '계정을 삭제했습니다.',
    )
    if (account === a.id) setAccount('')
  }
  function archive(c: Character) {
    if (!c.archived && !window.confirm(c.name + ' 캐릭터를 보관할까요? 기존 기록과 통계는 유지됩니다.'))
      return
    void save(
      {
        ...data,
        characters: data.characters.map((item) =>
          item.id === c.id ? { ...c, archived: !c.archived } : item,
        ),
      },
      c.archived ? '활성화했습니다.' : '보관했습니다.',
    )
  }
  return (
    <div className="stack ml-characters">
      <section className="panel stack ml-character-toolbar">
        <div className="between">
          <div className="row">
            <h2>
              <UsersRound />
              게임 계정 <span className="muted">{data.accounts.length}</span>
            </h2>
            <Help label="게임 계정">
              계정 이름은 장부에서 구분할 별칭입니다. 캐릭터를 추가할 때 새 계정도 함께 만들 수 있습니다.
              계정을 선택하면 해당 계정의 캐릭터만 표시됩니다.
            </Help>
          </div>
          <div className="actions ml-character-add">
            <button onClick={() => setEditor({ kind: 'account' })}>
              <Plus />
              계정 추가
            </button>
            <button className="primary" onClick={() => setEditor({ kind: 'character' })}>
              <UserRoundPlus />
              캐릭터 추가
            </button>
            <RosterButton
              {...props}
              onRegistered={() => {
                setSearch('')
                setStatus('')
                select('')
              }}
            />
          </div>
        </div>
        {!!data.accounts.length && (
          <div className="row">
            <button
              className="ml-character-all"
              aria-label="전체 계정 보기"
              aria-pressed={!account}
              onClick={() => setAccount('')}
            >
              전체
            </button>
            {data.accounts.map((a) => (
              <div className="entry-chip" key={a.id}>
                <button
                  aria-pressed={account === a.id}
                  onClick={() => setAccount(account === a.id ? '' : a.id)}
                >
                  {a.name}
                </button>
                <button
                  aria-label={a.name + ' 계정 수정'}
                  title="계정 수정"
                  onClick={() => setEditor({ kind: 'account', edit: a })}
                >
                  <Pencil size={15} />
                </button>
                {canDelete.includes(a) && (
                  <button
                    className="danger"
                    title="계정 삭제"
                    aria-label={a.name + ' 계정 삭제'}
                    onClick={() => deleteAccount(a)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="between ml-character-lookup">
          <div className="row">
            <h3>
              <Shield aria-hidden />
              장착 장비 조회
            </h3>
            <Help label="장착 장비 조회">
              개인 API 키를 연결하면 닉네임으로 현재 장비와 과거 장비를 비교합니다. 예시 비교는 키 없이 볼
              수 있습니다. 조회로 장부 기록이 바뀌지 않습니다.
            </Help>
          </div>
          <div className="actions">
            <button onClick={() => setLookup({ initial: '', startDemo: true })}>
              <HistoryIcon />
              예시 장비 비교
            </button>
            <button onClick={() => setLookup({ initial: '' })}>
              <Search />
              넥슨 캐릭터 검색
            </button>
          </div>
        </div>
      </section>
      {lookup && (
        <NexonEquipment
          {...lookup}
          close={() => setLookup(null)}
          onRegister={(profile) => {
            setLookup(null)
            setEditor({ kind: 'character', profile })
          }}
        />
      )}
      {!!data.accounts.length && (
        <section className="stack ml-character-list">
          <div className="between">
            <h2>
              {accounts.get(account) ?? '전체 계정'} · 캐릭터 {rows.length}명
            </h2>
            {!!data.characters.length && (
              <div className="row ml-character-filters">
                <input
                  type="search"
                  className="entry-search"
                  aria-label="캐릭터 검색"
                  placeholder="닉네임, 월드, 직업 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className="entry-select"
                  aria-label="보관 상태"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">전체 상태</option>
                  <option value="active">활성</option>
                  <option value="archived">보관</option>
                </select>
              </div>
            )}
          </div>
          {!rows.length && (
            <div className="panel empty ml-character-none">
              <UserRound aria-hidden />
              {data.characters.length ? (
                <>
                  조건에 맞는 캐릭터가 없습니다.
                  <button
                    onClick={() => {
                      setSearch('')
                      setStatus('')
                      setAccount('')
                    }}
                  >
                    필터 초기화
                  </button>
                </>
              ) : (
                '등록한 캐릭터가 없습니다.'
              )}
            </div>
          )}
          <Paged rows={rows} key={JSON.stringify([search, account, characterId, status])}>
            {(slice) =>
              slice.map((c) => (
                <article key={c.id} className="panel stack ml-character-card" data-archived={c.archived}>
                  <div className="between">
                    <div className="ml-character-name">
                      <span className="ml-character-token" data-role={c.role} aria-hidden>
                        {c.role === '본캐' ? <Crown /> : c.role === '주보캐' ? <Swords /> : <UserRound />}
                      </span>
                      <div>
                        <h3>
                          {c.name} <span className="badge">{c.role}</span>{' '}
                          {c.archived && <span className="badge">보관</span>}
                        </h3>
                        <p className="muted">
                          {accounts.get(c.accountId)} · {c.world} · {c.job}
                          {c.level && ' · Lv. ' + c.level}
                        </p>
                      </div>
                    </div>
                    <div className="actions ml-character-actions">
                      <button
                        onClick={() => {
                          setAccount(c.accountId, c.id)
                          props.go('items')
                        }}
                      >
                        <Swords />
                        장비창
                      </button>
                      <button onClick={() => setLookup({ initial: c.name })}>
                        <Shield />
                        장비 정보
                      </button>
                      <button
                        aria-expanded={selected === c.id}
                        onClick={() => select(selected === c.id ? '' : c.id)}
                      >
                        {selected === c.id ? '접기' : '상세'}
                        <ChevronDown />
                      </button>
                      <button onClick={() => setEditor({ kind: 'character', edit: c })}>
                        <Pencil size={15} />
                        수정
                      </button>
                      <button onClick={() => archive(c)}>
                        {c.archived ? (
                          <>
                            <ArchiveRestore size={15} />
                            활성화
                          </>
                        ) : (
                          <>
                            <Archive size={15} />
                            보관
                          </>
                        )}
                      </button>
                      {!hasHistory(data, c.id) && (
                        <button
                          className="danger"
                          aria-label={c.name + ' 캐릭터 삭제'}
                          title="캐릭터 삭제"
                          onClick={() => {
                            if (window.confirm(c.name + ' 캐릭터를 삭제할까요?'))
                              void save(removeCharacter(data, c.id), '캐릭터를 삭제했습니다.')
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {selected === c.id && <Detail {...props} character={c} />}
                </article>
              ))
            }
          </Paged>
        </section>
      )}
      {editor?.kind === 'account' && (
        <AccountEditor {...props} save={saveEditor} close={close} edit={editor.edit} />
      )}
      {editor?.kind === 'character' && (
        <CharacterEditor
          {...props}
          save={saveEditor}
          close={close}
          edit={editor.edit}
          initialAccount={account}
          profile={editor.profile}
        />
      )}
    </div>
  )
}
