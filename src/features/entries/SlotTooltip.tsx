import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Gear } from '../../providers/equipment'
import { GearTooltip } from './GearTooltip'

type Hover = { target: HTMLButtonElement; item: Gear }

export function useSlotTooltip() {
  const id = useId()
  const [hover, setHover] = useState<Hover>()
  const timer = useRef<number>(undefined)
  const keep = () => window.clearTimeout(timer.current)
  const close = () => {
    keep()
    setHover(undefined)
  }
  const leave = () => {
    keep()
    timer.current = window.setTimeout(() => setHover(undefined), 135)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function show(target: HTMLButtonElement, item?: Gear) {
    keep()
    setHover(item ? { target, item } : undefined)
  }
  return {
    id,
    item: hover?.item,
    show,
    leave,
    close,
    popup: hover && (
      <FloatingTip key={hover.item.slot} {...hover} id={id} keep={keep} leave={leave} dismiss={close} />
    ),
  }
}

function FloatingTip({
  target,
  item,
  id,
  keep,
  leave,
  dismiss,
}: Hover & {
  id: string
  keep: () => void
  leave: () => void
  dismiss: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = ref.current!
    function place() {
      const slot = target.getBoundingClientRect()
      if (!target.isConnected || slot.bottom < 0 || slot.top > innerHeight) {
        dismiss()
        return
      }
      const width = element.offsetWidth
      const height = element.offsetHeight
      const board = target.closest('.equip-board')?.getBoundingClientRect() ?? slot
      const anchor =
        board.right + width + 20 <= innerWidth && element.scrollHeight <= element.clientHeight
          ? board
          : slot
      const x = anchor.right + 10 + width <= innerWidth - 8 ? anchor.right + 10 : anchor.left - width - 10
      element.style.left = Math.max(8, x) + 'px'
      element.style.top =
        Math.max(8, Math.min(anchor.top + (anchor.height - height) / 2, innerHeight - height - 8)) + 'px'
      element.style.pointerEvents = element.scrollHeight > element.clientHeight ? 'auto' : 'none'
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.addEventListener('keydown', escape)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('keydown', escape)
    }
  }, [target, dismiss])
  return createPortal(
    <div
      ref={ref}
      className="tip-float"
      id={id}
      role="tooltip"
      onPointerEnter={keep}
      onPointerLeave={leave}
    >
      <GearTooltip item={item} />
    </div>,
    document.body,
  )
}
