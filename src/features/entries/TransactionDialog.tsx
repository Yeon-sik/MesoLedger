import { useId, useMemo, useState } from 'react'
import { format, isValid, parseISO, subWeeks } from 'date-fns'
import { History } from 'lucide-react'
import { Help } from '../../components/Help'
import { useBookScope } from '../../components/BookScope'
import { AmountField, Modal } from '../../components/shared'
import { ExpenseFields } from './ExpenseFields'
import {
  now,
  expenseKinds,
  isExpenseKind,
  type ExpenseKind,
  txLabels,
  type Data,
  type Transaction,
  type Currency,
  type TxType,
} from '../../domain/model'
import { formatAmount } from '../../domain/money'
import {
  CharacterOptions,
  EquipmentLevelField,
  EntryForm,
  Money,
  dateInput,
  displayDate,
  suffix,
  type EditorProps,
} from './controls'
import {
  allowsMP,
  categoryOptions,
  converted,
  defaultCurrency,
  filterRows,
  isConversion,
  isEquipment,
  isMove,
  latestCategory,
  lookup,
  noAmount,
  ownedAt,
  previewAmount,
  previewSale,
  previousEntry,
  record,
  type Draft,
} from './transactions'
import { equipmentSlots as commonSlots } from '../../providers/itemIcons'
import { EquipmentCostDialog } from './EquipmentCostDialog'
import { AuctionInput } from './AuctionInput'
import type { Receipt } from './auctionOcr'
import './transactions.css'

export function QuickTransaction({ draft, ...props }: EditorProps & { draft?: Draft }) {
  const [next, setNext] = useState({ draft, revision: 0 })
  const [scan, setScan] = useState<{ receipt: Receipt[]; characterId: string }>()
  const { accountId, characterId } = useBookScope()
  const edit = next.draft?.edit
  const owner = edit?.characterId ?? next.draft?.characterId ?? next.draft?.copy?.characterId
  // Received transfers and an item's earlier history can belong to a different sender.
  const selectable = props.data.characters.filter((c) => {
    if (c.archived && edit?.characterId !== c.id) return false
    if (owner && c.id === owner) return true
    return (!accountId || c.accountId === accountId) && (!characterId || c.id === characterId)
  })
  if (!selectable.length || (owner && !selectable.some((c) => c.id === owner))) {
    return (
      <Modal title="거래 추가" close={props.close}>
        <div className="stack">
          <p>거래를 기록할 캐릭터를 추가하거나 보관을 해제하세요.</p>
          <button
            className="primary"
            onClick={() => {
              props.close()
              props.go('characters')
            }}
          >
            캐릭터 관리
          </button>
        </div>
      </Modal>
    )
  }
  const source = edit ?? next.draft?.copy
  if (scan) return <EquipmentCostDialog {...props} draft={scan} />
  if (source?.costLine && source.itemId) {
    return (
      <EquipmentCostDialog
        {...props}
        draft={{ itemId: source.itemId, characterId: source.characterId, edit, copy: next.draft?.copy }}
      />
    )
  }
  return (
    <TransactionEditor
      {...props}
      key={next.revision}
      draft={next.draft ?? {}}
      selectable={selectable}
      continued={next.revision > 0}
      onScan={setScan}
      continueEntry={(draft) => setNext({ draft, revision: next.revision + 1 })}
    />
  )
}

function SalePreview({
  data,
  amount,
  fee,
  cost,
}: {
  data: Data
  amount: string
  fee: string
  cost?: bigint
}) {
  const { invalidFee, proceeds, realized } = previewSale(amount, fee, cost)
  return (
    <div className="wide tx-preview" aria-live="polite">
      <dl>
        <div>
          <dt>
            실수령 <Help label="실수령">판매 금액에서 직접 입력한 판매 수수료를 뺀 금액입니다.</Help>
          </dt>
          <dd>{proceeds === null ? '—' : <Money data={data} value={proceeds} />}</dd>
        </div>
        <div>
          <dt>누적 원가</dt>
          <dd>{cost === undefined ? '—' : <Money data={data} value={cost} />}</dd>
        </div>
        <div>
          <dt>
            실현손익{' '}
            <Help label="실현손익">
              실수령에서 구매비와 강화비를 뺍니다. 다른 캐릭터에게 장비를 넘겨도 원가는 유지됩니다.
            </Help>
          </dt>
          <dd>{realized === null ? '—' : <Money data={data} value={realized} signed />}</dd>
        </div>
      </dl>
      {invalidFee && <p className="negative">수수료는 판매가보다 클 수 없습니다.</p>}
    </div>
  )
}

