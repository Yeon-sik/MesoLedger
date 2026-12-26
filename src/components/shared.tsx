import { useContext, createContext, useEffect, useRef, useId, type ReactNode } from 'react'
import { Eraser, X } from 'lucide-react'
import type { Data } from '../domain/model'
import { formatAmount, parseAmount } from '../domain/money'
export interface PageProps {
  data: Data
  save: (data: Data, message?: string) => Promise<boolean>
  quick: () => void
  go: (page: string) => void
}
export const ErrorContext = createContext('')
export function Modal({
  title,
  close,
  children,
  readOnly = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  readOnly?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const error = useContext(ErrorContext)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={close} data-readonly={readOnly || undefined}>
      <div className="between dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon" aria-label="닫기" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </dialog>
  )
}
export function AmountField({
  label,
  caption = label,
  value,
  onChange,
  required = true,
  steps = false,
}: {
  label: string
  caption?: string
  value: string
  onChange: (raw: string) => void
  required?: boolean
  steps?: boolean
}) {
  const id = useId()
  let text = '',
    bad = false,
    amount = 0n
  if (value) {
    try {
      amount = BigInt(parseAmount(value))
      text = formatAmount(amount)
    } catch (e) {
      text = (e as Error).message
      bad = true
    }
  }
  return (
    <div className="amount-field">
      <label>
        {caption}
        <input
          type="text"
          autoComplete="off"
          placeholder="예) 1억 5000만"
          aria-label={label}
          aria-describedby={id}
          required={required}
          maxLength={60}
          value={value}
          aria-invalid={bad}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (!bad && text) onChange(text)
          }}
        />
      </label>
      {steps && (
        <div className="amount-steps" role="group" aria-label={label + ' 빠른 입력'}>
          {[10000000n, 100000000n, 1000000000n, 10000000000n].map((step) => (
            <button
              key={String(step)}
              type="button"
              disabled={bad || (amount + step).toString().length > 30}
              onClick={() => onChange(formatAmount(amount + step))}
            >
              +{formatAmount(step, 'compact').replaceAll(',', '')}
            </button>
          ))}
          <button
            type="button"
            aria-label={label + ' 지우기'}
            disabled={!value}
            onClick={() => onChange('')}
          >
            <Eraser size={14} />
          </button>
        </div>
      )}
      <small id={id} aria-live="polite" className={bad ? 'negative' : 'muted'}>
        {bad
          ? text
          : steps && amount >= 10000n
            ? formatAmount(amount, 'compact') + ' 메소'
            : text !== value
              ? text
              : ''}
      </small>
    </div>
  )
}
export function download(filename: string, text: string) {
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(
    new Blob([text], { type: filename.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json' }),
  )
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 30000)
}
