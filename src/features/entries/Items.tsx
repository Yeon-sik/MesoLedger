import { useMemo, useState } from 'react'
import { ArrowRightLeft, CircleDollarSign, Package, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { AmountField, type PageProps } from '../../components/shared'
import { now, uid, txLabels, type AssetValuation, type ItemAsset } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import {
  CharacterOptions,
  dateInput,
  dateValue,
  displayDate,
  EntryForm,
  EmptyCharacters,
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
      <p className="wide">
        {item.name} · {item.slot}
      </p>
      <AmountField label="추정 처분가 (메소)" value={amount} onChange={setAmount} />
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
      <p className="wide muted">
        수수료 등을 뺀 예상 수령액을 입력하세요. 가장 최근 평가만 반영되며, 보유 메소는 바뀌지 않습니다.
      </p>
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
    <article className="panel stack">
      <div className="between">
        <div className="row">
          <span className="entry-emblem">
            <Package size={21} />
          </span>
          <div>
            <h3>
              {item.name} <span className="badge">{statusText[state.status]}</span>
            </h3>
            <p className="muted">
              {item.slot} · {owner}
            </p>
          </div>
        </div>
        <button onClick={() => open({ edit: purchase })}>
          <Pencil size={15} />
          구매 정보 수정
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
      <p className="muted">
        {displayDate(purchase.occurredAt)} 취득 · 구매가 <Money data={data} value={purchase.amount} />
        {' + '}강화비 <Money data={data} value={additions} />
        {sale && (
          <>
            {' '}
            · {displayDate(sale.occurredAt)} 판매 <Money data={data} value={sale.amount} />
            {' − '}수수료 <Money data={data} value={sale.fee ?? '0'} />
          </>
        )}
      </p>
      {item.memo && <p className="entry-description">{item.memo}</p>}
      {held && archived && (
        <p className="muted">캐릭터를 다시 활성화하면 새 장비 거래를 기록할 수 있습니다.</p>
      )}
      <div className="between">
        <div className="actions">
          {held && !archived && (
            <>
              <button onClick={() => open({ ...target, type: 'enhance' })}>
                <Sparkles size={15} />
                강화
              </button>
              <button onClick={() => evaluate({ item })}>평가</button>
              <button onClick={() => open({ ...target, type: 'sale' })}>
                <CircleDollarSign size={15} />
                판매
              </button>
              <button onClick={() => open({ ...target, type: 'itemTransfer' })}>
                <ArrowRightLeft size={15} />
                이전
              </button>
              <button className="danger" onClick={() => open({ ...target, type: 'discard' })}>
                폐기
              </button>
            </>
          )}
        </div>
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '이력 접기' : '전체 이력 ' + history.length + '건'}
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

export function Items(props: PageProps) {
  const { data } = props
  const [draft, open] = useState<Draft | null>(null)
  const [valuation, evaluate] = useState<ValuationDraft | null>(null)
  const [search, setSearch] = useState('')
  const [character, setCharacter] = useState('')
  const [status, setStatus] = useState('')
  const { names, assets } = useMemo(() => portfolio(data), [data])
  const rows = assets.filter(
    ({ item, state, owner }) =>
      (!character || state.characterId === character) &&
      (!status || state.status === status) &&
      [item.name, item.slot, owner].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  if (!data.characters.length) return <EmptyCharacters {...props} />
  return (
    <div className="stack">
      <div className="between">
        <h2>
          장비 목록 <span className="muted">{rows.length}개</span>
        </h2>
        <button className="primary" onClick={() => open({ type: 'purchase' })}>
          <Plus size={16} />
          장비 등록
        </button>
      </div>
      {!!data.items.length && (
        <div className="row">
          <input
            type="search"
            className="entry-search"
            aria-label="장비 검색"
            value={search}
            placeholder="아이템명, 부위, 소유자 검색"
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="entry-select"
            aria-label="소유 캐릭터"
            value={character}
            onChange={(e) => setCharacter(e.target.value)}
          >
            <option value="">전체 캐릭터</option>
            <CharacterOptions data={data} />
          </select>
          <select
            className="entry-select"
            aria-label="장비 상태"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">전체 상태</option>
            {Object.entries(statusText).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      {!rows.length && (
        <p className="panel empty">
          {data.items.length
            ? '조건에 맞는 장비가 없습니다.'
            : '장비를 등록하면 구매 거래가 함께 기록됩니다. 이미 장부에 입력한 장비는 다시 등록할 필요가 없습니다.'}
        </p>
      )}
      <Paged rows={rows} key={JSON.stringify([search, character, status])}>
        {(slice) =>
          slice.map((asset) => (
            <AssetCard
              {...props}
              key={asset.item.id}
              asset={asset}
              names={names}
              open={open}
              evaluate={evaluate}
            />
          ))
        }
      </Paged>
      {draft && <QuickTransaction {...props} draft={draft} close={() => open(null)} />}
      {valuation && <ValuationEditor {...props} {...valuation} close={() => evaluate(null)} />}
    </div>
  )
}