function WeeklyRepeat({
  data,
  when,
  amount,
  count,
  setCount,
}: {
  data: Data
  when: string
  amount: string
  count: string
  setCount: (count: string) => void
}) {
  const id = useId()
  const weeks = Number(count)
  const last = parseISO(when)
  const total = previewAmount(amount)
  const repeated = Number.isInteger(weeks) && weeks > 1 && weeks <= 52 && isValid(last)
  return (
    <div className="wide tx-weekly">
      <div className="tx-repeat">
        <label htmlFor={id}>주간 반복 횟수</label>
        <Help label="주간 반복">
          발생 일시부터 일주일씩 거슬러 올라가 같은 수익을 기록합니다. 저장 전 전체 건수를 확인할 수
          있습니다.
        </Help>
        <input
          type="number"
          id={id}
          name="count"
          required
          min={1}
          max={52}
          step={1}
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
        <div className="tx-choices" role="group" aria-label="반복 횟수 선택">
          {[1, 4, 8].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={weeks === value}
              onClick={() => setCount(String(value))}
            >
              {value}회
            </button>
          ))}
        </div>
      </div>
      {repeated && (
        <div className="between tx-period" aria-live="polite">
          <span>
            {format(subWeeks(last, weeks - 1), 'yyyy.MM.dd')} – {format(last, 'yyyy.MM.dd')}
          </span>
          <strong>
            {weeks}건
            {total !== null && (
              <>
                {' '}
                · <Money data={data} value={total * BigInt(weeks)} />
              </>
            )}
          </strong>
        </div>
      )}
    </div>
  )
}

