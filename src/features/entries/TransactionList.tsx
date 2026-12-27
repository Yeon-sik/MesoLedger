import { useId, useMemo, useState } from 'react'
import { format, subDays } from 'date-fns'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Copy,
  Download,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { download, type PageProps } from '../../components/shared'
import { useBookScope } from '../../components/BookScope'
import { exportCsv } from '../../database'
import { expenseKinds, txLabels, type Data, type Transaction, type TxType } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import { Money, EmptyCharacters, displayDate } from './controls'
import { Paged } from './Pager'
import { filterRows, isEquipment, lookup, removeTransaction, type Draft, type Lookup } from './transactions'
import { QuickTransaction } from './TransactionDialog'
import { AuctionInput } from './AuctionInput'
import { EquipmentCostDialog } from './EquipmentCostDialog'
import type { Receipt } from './auctionOcr'
import { GearIcon, IconSource } from './GearArt'

function canCopy(tx: Transaction, accountId: string, characterId: string) {
  return (
    !['opening', 'discard', 'sale', 'itemTransfer'].includes(tx.type) &&
    (!accountId || tx.accountId === accountId) &&
    (!characterId || tx.characterId === characterId)
  )
}

function TransactionType({ type, slot, name }: { type: TxType; slot?: string; name?: string }) {
  if (slot && (type === 'purchase' || isEquipment(type)))
    return (
      <strong className="tx-type tx-equipment">
        <GearIcon slot={slot} name={name} />
        {txLabels[type]}
      </strong>
    )
  const [Icon, kind] = ['boss', 'hunt', 'other'].includes(type)
    ? ([ArrowDownLeft, 'tx-income'] as const)
    : ['cash', 'expense', 'pcbang'].includes(type)
      ? ([ArrowUpRight, 'tx-outgoing'] as const)
      : ([ArrowLeftRight, ''] as const)
  return (
    <strong className={'tx-type ' + kind}>
      <Icon aria-hidden="true" size={16} />
      {txLabels[type]}
    </strong>
  )
}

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
  const { accountId, characterId } = useBookScope()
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
      {canCopy(tx, accountId, characterId) && (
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
  if (tx.enhanceFingerprint && tx.amount === '0') return <>사용 기록만</>
  return (
    <>
      {tx.type === 'adjustment' && (tx.decrease ? '−' : '+')}
      <Money data={data} value={tx.amount} currency={tx.currency} />
      {tx.costLine && (
        <small>
          {tx.costLine.unitPrice ? (
            <>
              <Money data={data} value={tx.costLine.unitPrice} currency={tx.currency} /> ×{' '}
              {formatAmount(tx.costLine.quantity)}
            </>
          ) : (
            <>묶음 {formatAmount(tx.costLine.quantity)}개</>
          )}
        </small>
      )}
      {tx.toAmount && (
        <small>
          → <Money data={data} value={tx.toAmount} currency={tx.toCurrency} />
        </small>
      )}
      {tx.type === 'sale' && (
        <small>
          수수료 <Money data={data} value={tx.fee ?? '0'} />
          <br />
          <span className="tx-net">
            실수령 <Money data={data} value={BigInt(tx.amount) - BigInt(tx.fee ?? '0')} />
          </span>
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
          <table className="entry-table tx-table">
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
                      <TransactionType
                        type={t.type}
                        slot={t.itemId && names.slots.get(t.itemId)}
                        name={t.itemId && names.items.get(t.itemId)}
                      />
                      {t.category && ' · ' + t.category}
                      {t.expenseName && <small className="entry-description">{t.expenseName}</small>}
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
          {slice.some((t) => t.itemId) && <IconSource />}
        </div>
      )}
    </Paged>
  )
}

const initial = {
  search: '',
  type: '',
  from: '',
  to: '',
  sort: 'recent',
  currency: '',
}

export function Transactions(props: PageProps) {
  const { data, quick } = props
  const { accountId, characterId } = useBookScope()
  const [draft, open] = useState<Draft | null>(null)
  const [receipt, setReceipt] = useState<Receipt[]>()
  const [filters, set] = useState(initial)
  const [expanded, setExpanded] = useState(false)
  const moreId = useId()
  const names = useMemo(() => lookup(data), [data])
  const rows = useMemo(
    () => filterRows(data, names, { ...filters, account: accountId, character: characterId }),
    [data, names, filters, accountId, characterId],
  )
  const recent = useMemo(
    () =>
      rows
        .filter((t) => canCopy(t, accountId, characterId) && !names.linked.has(t.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
    [rows, names, accountId, characterId],
  )
  if (!data.characters.length) return <EmptyCharacters {...props} />
  const badRange = filters.from && filters.to && filters.from > filters.to
  const today = new Date()
  const ranges = [0, 1, 7, 30].map((days) => ({
    label: !days ? '전체 기간' : days === 1 ? '오늘' : '최근 ' + days + '일',
    from: days ? format(subDays(today, days - 1), 'yyyy-MM-dd') : '',
    to: days ? format(today, 'yyyy-MM-dd') : '',
  }))
  const matching = ranges.find((range) => range.from === filters.from && range.to === filters.to)
  const extra = [filters.currency, !matching].filter(Boolean).length
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="between">
          <h2>거래 찾기</h2>
          <div className="actions tx-filter-actions">
            <AuctionInput onRead={setReceipt} />
            <button aria-expanded={expanded} aria-controls={moreId} onClick={() => setExpanded(!expanded)}>
              <SlidersHorizontal aria-hidden="true" size={16} />
              상세 필터{extra > 0 && ' ' + extra}
            </button>
            <button onClick={() => set(initial)}>
              <RotateCcw aria-hidden="true" size={16} />
              필터 초기화
            </button>
          </div>
        </div>
        <div className="entry-filters tx-filters">
          <label className="tx-search">
            검색
            <span>
              <Search aria-hidden="true" size={17} />
              <input
                type="search"
                value={filters.search}
                placeholder="닉네임, 아이템, 금액"
                onChange={(e) => set({ ...filters, search: e.target.value })}
              />
            </span>
          </label>
          <label>
            유형
            <select value={filters.type} onChange={(e) => set({ ...filters, type: e.target.value })}>
              <option value="">전체 유형</option>
              {expenseKinds.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
              {Object.entries(txLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="tx-sort">
            정렬
            <select value={filters.sort} onChange={(e) => set({ ...filters, sort: e.target.value })}>
              <option value="recent">최신순</option>
              <option value="old">오래된순</option>
              <option value="large">통화별 큰 금액순</option>
              <option value="small">통화별 작은 금액순</option>
            </select>
          </label>
        </div>
        <div className="tx-choices" role="group" aria-label="조회 기간">
          {ranges.map(({ label, from, to }) => (
            <button
              key={label}
              aria-pressed={matching?.label === label}
              onClick={() => set({ ...filters, from, to })}
            >
              {label}
            </button>
          ))}
        </div>
        <div id={moreId} className="entry-filters tx-extra" hidden={!expanded}>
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
            거래 내역{' '}
            <span className="muted" aria-live="polite">
              {rows.length.toLocaleString('ko-KR')}건
            </span>
          </h2>
          <div className="actions">
            {recent && (
              <button
                title={names.characters.get(recent.characterId) + ' · ' + txLabels[recent.type]}
                onClick={() => open({ copy: recent })}
              >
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
          <History
            {...props}
            rows={rows}
            names={names}
            open={open}
            key={JSON.stringify([accountId, characterId, filters])}
          />
        ) : (
          <div className="empty">
            <p>아직 기록한 거래가 없습니다.</p>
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
      {receipt && (
        <EquipmentCostDialog {...props} draft={{ receipt }} close={() => setReceipt(undefined)} />
      )}
    </div>
  )
}
