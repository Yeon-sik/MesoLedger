import { useState, type PointerEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus, UserPlus } from 'lucide-react'
import { Help } from '../../components/Help'
import { itemIcon, pickerSlots as slots } from '../../providers/itemIcons'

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

export function GearStage({ slot, name }: IconProps) {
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
          <GearIcon slot={slot} name={name} />
        </div>
      </div>
    </div>
  )
}

export function GearPicker({ first, register }: { first: boolean; register: (slot: string) => void }) {
  const [index, select] = useState(0)
  const slot = slots[index]
  return (
    <section className="panel gear-picker">
      <div className="gear-catalog">
        <div className="between">
          <div className="row">
            <h2>부위 선택</h2>
            <Help label="장비 등록">
              구매가와 취득일을 입력하면 구매 거래도 한 번에 저장됩니다. 다른 부위는 직접 입력하거나 다음
              화면에서 바꿀 수 있습니다. 부위별 대표 이미지는 넥슨이 제공하는 실제 장비 아이콘입니다.
            </Help>
          </div>
          <button className="gear-text" onClick={() => register('')}>
            직접 입력
            <ChevronRight />
          </button>
        </div>
        <div className="gear-slots" role="group" aria-label="장비 부위 선택">
          {slots.map((name, i) => (
            <button key={name} aria-label={name} aria-pressed={i === index} onClick={() => select(i)}>
              <GearIcon slot={name} />
              <span>{name}</span>
              {i === index && <Check aria-hidden />}
            </button>
          ))}
        </div>
      </div>
      <div className="gear-display">
        <GearStage slot={slot} />
        <div className="gear-caption">
          <div className="gear-cycle">
            <button
              aria-label="이전 부위"
              className="icon"
              onClick={() => select((index + slots.length - 1) % slots.length)}
            >
              <ChevronLeft />
            </button>
            <strong aria-live="polite">{slot}</strong>
            <button
              aria-label="다음 부위"
              className="icon"
              onClick={() => select((index + 1) % slots.length)}
            >
              <ChevronRight />
            </button>
          </div>
          <button className="primary" onClick={() => register(slot)}>
            {first ? (
              <>
                <UserPlus />
                캐릭터 등록 후 계속
              </>
            ) : (
              <>
                <Plus />
                장비 등록
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