function RelatedField({ data, edit, value }: { data: Data; edit?: Transaction; value?: string }) {
  const { accountId, characterId } = useBookScope()
  const [open, setOpen] = useState(!!value)
  const [relatedId, setRelatedId] = useState(value ?? '')
  const [search, setSearch] = useState('')
  const options = useMemo(() => {
    if (!open) return []
    const rows = filterRows(data, lookup(data), {
      search,
      character: characterId,
      account: accountId,
      type: '',
      currency: '',
      from: '',
      to: '',
      sort: 'recent',
    })
      .filter((t) => t.id !== edit?.id)
      .slice(0, 50)
    const chosen = data.transactions.find((t) => t.id === relatedId)
    if (chosen && !rows.includes(chosen)) rows.unshift(chosen)
    return rows
  }, [data, edit, relatedId, search, open, accountId, characterId])
  return (
    <details className="wide" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>관련 거래 연결 (선택){relatedId && ' · 연결됨'}</summary>
      <input type="hidden" name="relatedId" value={relatedId} />
      {open && (
        <div className="form-grid entry-inset">
          <label>
            거래 찾기
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="캐릭터, 설명, 금액"
            />
          </label>
          <label>
            관련 거래 (최신 50건)
            <select value={relatedId} onChange={(e) => setRelatedId(e.target.value)}>
              <option value="">연결 없음</option>
              {options.map((t) => (
                <option key={t.id} value={t.id}>
                  {displayDate(t.occurredAt)} · {txLabels[t.type]} · {formatAmount(t.amount)}{' '}
                  {suffix[t.currency]} {t.expenseName} {t.description}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </details>
  )
}

function TransactionEditor({
  onScan,
  draft,
  selectable,
  continueEntry,
  continued,
  ...props
}: EditorProps & {
  draft: Draft
  selectable: Data['characters']
  continued: boolean
  onScan: (scan: { receipt: Receipt[]; characterId: string }) => void
  continueEntry: (draft: Draft) => void
}) {
  const { data } = props
  const { edit, copy } = draft
  const source = edit ?? copy
  const preferred =
    edit?.characterId ?? draft.characterId ?? copy?.characterId ?? data.settings.lastCharacterId
  const initialType = draft.type ?? source?.type ?? 'boss'
  const [type, setType] = useState<TxType>(initialType)
  const [characterId, setCharacterId] = useState(
    selectable.find((c) => c.id === preferred)?.id ?? selectable[0]?.id ?? '',
  )
  const [currency, setCurrency] = useState<Currency>(
    source?.currency ?? draft.currency ?? defaultCurrency(initialType),
  )
  const [kind, setKind] = useState<ExpenseKind | undefined>(
    source?.expenseName && isExpenseKind(source.category) ? source.category : draft.expenseKind,
  )
  const [amount, setAmount] = useState(source?.costLine?.unitPrice ?? source?.amount ?? '')
  const [fee, setFee] = useState(source?.fee ?? '0')
  const [toAmount, setToAmount] = useState(source?.toAmount ?? '')
  const [when, setWhen] = useState(() => dateInput(edit?.occurredAt ?? now()))
  const [chosenCategory, setCategory] = useState(draft.category ?? source?.category)
  const category = useMemo(
    () => chosenCategory ?? latestCategory(data, type, characterId),
    [chosenCategory, data, type, characterId],
  )
  const [count, setCount] = useState('1')
  const categories = useMemo(() => categoryOptions(data), [data])
  const item = data.items.find((i) => i.id === (draft.itemId ?? source?.itemId))
  const [itemId, setItemId] = useState(item?.id ?? '')
  const accountId = data.characters.find((c) => c.id === characterId)?.accountId
  const recipients = data.characters.filter(
    (c) =>
      c.id !== characterId &&
      (!c.archived || c.id === edit?.toCharacterId) &&
      (type !== 'accountTransfer' || accountId === c.accountId),
  )
  const assets = useMemo(() => {
    if (!isEquipment(type)) return []
    return ownedAt(data, characterId, when, edit)
  }, [data, characterId, type, edit, when])
  const selected = assets.find((asset) => asset.id === itemId)
  const previous = useMemo(() => {
    if (kind || source || !['boss', 'hunt', 'expense', 'enhance', 'other'].includes(type)) return
    return previousEntry(data, characterId, type, currency, category, selected?.id)
  }, [data, characterId, type, currency, category, selected?.id, source, kind])
  const label = edit ? '거래 수정' : copy ? '거래 복제' : '거래 추가'
  function changeType(value: TxType | ExpenseKind) {
    const next = isExpenseKind(value) ? (value === '캐시 아이템' ? 'cash' : 'expense') : value
    setKind(isExpenseKind(value) ? value : undefined)
    setType(next)
    setCurrency(defaultCurrency(next))
    setAmount('')
    setToAmount('')
    setFee('0')
    setCategory(undefined)
    setCount('1')
  }
  return (
    <EntryForm
      {...props}
      title={label}
      submitLabel="거래 저장"
      apply={(form) =>
        record(data, form, { expenseKind: kind, type, characterId, currency, amount, toAmount, fee, edit })
      }
      onNext={
        edit
          ? undefined
          : () =>
              continueEntry({
                type,
                characterId,
                expenseKind: kind,
                category: kind ? undefined : category,
                currency,
                itemId: type === 'enhance' ? selected?.id : undefined,
              })
      }
    >
      {!source && <AuctionInput onRead={(receipt) => onScan({ receipt, characterId })} />}
      {continued && (
        <p className="wide positive" role="status">
          저장 완료
        </p>
      )}
      <label>
        거래 유형
        <select
          value={kind ?? type}
          disabled={edit?.type === 'purchase'}
          onChange={(e) => changeType(e.target.value as TxType | ExpenseKind)}
        >
          <optgroup label="아이템 지출">
            {expenseKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </optgroup>
          {Object.entries(txLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        캐릭터
        <select value={characterId} onChange={(e) => setCharacterId(e.target.value)} required>
          <CharacterOptions data={data} characters={selectable} />
        </select>
      </label>
      {type === 'purchase' && (
        <>
          <label>
            아이템명
            <input name="name" required maxLength={40} defaultValue={item?.name ?? draft.itemName} />
          </label>
          <label>
            장비 부위
            <input
              name="slot"
              required
              maxLength={40}
              defaultValue={item?.slot ?? draft.slot}
              list="tx-slot-options"
              placeholder="장비 부위 선택 또는 입력"
            />
            <datalist id="tx-slot-options">
              {[...new Set([...commonSlots, ...data.items.map((asset) => asset.slot)])].map((slot) => (
                <option value={slot} key={slot} />
              ))}
            </datalist>
          </label>
          <EquipmentLevelField level={item?.equipmentLevel} />
        </>
      )}
      {isEquipment(type) && (
        <label className="wide">
          장비
          <select
            name="item"
            required
            value={selected?.id ?? ''}
            onChange={(e) => setItemId(e.target.value)}
          >
            <option value="">{assets.length ? '장비 선택' : '발생 일시 기준 보유 장비가 없습니다'}</option>
            {assets.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.slot} · {i.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </label>
      )}
      {isMove(type) && (
        <label className="wide">
          받는 캐릭터
          <select
            name="destination"
            key={characterId + type}
            required
            defaultValue={source?.toCharacterId ?? ''}
          >
            <option value="">
              {recipients.length ? '캐릭터 선택' : '받을 수 있는 다른 캐릭터가 없습니다'}
            </option>
            <CharacterOptions data={data} characters={recipients} />
          </select>
        </label>
      )}
      {kind && (
        <ExpenseFields
          key={kind}
          kind={kind}
          source={source}
          data={data}
          characterId={characterId}
          price={amount}
          setPrice={setAmount}
          currency={currency}
          setCurrency={(c) => {
            setCurrency(c)
            setType(c === 'KRW' ? 'cash' : 'expense')
          }}
        />
      )}
      {!kind && !noAmount(type) && (
        <>
          <div className="tx-value">
            <AmountField label="금액" value={amount} onChange={setAmount} steps={currency === 'MESO'} />
            {previous && (
              <button
                className="tx-previous"
                type="button"
                title={displayDate(previous.occurredAt) + ' · ' + txLabels[type]}
                onClick={() => setAmount(formatAmount(previous.amount))}
              >
                <History aria-hidden="true" />
                직전 금액 <Money data={data} value={previous.amount} currency={currency} />
              </button>
            )}
          </div>
          {type === 'sale' ? (
            <AmountField label="판매 수수료 (메소)" value={fee} onChange={setFee} />
          ) : (
            <label>
              {isConversion(type) ? '지불 통화' : '통화'}
              <select
                value={currency}
                disabled={!allowsMP(type)}
                onChange={(e) => setCurrency(e.target.value as Currency)}
              >
                {currency === 'KRW' ? (
                  <option value="KRW">원</option>
                ) : (
                  <>
                    <option value="MESO">메소</option>
                    {allowsMP(type) && <option value="MP">메이플포인트</option>}
                  </>
                )}
              </select>
            </label>
          )}
        </>
      )}
      {isConversion(type) && (
        <AmountField
          label={'받는 금액 (' + suffix[converted(currency)] + ')'}
          value={toAmount}
          onChange={setToAmount}
          steps={converted(currency) === 'MESO'}
        />
      )}
      {type === 'sale' && <SalePreview data={data} amount={amount} fee={fee} cost={selected?.cost} />}
      {type === 'adjustment' && (
        <label>
          잔액 변경 방향
          <select name="direction" defaultValue={source?.decrease ? 'minus' : 'plus'}>
            <option value="plus">증가 (+)</option>
            <option value="minus">감소 (−)</option>
          </select>
        </label>
      )}
      {type === 'discard' && (
        <p className="wide tx-disposal">
          폐기 시 실현손익{' '}
          {selected?.cost !== undefined ? <Money data={data} value={-selected.cost} signed /> : '—'}
          <Help label="장비 폐기">폐기하면 장비의 누적 원가 전액이 실현손실로 기록됩니다.</Help>
        </p>
      )}
      {type === 'opening' && (
        <p className="wide tx-disposal">
          캐릭터·통화별 1회
          <Help label="시작 잔액">기존 보유액을 등록합니다. 수익에는 포함되지 않습니다.</Help>
        </p>
      )}
      {type === 'purchase' && (
        <label className="wide">
          장비 메모 (선택)
          <input name="memo" maxLength={1000} defaultValue={item?.memo} />
        </label>
      )}
      <label>
        발생 일시
        <input
          type="datetime-local"
          name="when"
          required
          step={1}
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </label>
      {!kind && (
        <label>
          카테고리
          <input
            name="category"
            list="category-options"
            value={category}
            maxLength={50}
            onChange={(e) => setCategory(e.target.value)}
            placeholder={type === 'boss' ? '보스 이름' : '선택 또는 직접 입력'}
          />
          <datalist id="category-options">
            {categories.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
      )}
      {type === 'boss' && !edit && (
        <WeeklyRepeat data={data} when={when} amount={amount} count={count} setCount={setCount} />
      )}
      <label className="wide">
        설명 (선택)
        <input name="description" defaultValue={source?.description} maxLength={1000} />
      </label>
      <RelatedField data={data} edit={edit} value={edit?.relatedId} />
    </EntryForm>
  )
}
