import { useState, type PointerEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Package, Plus, UserPlus } from 'lucide-react'
import { Help } from '../../components/Help'

const slots = [
  '무기',
  '보조무기',
  '모자',
  '상의',
  '하의',
  '장갑',
  '신발',
  '망토',
  '반지',
  '펜던트',
  '벨트',
  '귀고리',
]

function sprite(slot: string) {
  const normalized = slot.trim().replace(/\s/g, '').replace(/\d+$/, '')
  const alias: Record<string, string> = {
    방패: '보조무기',
    한벌옷: '상의',
    투구: '모자',
    목걸이: '펜던트',
    귀걸이: '귀고리',
  }
  return slots.indexOf(alias[normalized] ?? normalized)
}

export function GearIcon({ slot }: { slot: string }) {
  const index = sprite(slot)
  if (index < 0) return <Package aria-hidden className="gear-fallback" />
  return (
    <span
      className="gear-icon"
      aria-hidden
      style={{ backgroundPosition: ((index % 4) * 100) / 3 + '% ' + Math.floor(index / 4) * 50 + '%' }}
    />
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

export function GearStage({ slot }: { slot: string }) {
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
          <GearIcon slot={slot} />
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
              화면에서 바꿀 수 있습니다. 그림은 부위별 예시입니다.
            </Help>
          </div>
          <button className="gear-text" onClick={() => register('')}>
            직접 입력
            <ChevronRight />
          </button>
        </div>
        <div className="gear-slots" role="group" aria-label="장비 부위 선택">
          {slots.map((name, i) => (
            <button key={name} aria-pressed={i === index} onClick={() => select(i)}>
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
