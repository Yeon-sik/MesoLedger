import { CircleHelp } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

export function Help({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = tip.current!
    const place = () => {
      const rect = trigger.current!.getBoundingClientRect()
      const left = Math.min(rect.left - 8, window.innerWidth - el.offsetWidth - 16)
      const above = rect.top - el.offsetHeight - 8
      const below = rect.bottom + 8
      el.style.left = Math.max(12, left) + 'px'
      el.style.top = Math.max(12, below + el.offsetHeight > window.innerHeight - 12 ? above : below) + 'px'
    }
    const listen = () => {
      if (el.matches(':popover-open')) {
        place()
        window.addEventListener('resize', place)
        document.addEventListener('scroll', place, true)
      } else stop()
    }
    const stop = () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
    }
    el.addEventListener('toggle', listen)
    return () => {
      stop()
      el.removeEventListener('toggle', listen)
    }
  }, [])
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="help-trigger"
        aria-label={label + ' 도움말'}
        popoverTarget={id}
      >
        <CircleHelp aria-hidden="true" />
      </button>
      <span ref={tip} id={id} className="help-bubble" popover="auto">
        <b>{label}</b>
        {children}
      </span>
    </>
  )
}
