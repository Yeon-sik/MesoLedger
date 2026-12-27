import { useMemo, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { Help } from '../../components/Help'
import { useBookScope } from '../../components/BookScope'
import { AmountField } from '../../components/shared'
import { scrolls } from './expenseCatalog'
import {
  auctionSuggestion,
  auctionPrice,
  classifyAuction,
  saveAuctionExpense,
  slotFor,
  type AuctionKind,
} from './auctionItems'
import { now, uid, expenseKinds, type Currency, type Transaction } from '../../domain/model'
import { formatAmount, parseAmount } from '../../domain/money'
import { gearLevel, type Gear } from '../../providers/equipment'
import { equipmentSlots } from '../../providers/itemIcons'
import {
  CharacterOptions,
  dateInput,
  dateValue,
  EntryForm,
  EquipmentLevelField,
  readEquipmentLevel,
  field,
  suffix,
  type EditorProps,
} from './controls'
import { lineAmount, saveEquipmentCosts, updateCostLine, type CostLine } from './equipmentCosts'
import { GearTooltip } from './GearTooltip'
import { AuctionBatchDialog } from './AuctionBatchDialog'
import { isRecorded, markPurchase, purchaseIndex } from './auctionBatch'
import { AuctionInput } from './AuctionInput'
import type { Receipt } from './auctionOcr'
import './equipment-cost-dialog.css'

export type CostDraft = {
  receipt?: Receipt[]
  slot?: string
  gear?: Gear
  characterId?: string
  itemId?: string
  edit?: Transaction
  copy?: Transaction
  matches?: { id: string; acquired: string }[]
}
type Row = CostLine & { id: string }

const common = ['스타포스', '잠재능력', '에디셔널 잠재능력']
const presets = [
  ...common,
  ...scrolls,
  '주문의 흔적',
  '주문서',
  '순백의 주문서',
  '이노센트 주문서',
  '아크 이노센트 주문서',
  '혼돈의 주문서',
  '황금 망치',
  '리커버리 실드',
  '프로텍트 실드',
  '쉴드 스크롤',
  '주문서 복구',
  '환생의 불꽃',
  '추가 옵션',
  '잠재능력 부여',
  '에디셔널 잠재능력 부여',
  '각인의 인장',
  '큐브',
  '에디셔널 큐브',
  '파괴 복구',
  '복구용 장비',
  '스타포스 강화권',
  '놀라운 장비강화 주문서',
  '토드의 망치',
  '소울 인챈터',
  '소울',
  '익셉셔널 강화',
  '플래티넘 카르마의 가위',
  '장비 전승',
  '재료비',
  '제작비',
  '수수료',
  '기타',
]

function total(line: CostLine) {
  try {
    return lineAmount(line)
  } catch {
    return null
  }
}

function CostRow({
  line,
  change,
  remove,
}: {
  line: Row
  change: (patch: Partial<CostLine>) => void
  remove?: () => void
}) {
  const amount = total(line)
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = container.current
    if (!row?.closest('dialog[open]')) return
    // New entries can be below the sticky submit bar on short screens.
    row.querySelector<HTMLInputElement>('input:invalid')?.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div className="cost-row" ref={container} role="group" aria-label={line.category || '새 비용'}>
      <div className="cost-description">
        <input
          required
          aria-label="비용 항목"
          placeholder="항목 선택 또는 직접 입력"
          maxLength={50}
          list="cost-presets"
          value={line.category}
          onChange={(e) => change({ category: e.target.value })}
        />
        <select
          aria-label="통화"
          value={line.currency}
          onChange={(e) => change({ currency: e.target.value as Currency })}
        >
          <option value="MESO">메소</option>
          <option value="MP">MP</option>
          <option value="KRW">원</option>
        </select>
        {remove && (
          <button type="button" className="icon" aria-label="비용 삭제" onClick={remove}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className="cost-multiply">
        <label>
          단가
          <input
            required
            maxLength={60}
            placeholder="예) 2,000"
            autoComplete="off"
            value={line.unitPrice}
            onChange={(e) => change({ unitPrice: e.target.value })}
          />
        </label>
        <span aria-hidden>×</span>
        <label>
          수량
          <input
            required
            maxLength={60}
            autoComplete="off"
            value={line.quantity}
            onChange={(e) => change({ quantity: e.target.value })}
          />
        </label>
        <strong>
          {amount !== null
            ? formatAmount(amount, line.currency === 'MESO' ? 'compact' : 'full') +
              ' ' +
              suffix[line.currency]
            : '—'}
        </strong>
      </div>
      <input
        aria-label="비용 메모"
        placeholder="메모 (선택)"
        maxLength={1000}
        value={line.description}
        onChange={(e) => change({ description: e.target.value })}
      />
    </div>
  )
}

function CostTotals({ purchase, lines }: { purchase?: string; lines: CostLine[] }) {
  const sums: Record<Currency, bigint> = { MESO: 0n, MP: 0n, KRW: 0n }
  let invalid = false
  if (purchase) {
    try {
      sums.MESO = BigInt(parseAmount(purchase))
    } catch {
      invalid = true
    }
  }
  for (const line of lines) {
    const amount = total(line)
    if (amount === null) invalid = true
    else sums[line.currency] += amount
  }
  return (
    <div className="wide cost-totals" aria-live="polite">
      <span>{purchase !== undefined ? '총 취득 원가' : '이번 비용'}</span>
      <div>
        {invalid ? (
          <span className="muted">금액·수량 확인</span>
        ) : (
          (['MESO', 'MP', 'KRW'] as const)
            .filter((c) => sums[c] > 0n || (c === 'MESO' && (purchase !== undefined || !lines.length)))
            .map((c) => (
              <strong key={c}>
                {formatAmount(sums[c], c === 'MESO' ? 'compact' : 'full')} {suffix[c]}
              </strong>
            ))
        )}
      </div>
    </div>
  )
}

export function EquipmentCostDialog({ draft, ...props }: EditorProps & { draft: CostDraft }) {
  const { data } = props
  const { accountId, characterId } = useBookScope()
  const { gear, edit, copy } = draft
  const source = edit ?? copy
  const [itemId, setItemId] = useState(draft.itemId ?? '')
  const item = data.items.find((i) => i.id === itemId)
  const purchase = !itemId
  const [batch, setBatch] = useState(draft.receipt && draft.receipt.length > 1 ? draft.receipt : undefined)
  const [receipt, setReceipt] = useState(draft.receipt?.[0])
  const [override, setOverride] = useState<AuctionKind>()
  const [quantity, setQuantity] = useState(receipt?.quantity ?? '1')
  const [perUnit, setPerUnit] = useState(false)
  const [world, setWorld] = useState(!!receipt?.world)
  const [fee, setFee] = useState('')
  const [showScrolls, setShowScrolls] = useState(false)
  const [name, setName] = useState(gear?.name ?? receipt?.name ?? '')
  const [slot, setSlot] = useState(draft.slot || receipt?.slot || '')
  const [memo, setMemo] = useState(receipt?.memo ?? '')
  const [amount, setAmount] = useState(receipt?.amount ?? '')
  const [expanded, expand] = useState(false)
  const [date, setDate] = useState(() =>
    receipt ? (receipt.day ? receipt.day + 'T00:00:00' : '') : dateInput(edit?.occurredAt ?? now()),
  )
  function applyReceipt(results: Receipt[]) {
    if (results.length > 1) {
      setBatch(results)
      return
    }
    const result = results[0]
    setReceipt(result)
    setOverride(undefined)
    setQuantity(result.quantity ?? '1')
    setPerUnit(false)
    setName(result.name)
    if (!draft.slot) setSlot(result.slot)
    setAmount(result.amount)
    setDate(result.day ? result.day + 'T00:00:00' : '')
    setMemo(result.memo)
    setWorld(result.world)
    setFee('')
  }
  const [lines, setLines] = useState<Row[]>(() =>
    source?.costLine?.unitPrice
      ? [
          {
            id: uid(),
            category: source.category,
            currency: source.currency,
            description: source.description,
            quantity: source.costLine.quantity,
            unitPrice: source.costLine.unitPrice,
          },
        ]
      : [],
  )
  const roster = data.characters.filter((c) =>
    draft.characterId
      ? c.id === draft.characterId
      : !c.archived && (!accountId || c.accountId === accountId) && (!characterId || c.id === characterId),
  )
  const [owner, setOwner] = useState(
    draft.characterId ??
      roster.find((c) => c.id === data.settings.lastCharacterId)?.id ??
      roster[0]?.id ??
      '',
  )
  const recorded = useMemo(
    () => (receipt && !batch ? purchaseIndex(data, owner) : new Set<string>()),
    [receipt, batch, data, owner],
  )
  if (batch)
    return (
      <AuctionBatchDialog
        {...props}
        receipts={batch}
        roster={roster}
        initialOwner={owner}
        locked={!!draft.characterId}
      />
    )
  const scanning = purchase && !!receipt
  const suggestion = scanning && !receipt.memo ? auctionSuggestion(name) : undefined
  const guess = scanning
    ? classifyAuction(name, data, owner, !!receipt.memo && name === receipt.name)
    : undefined
  const kind = scanning ? (override ?? guess) : '장비'
  const expense = kind && kind !== '장비' ? kind : undefined
  const equipment = kind === '장비'
  const selectedGear = gear && (!receipt || gear.name === name) ? gear : undefined
  const level = selectedGear?.name === name.trim() ? gearLevel(selectedGear) : undefined
  let pricing,
    priceError = ''
  if (expense && amount.trim() && quantity.trim()) {
    try {
      pricing = auctionPrice(amount, quantity, perUnit)
    } catch (error) {
      priceError = error instanceof Error ? error.message : '금액과 수량을 확인하세요.'
    }
  }
  let duplicate = !!(scanning && receipt.fingerprint && recorded.has(receipt.fingerprint))
  if (scanning && kind && date && name.trim() && !priceError) {
    try {
      const total = equipment ? parseAmount(amount) : pricing?.total
      if (total)
        duplicate = isRecorded(
          recorded,
          receipt,
          name,
          date.slice(0, 10),
          total,
          equipment ? '1' : parseAmount(quantity),
        )
    } catch {
      /* The form reports invalid amounts on submit. */
    }
  }
  function append(category: string) {
    setShowScrolls(false)
    setLines((prev) => [
      ...prev,
      { id: uid(), category, unitPrice: '', quantity: '1', currency: 'MESO', description: '' },
    ])
  }

  const charges: CostLine[] =
    purchase && world && fee.trim()
      ? [
          ...lines,
          { category: '월드통합 관세', currency: 'MP', quantity: '1', unitPrice: fee, description: '' },
        ]
      : lines
  const preview = selectedGear ?? {
    name: name.trim() || '새 장비',
    slot: slot.trim() || '부위 선택',
    fields: {},
  }
  return (
    <EntryForm
      {...props}
      title={
        scanning
          ? '경매장 구매 확인'
          : edit
            ? '비용 수정'
            : copy
              ? '비용 복제'
              : purchase
                ? '장비 등록'
                : '비용 추가'
      }
      submitLabel="거래 저장"
      submitDisabled={duplicate}
      preview={
        (equipment && selectedGear) || (purchase && !receipt) ? (
          <>
            <GearTooltip item={preview} equipped={!!gear} />
            {gear && (gear.detail || Object.values(gear.fields).some(Boolean)) && (
              <button
                className="cost-tip-toggle"
                type="button"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded ? '장비 옵션 접기' : '장비 옵션 펼치기'}
                <ChevronDown />
              </button>
            )}
          </>
        ) : undefined
      }
      apply={(form) => {
        if (duplicate) throw Error('이미 등록된 구매 내역입니다.')
        const finish = (next: typeof data) =>
          scanning ? markPurchase(next, data.transactions.length, receipt) : next
        if (scanning && !kind) throw Error('구매 분류를 선택하세요.')
        if (expense)
          return finish(
            saveAuctionExpense(data, form, {
              kind: expense,
              characterId: owner,
              amount,
              quantity,
              perUnit,
              world,
              fee,
              memo,
            }),
          )
        const occurredAt = dateValue(field(form, 'when'), edit?.occurredAt)
        if (edit) return updateCostLine(data, edit, lines[0], occurredAt)
        return finish(
          saveEquipmentCosts(data, {
            occurredAt,
            characterId: owner,
            lines: charges,
            itemId: itemId || undefined,
            purchase: purchase
              ? { name, slot, memo, amount, world, ...readEquipmentLevel(form) }
              : undefined,
          }),
        )
      }}
    >
      {purchase && <AuctionInput onRead={applyReceipt} />}
      {purchase && receipt && (
        <div className="wide auction-result">
          {duplicate && (
            <strong role="alert" className="negative">
              이미 등록된 구매 내역입니다. 중복 저장을 막았습니다.
            </strong>
          )}
          <img src={receipt.preview} alt="구매 내역 원본" />
          {gear && gear.name !== receipt.name && (
            <small className="negative" role="alert">
              인식된 이름 ‘{receipt.name}’과 선택한 장비가 다릅니다. 구매할 아이템명을 확인하세요.
            </small>
          )}
          <label>
            구매 분류
            <select
              required
              value={kind ?? ''}
              onChange={(e) => setOverride(e.target.value as AuctionKind)}
            >
              <option disabled value="">
                분류 선택
              </option>
              {['장비', ...expenseKinds].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <small role="status">
            {override
              ? '직접 선택'
              : guess
                ? '자동 분류 · ' + guess
                : '이름을 수정하거나 분류를 직접 선택하세요.'}
            {override && (
              <button type="button" onClick={() => setOverride(undefined)}>
                자동 분류로 돌아가기
              </button>
            )}
          </small>
          {suggestion && (
            <button
              type="button"
              onClick={() => {
                setName(suggestion)
                if (!draft.slot) setSlot(slotFor(suggestion))
              }}
            >
              이름 후보 적용 · {suggestion}
            </button>
          )}
          {expense && lines.length > 0 && (
            <small className="negative">기존 장비 추가 비용은 아이템 지출에 포함되지 않습니다.</small>
          )}
          <small className="muted">
            {receipt.day ? '구매 시각은 00시로 설정했습니다.' : '구매일을 입력하세요.'} 저장 전 금액과
            날짜를 확인하세요.
          </small>
        </div>
      )}
      {equipment && !!draft.matches?.length && (
        <label className="wide">
          동일 장비 기록
          <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">새 장비 구매</option>
            {draft.matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.acquired} 구매 장비에 비용 추가 · {m.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </label>
      )}
      {purchase && equipment && selectedGear && !data.profile.demo && (
        <small className="wide muted">
          실제 구매 일시와 금액을 입력하세요. 저장 후 구매 시점부터 이 장비의 강화 내역을 대조할 수
          있습니다.
        </small>
      )}
      {item && (
        <strong className="wide">
          {item.name} · {item.slot}
        </strong>
      )}
      {purchase && (
        <>
          <label>
            아이템명
            <input
              required
              name="expenseName"
              value={name}
              maxLength={equipment ? 40 : 100}
              onChange={(e) => {
                setName(e.target.value)
                if (scanning && !draft.slot) setSlot(slotFor(e.target.value))
              }}
            />
          </label>
          {expense && (
            <label>
              수량
              <input
                required
                inputMode="numeric"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
          )}
          {equipment && (
            <label>
              장비 부위
              <input
                required
                maxLength={40}
                list="cost-slots"
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
              />
            </label>
          )}
          <datalist id="cost-slots">
            {[...new Set([...equipmentSlots, ...data.items.map((i) => i.slot)])].map((s) => (
              <option value={s} key={s} />
            ))}
          </datalist>
          {equipment && <EquipmentLevelField key={level} level={level} />}
        </>
      )}
      <label>
        캐릭터
        <select
          required
          disabled={!!draft.characterId}
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
        >
          <CharacterOptions data={data} characters={roster} />
        </select>
      </label>
      <label>
        발생 일시
        <input
          required
          type="datetime-local"
          name="when"
          step={1}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {purchase && (
        <>
          {expense && (
            <label className="wide">
              금액 기준
              <select
                value={perUnit ? 'unit' : 'total'}
                onChange={(e) => setPerUnit(e.target.value === 'unit')}
              >
                <option value="total">총액 (수량 전체)</option>
                <option value="unit">단가 (1개당)</option>
              </select>
            </label>
          )}
          <div className="wide cost-purchase">
            <AmountField
              label="금액"
              caption={expense && perUnit ? '단가 (메소)' : '구매 금액 (메소)'}
              value={amount}
              onChange={setAmount}
              steps
            />
          </div>
          <div className="wide auction-result">
            <label className="auction-world">
              <input type="checkbox" checked={world} onChange={(e) => setWorld(e.target.checked)} />
              <b>W</b> 월드통합 구매
            </label>
            {world && (
              <label>
                관세 (MP)
                <input
                  placeholder="실제 결제한 MP · 선택"
                  maxLength={60}
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                />
              </label>
            )}
          </div>
          <label className="wide cost-note">
            {expense ? '지출 메모 (선택)' : '장비 메모 (선택)'}
            <input
              maxLength={expense ? 980 : 1000}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="거래처, 제작 방법 등"
            />
          </label>
        </>
      )}
      {expense && (
        <div className="wide auction-result" aria-live="polite">
          {priceError && <small className="negative">{priceError}</small>}
          {pricing && (
            <strong>
              {pricing.unitPrice ? '단가 ' + formatAmount(pricing.unitPrice) + ' 메소 × ' : '묶음 '}
              {formatAmount(parseAmount(quantity))}개 · 총 {formatAmount(pricing.total)} 메소
            </strong>
          )}
          <small className="muted">
            {receipt?.quantity
              ? (receipt.quantitySource ?? '이름') + '에서 인식한 수량을 확인하세요.'
              : '수량을 읽지 못해 기본값 1개로 표시합니다. 묶음 구매라면 수량을 확인하세요.'}{' '}
            경매장 구매는 메소로 기록합니다.{' '}
            {world && fee.trim() ? '관세는 별도 MP 지출로 연결됩니다.' : ''}
          </small>
        </div>
      )}
      {equipment && (
        <>
          <div className="wide cost-lines">
            <div className="row">
              <strong>추가 비용</strong>
              <Help label="추가 비용">
                한 번 쓴 금액은 수량을 1로 두세요. 재료는 단가와 사용 수량을 입력하세요. 같은 일시로 함께
                저장됩니다. 메소는 원가에 더하고 MP와 원은 별도로 합산합니다. 판매 수수료는 판매할 때 한
                번만 입력하세요.
              </Help>
            </div>
            {!edit && (
              <div className="cost-presets">
                {common.map((c) => (
                  <button key={c} type="button" onClick={() => append(c)}>
                    <Plus size={13} aria-hidden />
                    {c}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={showScrolls}
                  onClick={() => setShowScrolls(!showScrolls)}
                >
                  <Plus aria-hidden />
                  주문서
                </button>
                <button type="button" onClick={() => append('')}>
                  <Plus size={13} aria-hidden />
                  기타 비용
                </button>
              </div>
            )}
            {showScrolls && (
              <div className="cost-scrolls">
                <button type="button" onClick={() => append('주문의 흔적')}>
                  주문의 흔적
                </button>
                <button type="button" onClick={() => append('놀라운 긍정의 혼돈 주문서 60%')}>
                  놀긍혼 60%
                </button>
                <button type="button" onClick={() => append('순백의 주문서 10%')}>
                  순백 10%
                </button>
                <select aria-label="주문서 종류" value="" onChange={(e) => append(e.target.value)}>
                  <option value="" disabled>
                    주문서 종류 선택
                  </option>
                  {scrolls.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                  <option value="주문서">기타 주문서 직접 입력</option>
                </select>
              </div>
            )}
            <datalist id="cost-presets">
              {presets.map((c) => (
                <option value={c} key={c} />
              ))}
            </datalist>
            {lines.map((line) => (
              <CostRow
                key={line.id}
                line={line}
                change={(patch) =>
                  setLines((rows) => rows.map((r) => (r.id === line.id ? { ...r, ...patch } : r)))
                }
                remove={edit ? undefined : () => setLines((rows) => rows.filter((r) => r.id !== line.id))}
              />
            ))}
          </div>
          <CostTotals purchase={purchase ? amount : undefined} lines={charges} />
        </>
      )}
    </EntryForm>
  )
}
