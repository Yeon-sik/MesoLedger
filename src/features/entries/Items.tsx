import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  CircleDollarSign,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  History,
  Tags,
  ChevronDown,
  Search,
  BookOpen,
  ScanSearch,
  LayoutGrid,
  X,
} from 'lucide-react'
import { AmountField, type PageProps } from '../../components/shared'
import { Help } from '../../components/Help'
import { appUrl } from '../../site'
import { matchesSearch } from '../../domain/search'
import { FirstCharacter } from './Characters'
import { NexonEquipment } from './NexonEquipment'
import { GearPicker, GearStage, GearIcon, IconSource } from './GearArt'
import './gear.css'
import { now, uid, txLabels, type AssetValuation, type ItemAsset } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import {
  CharacterOptions,
  dateInput,
  dateValue,
  displayDate,
  EntryForm,
  field,
  Money,
  type EditorProps,
} from './controls'
import { Paged } from './Pager'
import { portfolio, eventDate, statusText, type Asset } from './portfolio'
import type { Draft, Lookup } from './transactions'
import { QuickTransaction } from './TransactionDialog'
import { EntryActions, TransactionAmount } from './TransactionList'

type ValuationDraft = { item: ItemAsset; edit?: AssetValuation }
function ValuationEditor({ item, edit, ...props }: EditorProps & ValuationDraft) {
  const { data } = props
  const [amount, setAmount] = useState(edit?.amount ?? '')
  return (
    <EntryForm
      {...props}
      title={edit ? '평가 수정' : '장비 평가'}
      submitLabel="평가 저장"
      apply={(form) => {
        const valuation = {
          id: edit?.id ?? uid(),
          itemId: item.id,
          amount: parseAmount(amount),
          valuedAt: dateValue(field(form, 'when'), edit?.valuedAt),
        }
        return {
          ...data,
          valuations: edit
            ? data.valuations.map((v) => (v.id === edit.id ? valuation : v))
            : [...data.valuations, valuation],
        }
      }}
    >
      <div className="wide row">
        {item.name} · {item.slot}
        <Help label="추정 처분가">
          수수료를 뺀 예상 수령액을 입력하세요. 가장 최근 평가만 반영되며, 보유 메소는 바뀌지 않습니다.
        </Help>
      </div>
      <AmountField label="추정 처분가 (메소)" value={amount} onChange={setAmount} steps />
      <label>
        평가 일시
        <input
          required
          type="datetime-local"
          step={1}
          name="when"
          defaultValue={dateInput(edit?.valuedAt ?? now())}
        />
      </label>
    </EntryForm>
  )
}

