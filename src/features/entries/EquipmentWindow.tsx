import { useEffect, useState } from 'react'
import { ChevronRight, Plus, RefreshCw, Search, UserRoundPlus } from 'lucide-react'
import { Help } from '../../components/Help'
import { useBookScope } from '../../components/BookScope'
import type { Character } from '../../domain/model'
import { resultSchema, type Gear, type NexonProfile } from '../../providers/equipment'
import { hasEquipmentPreview, requestNexon } from '../../providers/nexon'
import { useNexonAccess } from '../../components/NexonAccess'
import { avatarSource, boardSlots, groupEquipment } from '../../providers/equipmentWindow'
import { Modal } from '../../components/shared'
import { EquippedImage, GearTooltip } from './GearTooltip'
import { useSlotTooltip } from './SlotTooltip'
import { optionText } from '../../providers/equipment'
import './equipment-window.css'

type Snapshot = ReturnType<typeof resultSchema.parse> & { time: string }
type Props = {
  character?: Character
  roster: Character[]
  demo: boolean
  register: (slot: string, item?: Gear) => void
  onEquipment: (equipment: Gear[]) => void
  addCharacter: (profile: NexonProfile) => void
}

function GearDetails({ item }: { item: Gear }) {
  const stars = item.fields['스타포스']
  const lines = Object.entries(item.fields)
    .map(([key, value]) => [key, optionText(key, value)])
    .filter(([name, value]) => name !== '스타포스' && value && value !== '0')
  return (
    <>
      <div className="equip-summary">
        <EquippedImage item={item} />
        <div>
          <h3>{item.name}</h3>
          <small>
            {item.slot}
            {item.grade && ' · ' + item.grade}
          </small>
        </div>
        {stars && stars !== '0' && <strong>★ {stars}</strong>}
      </div>
      {!!lines.length && (
        <dl className="equip-options">
          {lines.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}

export function EquipmentWindow({ character, roster, demo, register, addCharacter, onEquipment }: Props) {
  const { run } = useNexonAccess()
  const scope = useBookScope()
  const tooltip = useSlotTooltip()
  const [inspectGear, setInspectGear] = useState<Gear>()
  const [slot, setSlot] = useState('무기')
  const [cashMode, setCashMode] = useState(false)
  const [input, setInput] = useState('')
  const [preview, setPreview] = useState('')
  const [refresh, setRefresh] = useState(() =>
    !demo && character && hasEquipmentPreview(character.name) ? 1 : 0,
  )
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [imageError, setImageError] = useState('')
  const needsLookup = !!character && !demo && !refresh
  const name = demo || needsLookup ? '' : (character?.name ?? preview)
  const world = character?.world
  const ownerId = character?.id
  const busy = !!name && !snapshot && !error
  const first = !roster.length
  const picker = !character && !first
  const inspect = !character && !demo && first

  useEffect(() => {
    if (!name) return
    const cancel = new AbortController()
    async function load() {
      try {
        const data = await requestNexon({ name, dates: [], equipmentWindow: true }, cancel.signal)
        if (cancel.signal.aborted) return
        if (!data.frames[0].items || data.frames[0].day !== '')
          throw Error('장비 정보를 확인할 수 없습니다. 잠시 후 다시 조회하세요.')
        const { profile } = data
        if (profile.name.toLowerCase() !== name.toLowerCase() || (world && profile.world !== world))
          throw Error('장부의 닉네임·월드와 조회 결과가 다릅니다. 캐릭터 정보를 확인하세요.')
        setSnapshot({
          ...data,
          time: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
        })
        if (ownerId) {
          const { frames, cash, android } = data
          onEquipment([
            ...(frames[0].items ?? []),
            ...(cash ?? []),
            ...(android ? [{ ...android, slot: '안드로이드', fields: {} }] : []),
          ])
        }
      } catch (e) {
        if (!cancel.signal.aborted)
          setError(
            e instanceof Error && e.name === 'Error' ? e.message : '넥슨 연결을 확인하고 다시 조회하세요.',
          )
      }
    }
    const timer = window.setTimeout(() => void load(), 160)
    return () => {
      window.clearTimeout(timer)
      cancel.abort()
      if (ownerId) onEquipment([])
    }
  }, [name, world, refresh, ownerId, onEquipment])

  function reload() {
    tooltip.close()
    setInspectGear(undefined)
    setError('')
    setSnapshot(undefined)
    setImageError('')
    setCashMode(false)
    setRefresh((n) => n + 1)
  }

  const frame = snapshot?.frames[0]
  const avatar = avatarSource(snapshot?.profile.image)
  const items = cashMode ? (snapshot?.cash ?? []) : (frame?.items ?? [])
  const { board, extra } = groupEquipment(items)
  if (!cashMode && snapshot?.android && !board.has('안드로이드')) {
    board.set('안드로이드', { slot: '안드로이드', ...snapshot.android, fields: {} })
  }
  const selected = board.get(slot) ?? extra.find((item) => item.slot === slot)
  const available =
    !!snapshot && !(slot === '안드로이드' && !cashMode && snapshot.android === undefined && !selected)
  const profile = snapshot?.profile ?? character
  const actualSlot = selected?.slot ?? slot
  return (
    <section className="panel equip-panel" aria-label="메이플스토리 장비창">
      <div className="equip-board">
        <div className="equip-head">
          <b>{cashMode ? 'CASH EQUIPMENT' : 'EQUIPMENT'}</b>
          <button
            type="button"
            className="equip-switch"
            disabled={snapshot?.cash === undefined}
            title={snapshot && snapshot.cash === undefined ? '치장 조회 불가' : undefined}
            onClick={() => {
              setCashMode(!cashMode)
              setSlot('무기')
            }}
          >
            {cashMode ? '장비' : '치장'}
            <ChevronRight aria-hidden />
          </button>
        </div>
        <div
          className="equip-grid"
          role="group"
          aria-label={cashMode ? '치장 부위 선택' : '장비 부위 선택'}
          aria-busy={busy}
        >
          <div className="equip-look">
            {profile && (
              <div className="equip-character">
                <strong>{profile.name}</strong>
                <span>
                  {profile.level ? 'Lv. ' + profile.level + ' · ' : ''}
                  {profile.world}
                </span>
                <span>{profile.job}</span>
              </div>
            )}
            {avatar && imageError !== avatar && (
              <img
                src={avatar}
                referrerPolicy="no-referrer"
                draggable={false}
                alt={snapshot?.profile.name + ' 캐릭터 외형'}
                onError={() => setImageError(avatar)}
              />
            )}
            {busy && <RefreshCw className="equip-loading" aria-hidden />}
            {snapshot && (!avatar || imageError === avatar) && <small>외형 조회 불가</small>}
          </div>
          {boardSlots.map(([id, caption, column, row]) => {
            const gear = board.get(id)
            const unknown =
              snapshot && id === '안드로이드' && !cashMode && snapshot.android === undefined && !gear
            return (
              <button
                key={id}
                type="button"
                className="equip-slot"
                disabled={busy && !!character}
                style={{ gridColumn: column, gridRow: row }}
                data-grade={gear?.grade || undefined}
                data-equipped={!!gear}
                aria-label={id}
                aria-pressed={slot === id}
                title={gear ? undefined : unknown ? '안드로이드 조회 불가' : id}
                aria-describedby={gear && tooltip.item === gear ? tooltip.id : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType !== 'touch') tooltip.show(event.currentTarget, gear)
                }}
                onPointerLeave={tooltip.leave}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) tooltip.show(event.currentTarget, gear)
                }}
                onBlur={tooltip.close}
                onClick={(event) => {
                  tooltip.close()
                  setSlot(id)
                  if (
                    gear &&
                    (('pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch') ||
                      window.matchMedia('(pointer:coarse)').matches)
                  )
                    setInspectGear(gear)
                }}
              >
                {gear ? (
                  <EquippedImage item={gear} />
                ) : (
                  <span aria-hidden>{unknown ? 'N/A' : caption}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>
      <div className="equip-info">
        <div className="between">
          <div className="row">
            <h2>{picker ? '캐릭터 선택' : cashMode ? '치장 장비' : '착용 장비'}</h2>
            <Help label="착용 장비">
              장비 조회를 누르면 개인 키로 넥슨에서 착용 장비와 치장을 불러옵니다. 조회 후 3분 동안 이전
              결과가 보일 수 있습니다. 장비 등록을 누르고 구매를 저장해야 장부에 기록됩니다.
            </Help>
          </div>
          {needsLookup && (
            <button type="button" onClick={() => run(reload)}>
              <Search />
              장비 조회
            </button>
          )}
          {character && !demo && !needsLookup && (
            <button
              className="icon"
              type="button"
              aria-label="장비 새로고침"
              title="장비 새로고침"
              disabled={busy}
              onClick={() => run(reload)}
            >
              <RefreshCw className={busy ? 'equip-loading' : undefined} />
            </button>
          )}
        </div>
        {inspect && (
          <form
            className="equip-preview"
            onSubmit={(e) => {
              e.preventDefault()
              if (!input.trim() || busy) return
              run(() => {
                setPreview(input.trim())
                reload()
              })
            }}
          >
            <input
              type="search"
              required
              maxLength={40}
              autoComplete="off"
              aria-label="미리 볼 닉네임"
              placeholder="캐릭터 닉네임"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                if (preview) {
                  setPreview('')
                  reload()
                }
              }}
            />
            <button type="submit" disabled={!input.trim() || busy}>
              <Search />
              장비 조회
            </button>
          </form>
        )}
        {picker && (
          <div className="equip-roster">
            {roster.map((c) => (
              <button key={c.id} onClick={() => scope.select(c.accountId, c.id)}>
                {c.name} <small>{c.world}</small>
              </button>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="equip-error">
            {error}
          </p>
        )}
        {demo && <small className="muted">데모 장부 · 실시간 조회 꺼짐</small>}
        {busy && (
          <p className="muted" role="status">
            장비 조회 중…
          </p>
        )}
        {snapshot && (
          <div className="between equip-sync">
            <span>
              {cashMode ? '치장' : '장착'} {board.size + extra.length}개
              {!cashMode && frame?.preset ? ' · 프리셋 ' + frame.preset : ''}
            </span>
            <small>
              {snapshot.time} 조회{snapshot.cash === undefined && ' · 치장 조회 불가'}
            </small>
          </div>
        )}
        {!!extra.length && (
          <div className="row">
            {extra.map((item, i) => (
              <button key={i} aria-pressed={slot === item.slot} onClick={() => setSlot(item.slot)}>
                {item.slot}
              </button>
            ))}
          </div>
        )}
        <div className="equip-focus" aria-live="polite">
          {selected ? (
            <GearDetails item={selected} />
          ) : (
            <div className="between">
              <strong>{slot}</strong>
              <span className="muted">{available ? '미착용' : snapshot ? '조회 불가' : '선택한 부위'}</span>
            </div>
          )}
        </div>
        <div className="actions">
          {inspect && snapshot ? (
            <button className="primary" onClick={() => addCharacter(snapshot.profile)}>
              <UserRoundPlus />이 캐릭터 등록
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy && !!character}
              onClick={() => {
                tooltip.close()
                register(actualSlot, selected)
              }}
            >
              {first ? (
                <>
                  <UserRoundPlus />
                  캐릭터 등록 후 계속
                </>
              ) : (
                <>
                  <Plus />
                  장비 등록
                </>
              )}
            </button>
          )}
          {!first && <button onClick={() => register('')}>직접 입력</button>}
          {selected && <button onClick={() => setInspectGear(selected)}>상세 보기</button>}
        </div>
      </div>
      {tooltip.popup}
      {inspectGear && (
        <Modal title="장비 정보" readOnly close={() => setInspectGear(undefined)}>
          <div className="tip-mobile">
            <GearTooltip item={inspectGear} />
          </div>
          {!first && (
            <button
              className="primary"
              onClick={() => {
                setInspectGear(undefined)
                register(inspectGear.slot, inspectGear)
              }}
            >
              <Plus />
              장비 등록
            </button>
          )}
        </Modal>
      )}
    </section>
  )
}
