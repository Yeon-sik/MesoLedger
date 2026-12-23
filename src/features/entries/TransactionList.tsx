import { useMemo, useState } from 'react'
import { Copy, Download, Pencil, Trash2 } from 'lucide-react'
import { download, type PageProps } from '../../components/shared'
import { exportCsv } from '../../database'
import { txLabels, type Data, type Transaction } from '../../domain/model'
import { Money, CharacterOptions, EmptyCharacters, displayDate } from './controls'
import { Paged } from './Pager'
import { filterRows, lookup, removeTransaction, type Draft, type Lookup } from './transactions'
import { QuickTransaction } from './TransactionDialog'

const canCopy = (tx: Transaction) => !['opening', 'discard', 'sale', 'itemTransfer'].includes(tx.type)

export function EntryActions({
  tx,
  data,
  save,
  go,
  open,
  names,
}: PageProps & {
  tx: Transaction
  open: (draft: Draft) => void
  names: Lookup
}) {
  const linked = names.linked.has(tx.id)
  function remove() {
    if (tx.type === 'purchase' && data.transactions.some((t) => t.itemId === tx.itemId && t.id !== tx.id)) {
      window.alert('이 장비에 다른 기록이 있습니다. 장비 상세에서 연결된 거래를 먼저 정리하세요.')
      return
    }
    if (data.transactions.some((t) => t.relatedId === tx.id)) {
      window.alert(
        '이 거래가 다른 거래와 연결되어 있습니다. 해당 거래의 관련 거래 연결을 먼저 해제해 주세요.',
      )
      return
    }
    const warning = tx.type === 'purchase' ? ' 해당 장비와 평가 기록도 함께 삭제됩니다.' : ''
    if (
      window.confirm(displayDate(tx.occurredAt) + ' ' + txLabels[tx.type] + ' 기록을 삭제할까요?' + warning)
    ) {
      void save(removeTransaction(data, tx), '거래를 삭제했습니다.')
    }
  }
  if (linked) return <button onClick={() => go('time')}>시간 기록에서 수정</button>
  return (
    <div className="actions entry-tools">
      <button onClick={() => open({ edit: tx })} title="거래 수정" aria-label="거래 수정">
        <Pencil size={15} />
      </button>
      {canCopy(tx) && (
        <button onClick={() => open({ copy: tx })} title="거래 복제" aria-label="거래 복제">
          <Copy size={15} />
        </button>
      )}
      <button className="danger" onClick={remove} title="거래 삭제" aria-label="거래 삭제">
        <Trash2 size={15} />
      </button>
    </div>
  )
}

export function TransactionAmount({ data, tx }: { data: Data; tx: Transaction }) {
  if (tx.type === 'itemTransfer' || tx.type === 'discard') return <>—</>
  return (
    <>
      {tx.type === 'adjustment' && (tx.decrease ? '−' : '+')}
      <Money data={data} value={tx.amount} currency={tx.currency} />
      {tx.toAmount && (
        <small>
          → <Money data={data} value={tx.toAmount} currency={tx.toCurrency} />
        </small>
      )}
      {tx.fee && (
        <small>
          수수료 <Money data={data} value={tx.fee} />
        </small>
      )}
    </>
  )
}

