import { useMemo, useState } from 'react'
import { AmountField, Modal } from '../../components/shared'
import { now, txLabels, type Data, type Transaction, type Currency, type TxType } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import { CharacterOptions, EntryForm, dateInput, displayDate, suffix, type EditorProps } from './controls'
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
  record,
  type Draft,
} from './transactions'

export function QuickTransaction({ draft, ...props }: EditorProps & { draft?: Draft }) {
  const [next, setNext] = useState({ draft, revision: 0 })
  if (!props.data.characters.some((c) => !c.archived) && !draft?.edit) {
    return (
      <Modal title="거래 추가" close={props.close}>
        <div className="stack">
          <p>
            거래를 기록하려면 활성 캐릭터가 필요합니다. 보관한 캐릭터는 관리 화면에서 다시 활성화할 수
            있습니다.
          </p>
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
  return (
    <TransactionEditor
      {...props}
      key={next.revision}
      draft={next.draft ?? {}}
      continued={next.revision > 0}
      continueEntry={(draft) => setNext({ draft, revision: next.revision + 1 })}
    />
  )
}

function RelatedField({ data, edit, value }: { data: Data; edit?: Transaction; value?: string }) {
  const [open, setOpen] = useState(!!value)
  const [relatedId, setRelatedId] = useState(value ?? '')
  const [search, setSearch] = useState('')
  const options = useMemo(() => {
    if (!open) return []
    const rows = filterRows(data, lookup(data), {
      search,
      character: '',
      account: '',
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
  }, [data, edit, relatedId, search, open])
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
                  {suffix[t.currency]} {t.description}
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
  draft,
  continueEntry,
  continued,
  ...props
}: EditorProps & {
  draft: Draft
  continued: boolean
  continueEntry: (draft: Draft) => void
}) {
  const { data } = props
  const { edit, copy } = draft
  const source = edit ?? copy
  const selectable = data.characters.filter((c) => !c.archived || c.id === edit?.characterId)
  const preferred = draft.characterId ?? source?.characterId ?? data.settings.lastCharacterId
  const initialType = draft.type ?? source?.type ?? 'boss'
  const [type, setType] = useState<TxType>(initialType)
  const [characterId, setCharacterId] = useState(
    selectable.find((c) => c.id === preferred)?.id ?? selectable[0]?.id ?? '',
  )
  const [currency, setCurrency] = useState<Currency>(source?.currency ?? defaultCurrency(initialType))
  const [amount, setAmount] = useState(source?.amount ?? '')
  const [fee, setFee] = useState(source?.fee ?? '0')
  const [toAmount, setToAmount] = useState(source?.toAmount ?? '')
  const [when, setWhen] = useState(() => dateInput(edit?.occurredAt ?? now()))
  const [category, setCategory] = useState(
    () => draft.category ?? source?.category ?? latestCategory(data, initialType),
  )
  const [count, setCount] = useState('1')
  const categories = useMemo(() => categoryOptions(data), [data])
  const item = data.items.find((i) => i.id === (draft.itemId ?? source?.itemId))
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
  const label = edit ? '거래 수정' : copy ? '거래 복제' : '거래 추가'
  function changeType(next: TxType) {
    setType(next)
    setCurrency(defaultCurrency(next))
    setAmount('')
    setToAmount('')
    setFee('0')
    setCategory(latestCategory(data, next))
    setCount('1')
  }
  return (
    <EntryForm
      {...props}
      title={label}
      submitLabel="거래 저장"
      apply={(form) => record(data, form, { type, characterId, currency, amount, toAmount, fee, edit })}
      onNext={edit ? undefined : () => continueEntry({ type, characterId, category })}
    >
      {continued && (
        <p className="wide positive" role="status">
          저장 완료 · 다음 거래를 입력하세요.
        </p>
      )}
      <label>
        거래 유형
        <select
          value={type}
          disabled={edit?.type === 'purchase'}
          onChange={(e) => changeType(e.target.value as TxType)}
        >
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
            <input name="name" required maxLength={40} defaultValue={item?.name} />
          </label>
          <label>
            장비 부위
            <input name="slot" required maxLength={40} defaultValue={item?.slot} placeholder="예: 무기" />
          </label>
        </>
      )}
      {isEquipment(type) && (
        <label className="wide">
          장비
          <select key={characterId} name="item" required defaultValue={item?.id ?? ''}>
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
      {!noAmount(type) && (
        <>
          <AmountField label="금액" value={amount} onChange={setAmount} />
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
        </>
      )}
      {isConversion(type) && (
        <AmountField
          label={'받는 금액 (' + suffix[converted(currency)] + ')'}
          value={toAmount}
          onChange={setToAmount}
        />
      )}
      {type === 'sale' && <AmountField label="판매 수수료 (메소)" value={fee} onChange={setFee} />}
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
        <p className="wide muted">폐기하면 이 장비의 누적 원가 전액이 실현손실로 기록됩니다.</p>
      )}
      {type === 'opening' && (
        <p className="wide muted">캐릭터와 통화별로 한 번만 등록합니다. 수익에는 포함되지 않습니다.</p>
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
      {type === 'boss' && !edit && (
        <>
          <label>
            주간 반복 횟수
            <input
              type="number"
              name="count"
              required
              min={1}
              max={52}
              step={1}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </label>
          <small className="muted entry-hint">
            선택한 주를 포함해 과거로 매주 한 건씩 기록합니다. 한 번만 등록하려면 1을 유지하세요.
          </small>
        </>
      )}
      <label className="wide">
        설명 (선택)
        <input name="description" defaultValue={source?.description} maxLength={1000} />
      </label>
      <RelatedField data={data} edit={edit} value={edit?.relatedId} />
    </EntryForm>
  )
}
