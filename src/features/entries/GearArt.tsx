import { useState, type PointerEvent } from 'react'
import { itemIcon } from '../../providers/itemIcons'

type IconProps = { slot: string; name?: string; icon?: string | null }

export function GearIcon({ slot, name, icon }: IconProps) {
  const source = itemIcon(slot, name, icon)
  const [failed, setFailed] = useState('')
  if (!source || source.src === failed) {
    return (
      <span className="gear-icon gear-fallback" aria-hidden>
        {slot.slice(0, 3)}
      </span>
    )
  }
  return (
    <img
      className="gear-icon"
      src={source.src}
      title={source.label}
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(source.src)}
    />
  )
}

export function IconSource() {
  return (
    <small className="gear-source">메이플스토리 © NEXON Korea Corp. · Data based on NEXON Open API</small>
  )
}

function tilt(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const el = event.currentTarget
  const box = el.getBoundingClientRect()
  const x = (event.clientX - box.left) / box.width - 0.5
  const y = (event.clientY - box.top) / box.height - 0.5
  el.style.setProperty('--pitch', -y * 22 + 'deg')
  el.style.setProperty('--yaw', x * 28 + 'deg')
}

export function GearStage({ slot, name, icon }: IconProps) {
  return (
    <div
      className="gear-scene"
      aria-hidden
      onPointerMove={tilt}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty('--pitch')
        event.currentTarget.style.removeProperty('--yaw')
      }}
    >
      <div className="gear-scene-depth">
        <div className="gear-glow" />
        <div className="gear-object" key={slot}>
          <GearIcon slot={slot} name={name} icon={icon} />
        </div>
      </div>
    </div>
  )
}
