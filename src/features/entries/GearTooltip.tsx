import { useState } from 'react'
import { optionText, statNames, percent, type Gear, type GearDetail } from '../../providers/equipment'
import { liveIcon } from '../../providers/itemIcons'
import './gear-tooltip.css'

export function EquippedImage({ item }: { item: Gear }) {
  const [failed, setFailed] = useState('')
  const url = liveIcon(item.icon)
  return url && url !== failed ? (
    <img
      src={url}
      draggable={false}
      alt={item.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(url)}
    />
  ) : (
    <span className="equip-missing">{item.name.slice(0, 3)}</span>
  )
}

const sources = [
  ['base', '기본'],
  ['starforceOption', '스타포스'],
  ['etc', '주문서·기타 강화'],
  ['add', '추가 옵션'],
  ['exceptional', '익셉셔널 강화'],
] as const

function nonzero(n?: string) {
  return !!Number(n)
}
function showStat(key: string, value: string) {
  return (Number(value) > 0 ? '+' : '') + value + (percent.has(key) ? '%' : '')
}

function Stats({ detail: d }: { detail: GearDetail }) {
  const stats = Object.keys(statNames).filter(
    (key) => nonzero(d.total[key]) || sources.some(([source]) => nonzero(d[source][key])),
  )
  if (!stats.length) return null
  return (
    <div className="tip-section tip-stats">
      {stats.map((key) => {
        const parts = sources.filter(
          ([source]) => nonzero(d[source][key]) || (source === 'base' && d.base[key] === '0'),
        )
        const showParts = parts.length > 1 || parts.some(([source]) => source !== 'base')
        const value = d.total[key] ?? (!showParts ? d.base[key] : undefined)
        return (
          <div key={key}>
            {statNames[key]}　{value && showStat(key, value)}
            {showParts && (
              <span className="tip-math">
                {value && ' ('}
                {parts.map(([source, label], i) => (
                  <span
                    key={source}
                    data-source={source}
                    aria-label={label + ' ' + showStat(key, d[source][key])}
                  >
                    {i === 0 && value && source === 'base'
                      ? d[source][key] + (percent.has(key) ? '%' : '')
                      : showStat(key, d[source][key])}
                  </span>
                ))}
                {value && ')'}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Upgrades({ detail: d }: { detail: GearDetail }) {
  const flames = Object.keys(statNames).filter((key) => nonzero(d.add[key]))
  const scrolls = [d.scrollUpgrade, d.scrollResilienceCount, d.scrollUpgradableCount].some(nonzero)
  const hammer = ['1', 'true', '적용'].includes(d.goldenHammerFlag)
  const special = ['1', 'true', '사용'].includes(d.starforceScrollFlag)
  if (!nonzero(d.starforce) && !scrolls && !flames.length && !hammer) return null
  return (
    <div className="tip-upgrades">
      {nonzero(d.starforce) && (
        <div>
          <b data-source="starforceOption">★</b> {special ? '놀라운 장비강화' : '스타포스'} : {d.starforce}
          성
        </div>
      )}
      {(scrolls || hammer) && (
        <div>
          <b data-source="etc">▤</b> 주문서{d.scrollUpgrade && ' : ' + d.scrollUpgrade + '회'}
          {d.scrollUpgradableCount && (
            <span>
              {' '}
              (잔여 {d.scrollUpgradableCount}회
              {d.scrollResilienceCount && ', 복구 가능 ' + d.scrollResilienceCount + '회'})
            </span>
          )}
          {!d.scrollUpgradableCount && nonzero(d.scrollResilienceCount) && (
            <span> · 복구 가능 {d.scrollResilienceCount}회</span>
          )}
          {hammer && <span className="tip-hammer"> · 황금 망치 적용</span>}
        </div>
      )}
      {!!flames.length && (
        <div>
          <b data-source="add">◆</b> 추가옵션
          <div className="tip-flames">
            {flames.map((key) => (
              <span key={key}>
                {statNames[key]} {showStat(key, d.add[key])}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const gradeLetters: Record<string, string> = { 레어: 'R', 에픽: 'E', 유니크: 'U', 레전드리: 'L' }
function Potential({
  title,
  grade,
  lines,
  flag,
}: {
  title: string
  grade: string
  lines: string[]
  flag: string
}) {
  const sealed = flag === 'true' || flag === '1'
  if (!grade && !lines.length && !sealed) return null
  return (
    <div className="tip-section tip-potential" data-tier={grade}>
      <b>
        {gradeLetters[grade] && <i aria-hidden>{gradeLetters[grade]}</i>}
        {title}
        {grade && ' : ' + grade}
      </b>
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
      {sealed && <div>봉인</div>}
    </div>
  )
}

// Only the achieved stars are reported. An item's individual upgrade cap is not in the API.
function Stars({ count }: { count: number }) {
  if (!Number.isInteger(count) || count < 1 || count > 30) return null
  return (
    <div className="tip-stars" aria-hidden>
      {[0, 15]
        .filter((offset) => offset < count)
        .map((offset) => (
          <div key={offset}>
            {[0, 5, 10]
              .filter((n) => n < count - offset)
              .map((n) => (
                <span key={n}>{'★'.repeat(Math.min(5, count - offset - n))}</span>
              ))}
          </div>
        ))}
    </div>
  )
}

export function GearTooltip({ item, equipped = true }: { item: Gear; equipped?: boolean }) {
  const d = item.detail
  const fallback = Object.entries(item.fields).filter(([, v]) => v && v !== '0')
  return (
    <div className="gear-tip">
      <Stars count={Number(d?.starforce ?? item.fields['스타포스'])} />
      <div className="tip-title">
        {item.name}
        {d && nonzero(d.scrollUpgrade) && ' (+' + d.scrollUpgrade + ')'}
      </div>
      {d?.cuttableCount && <div className="tip-cuttable">가위 사용 가능 횟수 : {d.cuttableCount}회</div>}
      <div className="tip-section tip-identity">
        {equipped && (
          <div className="tip-icon">
            <EquippedImage item={item} />
          </div>
        )}
        <div>
          <b>{equipped ? '장착 중인 장비' : '장비 장부'}</b>
          <div className="tip-parts">
            {[...new Set([item.slot, d?.part].filter(Boolean))].map((slot) => (
              <span key={slot}>{slot}</span>
            ))}
          </div>
        </div>
      </div>
      {d && nonzero(d.level) && (
        <div className="tip-level">
          요구 레벨{' '}
          <span>
            Lv. {d.level}
            {nonzero(d.levelIncrease) && ' (+' + d.levelIncrease + ')'}
          </span>
        </div>
      )}
      {d ? (
        <>
          <Stats detail={d} />
          <Upgrades detail={d} />
          <Potential title="잠재능력" grade={d.potentialGrade} lines={d.potential} flag={d.potentialFlag} />
          <Potential
            title="에디셔널 잠재능력"
            grade={d.additionalPotentialGrade}
            lines={d.additionalPotential}
            flag={d.additionalPotentialFlag}
          />
          {item.fields['소울'] && (
            <div className="tip-section tip-soul">
              <b>소울</b>
              <div>{item.fields['소울']}</div>
            </div>
          )}
        </>
      ) : (
        !!fallback.length && (
          <div className="tip-section">
            {fallback.map(([key, v]) => (
              <div key={key}>
                {key} : {optionText(key, v)}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}