function AssetCard({
  asset,
  names,
  open,
  evaluate,
  ...props
}: PageProps & {
  asset: Asset
  names: Lookup
  open: (draft: Draft) => void
  evaluate: (draft: ValuationDraft) => void
}) {
  const { data, save } = props
  const { state, item, owner, archived, history, purchase, sale, additions, proceeds } = asset
  const [expanded, setExpanded] = useState(false)
  const held = state.status === 'held'
  const lastValue = history.findLast((entry) => 'valuedAt' in entry)
  const target = { characterId: state.characterId, itemId: item.id }
  function remove(valuation: AssetValuation) {
    if (window.confirm(item.name + '의 평가 기록을 삭제할까요?')) {
      void save(
        { ...data, valuations: data.valuations.filter((v) => v.id !== valuation.id) },
        '평가 기록을 삭제했습니다.',
      )
    }
  }
  return (
    <article className="panel stack gear-card">
      <div className="gear-card-head">
        <GearStage slot={item.slot} name={item.name} />
        <div>
          <div className="row">
            <small className="muted">{item.slot}</small>
            <span className="badge">{statusText[state.status]}</span>
          </div>
          <h2>{item.name}</h2>
          <p className="muted">{owner}</p>
          <small className="muted">{displayDate(purchase.occurredAt).slice(0, 10)} 취득</small>
        </div>
        <button
          className="icon"
          aria-label="구매 정보 수정"
          title="구매 정보 수정"
          onClick={() => open({ edit: purchase })}
        >
          <Pencil />
        </button>
      </div>
      <dl className="entry-stats">
        <div>
          <dt>누적 원가</dt>
          <dd>
            <Money data={data} value={state.cost} />
          </dd>
        </div>
        {held ? (
          <div>
            <dt>추정 처분가</dt>
            <dd>
              <Money data={data} value={state.value} />
              {lastValue && (
                <small className="muted">직접 평가 · {displayDate(lastValue.valuedAt).slice(0, 10)}</small>
              )}
            </dd>
          </div>
        ) : (
          <div>
            <dt>순매각대금</dt>
            <dd>{proceeds === null ? '폐기' : <Money data={data} value={proceeds} />}</dd>
          </div>
        )}
        <div>
          <dt>{held ? '미실현 평가손익' : '실현손익'}</dt>
          <dd>
            <Money data={data} value={held ? state.unrealized : state.realized} signed />
          </dd>
        </div>
      </dl>
      <div className="gear-cost">
        <div className="between">
          <span>
            구매 <Money data={data} value={purchase.amount} />
          </span>
          <span>
            강화 <Money data={data} value={additions} />
          </span>
        </div>
        {state.cost > 0n && (
          <div className="gear-bar" aria-hidden>
            <span style={{ width: Number((BigInt(purchase.amount) * 10000n) / state.cost) / 100 + '%' }} />
          </div>
        )}
        {sale && (
          <div className="between">
            <span>
              판매 <Money data={data} value={sale.amount} />
            </span>
            <span>
              수수료 <Money data={data} value={sale.fee ?? '0'} />
            </span>
          </div>
        )}
      </div>
      {item.memo && <p className="entry-description">{item.memo}</p>}
      {held && archived && (
        <p className="muted">캐릭터를 다시 활성화하면 새 장비 거래를 기록할 수 있습니다.</p>
      )}
      <div className="stack">
        <div className="actions gear-actions">
          {held && !archived && (
            <>
              <button onClick={() => open({ ...target, type: 'enhance' })}>
                <Sparkles size={15} />
                강화
              </button>
              <button onClick={() => evaluate({ item })}>
                <Tags />
                평가
              </button>
              <button onClick={() => open({ ...target, type: 'sale' })}>
                <CircleDollarSign size={15} />
                판매
              </button>
              <button onClick={() => open({ ...target, type: 'itemTransfer' })}>
                <ArrowRightLeft size={15} />
                이전
              </button>
              <button className="danger" onClick={() => open({ ...target, type: 'discard' })}>
                <Trash2 />
                폐기
              </button>
            </>
          )}
        </div>
        <button className="gear-history" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <History />
          {expanded ? '이력 접기' : '전체 이력 ' + history.length + '건'}
          <ChevronDown />
        </button>
      </div>
      {expanded && (
        <ol className="entry-timeline">
          {history.map((event) => (
            <li className="between" key={event.id}>
              <div>
                <small className="muted">{displayDate(eventDate(event))}</small>
                {'type' in event ? (
                  <>
                    <h3>
                      {txLabels[event.type]} · {names.characters.get(event.characterId)}
                      {event.toCharacterId && ' → ' + names.characters.get(event.toCharacterId)}
                    </h3>
                    {(event.category || event.description) && (
                      <p className="muted">
                        {event.category} {event.description}
                      </p>
                    )}
                  </>
                ) : (
                  <h3>평가</h3>
                )}
              </div>
              <div className="row">
                {'type' in event ? (
                  <>
                    <span className="num">
                      <TransactionAmount data={data} tx={event} />
                    </span>
                    <EntryActions {...props} tx={event} names={names} open={open} />
                  </>
                ) : (
                  <>
                    <Money data={data} value={event.amount} />
                    <div className="actions entry-tools">
                      <button
                        title="평가 수정"
                        aria-label="평가 수정"
                        onClick={() => evaluate({ item, edit: event })}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className="danger"
                        title="평가 삭제"
                        aria-label="평가 삭제"
                        onClick={() => remove(event)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  )
}

const filters = [
  ['', '전체'],
  ['held', '보유'],
  ['unvalued', '미평가'],
  ['sold', '판매'],
  ['discarded', '폐기'],
] as const

function inStatus({ state }: Asset, status: string) {
  if (status === 'unvalued') return state.status === 'held' && state.value === null
  return !status || state.status === status
}

export function Items(props: PageProps) {
  const { data } = props
  const [draft, open] = useState<Draft | null>(null)
  const [valuation, evaluate] = useState<ValuationDraft | null>(null)
  const [search, setSearch] = useState('')
  const [character, setCharacter] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('recent')
  const [selection, select] = useState('')
  const [picker, showPicker] = useState(false)
  const [signup, setSignup] = useState<string | null>(null)
  const [compare, setCompare] = useState<'lookup' | 'demo' | null>(null)
  const { names, assets } = useMemo(() => portfolio(data), [data])
  const candidates = assets.filter(
    ({ item, state, owner }) =>
      (!character || state.characterId === character) && matchesSearch(search, item.name, item.slot, owner),
  )
  const rows = candidates.filter((asset) => inStatus(asset, status))
  if (sort === 'cost') rows.sort((a, b) => Number(b.state.cost - a.state.cost))
  if (sort === 'recent')
    rows.sort((a, b) => eventDate(b.history.at(-1)!).localeCompare(eventDate(a.history.at(-1)!)))
  const current = rows.find((asset) => asset.item.id === selection) ?? rows[0]
  const ownerId = current?.state.characterId ?? (character || data.settings.lastCharacterId)
  const selectedButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const selected = selectedButton.current
    const container = selected?.parentElement
    if (!selected || !container) return
    const tile = selected.getBoundingClientRect()
    const view = container.getBoundingClientRect()
    if (tile.left < view.left || tile.right > view.right) container.scrollLeft += tile.left - view.left - 6
    if (tile.top < view.top || tile.bottom > view.bottom) container.scrollTop += tile.top - view.top - 6
  }, [current, sort, status, search, character])
  const first = !data.characters.some((c) => !c.archived)
  function reset() {
    setCharacter('')
    setSearch('')
    setStatus('')
    setSort('recent')
    select('')
  }
  function register(slot: string) {
    if (first) setSignup(slot)
    else
      open({
        type: 'purchase',
        slot,
        characterId: data.characters.find((c) => c.id === character && !c.archived)?.id,
      })
  }
  const save: PageProps['save'] = async (next, message) => {
    const ok = await props.save(next, message)
    if (ok && next.items.length > data.items.length) {
      reset()
      showPicker(false)
      select(next.items.at(-1)!.id)
    } else if (ok && current) select(current.item.id)
    return ok
  }
  const noItems = !assets.length
  return (
    <div className="stack gear-page">
      <div className="between gear-title">
        <h2>
          {noItems ? (
            '첫 장비 등록'
          ) : (
            <>
              장비 목록 <span className="muted">{rows.length}개</span>
            </>
          )}
        </h2>
        <div className="actions">
          <button onClick={() => setCompare('lookup')}>
            <ScanSearch />
            장비 변동 비교
          </button>
          {!noItems && (
            <>
              <button
                className="icon"
                aria-label="부위 선택 열기"
                title="부위 선택"
                aria-pressed={picker}
                onClick={() => showPicker(!picker)}
              >
                {picker ? <X /> : <LayoutGrid />}
              </button>
              {!picker && (
                <button className="primary" onClick={() => register('')}>
                  <Plus />
                  장비 등록
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {(noItems || picker) && <GearPicker first={first} register={register} />}
      {noItems && (
        <div className="actions gear-examples">
          {!data.profile.demo && (
            <a className="btn" href={appUrl('items', true)}>
              <BookOpen />
              데모 장비 장부
            </a>
          )}
          <button onClick={() => setCompare('demo')}>
            <History />
            장비 변동 예시
          </button>
        </div>
      )}
      {!noItems && (
        <>
          <div className="gear-filters">
            <div className="gear-search">
              <Search size={18} aria-hidden />
              <input
                type="search"
                aria-label="장비 검색"
                value={search}
                placeholder="장비명, 초성, 부위, 캐릭터"
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              aria-label="소유 캐릭터"
              value={character}
              onChange={(e) => setCharacter(e.target.value)}
            >
              <option value="">전체 캐릭터</option>
              <CharacterOptions data={data} />
            </select>
            <select aria-label="장비 정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">최근 변동순</option>
              <option value="cost">원가 높은 순</option>
              <option value="bought">최근 구매순</option>
            </select>
          </div>
          <div className="gear-facets" role="group" aria-label="장비 상태">
            {filters.map(([key, title]) => (
              <button key={key} aria-pressed={status === key} onClick={() => setStatus(key)}>
                {title} <span>{candidates.filter((asset) => inStatus(asset, key)).length}</span>
              </button>
            ))}
          </div>
          {!rows.length && (
            <div className="panel empty">
              <p>조건에 맞는 장비가 없습니다.</p>
              <button onClick={reset}>검색 조건 초기화</button>
            </div>
          )}
          <Paged rows={rows} selection={{ current, select: (asset) => select(asset.item.id) }}>
            {(slice) => {
              if (!current) return null
              return (
                <div className="gear-browser">
                  <div className="gear-list" role="group" aria-label="장비 목록">
                    {slice.map((asset) => (
                      <button
                        key={asset.item.id}
                        ref={asset === current ? selectedButton : undefined}
                        aria-pressed={asset === current}
                        onClick={() => select(asset.item.id)}
                      >
                        <GearIcon slot={asset.item.slot} name={asset.item.name} />
                        <span>
                          <strong>{asset.item.name}</strong>
                          <small>
                            {asset.item.slot} · {names.characters.get(asset.state.characterId)}
                          </small>
                        </span>
                        <small>
                          {inStatus(asset, 'unvalued') ? '미평가' : statusText[asset.state.status]}
                        </small>
                      </button>
                    ))}
                  </div>
                  <AssetCard
                    {...props}
                    save={save}
                    asset={current}
                    key={current.item.id}
                    names={names}
                    open={open}
                    evaluate={evaluate}
                  />
                </div>
              )
            }}
          </Paged>
        </>
      )}
      <IconSource />
      {signup !== null && (
        <FirstCharacter
          {...props}
          close={() => setSignup(null)}
          afterSave={() => open({ type: 'purchase', slot: signup })}
        />
      )}
      {draft && <QuickTransaction {...props} save={save} draft={draft} close={() => open(null)} />}
      {valuation && <ValuationEditor {...props} save={save} {...valuation} close={() => evaluate(null)} />}
      {compare && (
        <NexonEquipment
          initial={data.characters.find((c) => c.id === ownerId)?.name ?? ''}
          startDemo={compare === 'demo'}
          close={() => setCompare(null)}
        />
      )}
    </div>
  )
}
