import { useContext, createContext, useEffect, useRef, useId, type ReactNode } from 'react'
import { X } from 'lucide-react'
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
}: {
  title: string
  close: () => void
  children: ReactNode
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
    <dialog ref={ref} aria-labelledby={id} onCancel={close}>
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
  value,
  onChange,
  required = true,
}: {
  label: string
  value: string
  onChange: (raw: string) => void
  required?: boolean
}) {
  const id = useId()
  let text = '',
    bad = false
  if (value) {
    try {
      text = formatAmount(parseAmount(value))
    } catch (e) {
      text = (e as Error).message
      bad = true
    }
  }
  return (
    <label>
      {label}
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
      <small id={id} className={bad ? 'negative' : 'muted'}>
        {bad ? text : text && text !== value ? text : ''}
      </small>
    </label>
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
