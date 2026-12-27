import { format, isValid, parseISO } from 'date-fns'
import { useEffect, useRef, useState, type SubmitEvent, type ReactNode } from 'react'
import { Modal, type PageProps } from '../../components/shared'
import { type Character, type Data, type Currency } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import { parseEquipmentLevel } from '../../domain/enhancementEstimate'

export type EditorProps = PageProps & { close: () => void }
export const suffix: Record<Currency, string> = { MESO: '메소', KRW: '원', MP: 'MP' }
export const dateInput = (iso: string) => format(parseISO(iso), "yyyy-MM-dd'T'HH:mm:ss")
export const displayDate = (iso: string) => format(parseISO(iso), 'yyyy.MM.dd HH:mm')
export const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim()

export function readEquipmentLevel(form: FormData) {
  const value = field(form, 'equipmentLevel')
  if (!value) return {}
  const equipmentLevel = parseEquipmentLevel(value)
  if (!equipmentLevel) throw Error('장비 레벨은 1~300 사이의 정수로 입력하거나 비워 두세요.')
  return { equipmentLevel }
}

export function EquipmentLevelField({ level }: { level?: number }) {
  return (
    <label>
      장비 레벨 (선택)
      <input
        name="equipmentLevel"
        defaultValue={level ?? ''}
        inputMode="numeric"
        maxLength={3}
        placeholder="기본 착용 레벨"
      />
    </label>
  )
}

export function dateValue(local: string, previous?: string): string {
  const parsed = parseISO(local)
  if (!isValid(parsed) || parsed.getFullYear() < 1000 || parsed.getFullYear() > 9999) {
    throw Error('날짜와 시간을 다시 확인해 주세요.')
  }
  if (+parsed > Date.now())
    throw Error('거래와 평가는 실제 발생한 시각으로 기록하세요. 미래 일시는 사용할 수 없습니다.')
  if (format(parsed, "yyyy-MM-dd'T'HH:mm:ss") !== (local.length === 16 ? local + ':00' : local)) {
    throw Error('이 시간대에 존재하지 않는 일시입니다. 시간을 확인해 주세요.')
  }
  // Keep sub-second ordering when editing an unrelated field.
  if (previous && dateInput(previous) === dateInput(parsed.toISOString())) return previous
  return parsed.toISOString()
}

export function Money({
  data,
  value,
  currency = 'MESO',
  signed = false,
}: {
  data: Data
  value: string | bigint | null
  currency?: Currency
  signed?: boolean
}) {
  if (value === null) return <span className="muted">미평가</span>
  const amount = BigInt(value)
  const sign = signed && amount > 0n ? '+' : ''
  const color = signed && amount !== 0n ? (amount > 0n ? 'positive' : 'negative') : ''
  const unit = currency === 'MESO' ? data.settings.unit : 'full'
  return (
    <span className={color} title={formatAmount(value, 'full') + ' ' + suffix[currency]}>
      {sign}
      {formatAmount(value, unit)} {suffix[currency]}
    </span>
  )
}

export function CharacterOptions({
  data,
  characters = data.characters,
}: {
  data: Data
  characters?: Character[]
}) {
  return (
    <>
      {data.accounts.map((account) => {
        const list = characters.filter((c) => c.accountId === account.id)
        if (!list.length) return null
        return (
          <optgroup key={account.id} label={account.name}>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.world}
                {c.archived ? ' (보관)' : ''}
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}

export function EntryForm({
  data,
  save,
  close,
  title,
  submitLabel,
  submitDisabled,
  children,
  preview,
  apply,
  onNext,
}: EditorProps & {
  title: string
  submitLabel: string
  submitDisabled?: boolean
  children: ReactNode
  preview?: ReactNode
  apply: (form: FormData) => Data
  onNext?: () => void
}) {
  const baseline = useRef(data)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      formRef.current
        ?.querySelector<HTMLElement>('input:not([type="hidden"], [hidden]), textarea')
        ?.focus({ preventScroll: true })
    }
  }, [])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const submitting = useRef(false)
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || submitDisabled) return
    if (data !== baseline.current) {
      setError('저장된 내용이 변경되었습니다. 창을 닫고 다시 열어 최신 기록을 확인하세요.')
      return
    }
    submitting.current = true
    const next = event.nativeEvent.submitter?.getAttribute('value') === 'next'
    const form = new FormData(event.currentTarget)
    setError('')
    setPending(true)
    try {
      const updated = apply(form)
      if (await save(updated)) {
        if (next && onNext) onNext()
        else close()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '입력을 확인해 주세요.')
    } finally {
      setPending(false)
      submitting.current = false
    }
  }
  return (
    <Modal title={title} close={close}>
      {preview && <aside className="cost-preview">{preview}</aside>}
      <form className="stack" ref={formRef} onSubmit={submit}>
        <div className="form-grid">{children}</div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions entry-actions">
          <button type="submit" className="primary" disabled={pending || submitDisabled}>
            {submitLabel}
          </button>
          {onNext && (
            <button type="submit" disabled={pending} value="next">
              저장 후 계속
            </button>
          )}
          <button type="button" onClick={close} disabled={pending}>
            취소
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function EmptyCharacters({ go }: Pick<PageProps, 'go'>) {
  return (
    <div className="panel empty">
      <p>기록을 연결할 계정과 캐릭터를 먼저 등록하세요.</p>
      <button type="button" className="primary" onClick={() => go('characters')}>
        캐릭터 관리
      </button>
    </div>
  )
}