export function History({
  rows,
  names,
  open,
  ...props
}: PageProps & {
  rows: Transaction[]
  names: Lookup
  open: (draft: Draft) => void
}) {
  if (!rows.length) return <p className="empty">표시할 거래가 없습니다.</p>
  return (
    <Paged rows={rows}>
      {(slice) => (
        <div className="table-wrap">
          <table className="entry-table">
            <thead>
              <tr>
                <th>발생 일시</th>
                <th>캐릭터</th>
                <th>유형 · 카테고리</th>
                <th className="num">금액</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((t) => {
                const related = t.relatedId && names.transactions.get(t.relatedId)
                return (
                  <tr key={t.id}>
                    <td>{displayDate(t.occurredAt)}</td>
                    <td>
                      {names.characters.get(t.characterId)}
                      <small>{names.accounts.get(t.accountId)}</small>
                      {t.toCharacterId && <small>→ {names.characters.get(t.toCharacterId)}</small>}
                    </td>
                    <td>
                      <strong>{txLabels[t.type]}</strong>
                      {t.category && ' · ' + t.category}
                      {t.itemId && <small>{names.items.get(t.itemId)}</small>}
                      {t.description && <small className="entry-description">{t.description}</small>}
                      {related && (
                        <small>
                          연결 · {displayDate(related.occurredAt)} {txLabels[related.type]}
                        </small>
                      )}
                    </td>
                    <td className="num">
                      <TransactionAmount data={props.data} tx={t} />
                    </td>
                    <td>
                      <EntryActions {...props} tx={t} open={open} names={names} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Paged>
  )
}

const initial = {
  search: '',
  character: '',
  account: '',
  type: '',
  from: '',
  to: '',
  sort: 'recent',
  currency: '',
}

export function Transactions(props: PageProps) {
  const { data, quick } = props
  const [draft, open] = useState<Draft | null>(null)
  const [filters, set] = useState(initial)
  const names = useMemo(() => lookup(data), [data])
  const rows = useMemo(() => filterRows(data, names, filters), [data, names, filters])
  const recent = useMemo(
    () =>
      data.transactions
        .filter((t) => canCopy(t) && !names.linked.has(t.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
    [data, names],
  )
  if (!data.characters.length) return <EmptyCharacters {...props} />
  const badRange = filters.from && filters.to && filters.from > filters.to
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="between">
          <h2>거래 찾기</h2>
          <button onClick={() => set(initial)}>필터 초기화</button>
        </div>
        <div className="entry-filters">
          <label>
            검색
            <input
              type="search"
              value={filters.search}
              placeholder="닉네임, 장비, 설명, 금액"
              onChange={(e) => set({ ...filters, search: e.target.value })}
            />
          </label>
          <label>
            계정
            <select
              value={filters.account}
              onChange={(e) => set({ ...filters, account: e.target.value, character: '' })}
            >
              <option value="">전체 계정</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            캐릭터
            <select
              value={filters.character}
              onChange={(e) => set({ ...filters, character: e.target.value })}
            >
              <option value="">전체 캐릭터</option>
              <CharacterOptions
                data={data}
                characters={data.characters.filter(
                  (c) => !filters.account || c.accountId === filters.account,
                )}
              />
            </select>
          </label>
          <label>
            유형
            <select value={filters.type} onChange={(e) => set({ ...filters, type: e.target.value })}>
              <option value="">전체 유형</option>
              {Object.entries(txLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            시작일
            <input
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => set({ ...filters, from: e.target.value })}
            />
          </label>
          <label>
            종료일
            <input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => set({ ...filters, to: e.target.value })}
            />
          </label>
          <label>
            기준 통화
            <select
              value={filters.currency}
              onChange={(e) => set({ ...filters, currency: e.target.value })}
            >
              <option value="">전체 통화</option>
              <option value="MESO">메소</option>
              <option value="MP">메이플포인트</option>
              <option value="KRW">원</option>
            </select>
          </label>
          <label>
            정렬
            <select value={filters.sort} onChange={(e) => set({ ...filters, sort: e.target.value })}>
              <option value="recent">최신순</option>
              <option value="old">오래된순</option>
              <option value="large">통화별 큰 금액순</option>
              <option value="small">통화별 작은 금액순</option>
            </select>
          </label>
        </div>
        {badRange && (
          <p role="alert" className="error">
            종료일을 시작일 이후로 설정하세요.
          </p>
        )}
      </section>
      <section className="panel stack">
        <div className="between">
          <h2>
            거래 내역 <span className="muted">{rows.length.toLocaleString('ko-KR')}건</span>
          </h2>
          <div className="actions">
            {recent && (
              <button onClick={() => open({ copy: recent })}>
                <Copy size={16} />
                최근 거래 복제
              </button>
            )}
            <button
              disabled={!rows.length}
              onClick={() => download('meso-ledger.csv', exportCsv(data, rows))}
            >
              <Download size={16} />
              검색 결과 CSV
            </button>
          </div>
        </div>
        {data.transactions.length ? (
          <History {...props} rows={rows} names={names} open={open} key={JSON.stringify(filters)} />
        ) : (
          <div className="empty">
            <p>시작 잔액을 등록하면 지금 가진 메소부터 추적할 수 있습니다.</p>
            <div className="actions">
              <button onClick={() => open({ type: 'opening' })}>시작 잔액 등록</button>
              <button className="primary" onClick={quick}>
                첫 거래 기록
              </button>
            </div>
          </div>
        )}
      </section>
      {draft && <QuickTransaction {...props} draft={draft} close={() => open(null)} />}
    </div>
  )
}
