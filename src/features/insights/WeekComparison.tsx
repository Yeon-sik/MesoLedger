import { useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { subDays } from 'date-fns'
import { Help } from '../../components/Help'
import { localDay, type Span } from './math'
import type { dashboardCharts, Scope } from './reports'
import { bossWeek } from './weeks'

type Controls = { scope: Scope; setScope: (scope: Scope) => void }

function selected(scope: Scope, span: Span) {
  return scope.from === span.from && scope.to === span.to
}

export function PeriodChooser({ scope, setScope }: Controls) {
  const now = new Date()
  const today = localDay(now)
  const thisWeek = bossWeek(today)!
  const anchor = scope.to || today
  const prior = bossWeek(anchor, -1)
  const next = bossWeek(anchor, 1)
  const presets = [7, 30].map((days) => ({
    label: '최근 ' + days + '일',
    from: localDay(subDays(now, days - 1)),
    to: today,
  }))
  return (
    <div className="ml-period" role="group" aria-label="조회 기간">
      <div className="ml-week-step">
        <button
          aria-label="이전 주"
          title="이전 주"
          disabled={!prior}
          onClick={() => prior && setScope({ ...scope, ...prior })}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          aria-pressed={selected(scope, thisWeek)}
          title="이번 주 목요일부터 수요일까지"
          onClick={() => setScope({ ...scope, ...thisWeek })}
        >
          이번 주
        </button>
        <button
          aria-label="다음 주"
          title="다음 주"
          disabled={!next || next.from > thisWeek.from}
          onClick={() => next && setScope({ ...scope, ...next })}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      {presets.map(({ label, from, to }) => (
        <button
          key={label}
          aria-pressed={selected(scope, { from, to })}
          onClick={() => setScope({ ...scope, from, to })}
        >
          {label}
        </button>
      ))}
      <button aria-pressed={!Object.values(scope).some(Boolean)} onClick={() => setScope({})}>
        <RotateCcw size={14} /> 전체
      </button>
    </div>
  )
}

type Props = Controls & {
  comparison: ReturnType<typeof dashboardCharts>['comparison']
  amount: (value: bigint, signed?: boolean) => string
}

const activities = [
  ['boss', '보스'],
  ['hunt', '사냥'],
  ['all', '활동 전체'],
] as const

export function WeekComparison({ comparison, amount, scope, setScope }: Props) {
  const [activity, setActivity] = useState<(typeof activities)[number][0]>('boss')
  if (!comparison || (scope.type && scope.type !== 'boss' && scope.type !== 'hunt')) return null
  const { current, previous } = comparison
  const key = scope.type || activity
  const currentValue = current.totals[key]
  const previousValue = previous.totals[key]
  const peak = currentValue > previousValue ? currentValue : previousValue
  const delta = currentValue - previousValue
  return (
    <section className="ml-weekly" aria-label="주간 수익 비교">
      <div className="ml-weekly-options">
        <div className="ml-title">
          <h3>{scope.type === 'boss' ? '보스 ' : scope.type === 'hunt' ? '사냥 ' : ''}주간 수익</h3>
          <Help label="주간 수익">
            조회 종료일이 속한 주의 목요일부터 종료일 또는 오늘까지, 전주 같은 요일과 비교합니다. 활동
            전체는 보스·사냥·기타 메소 수입입니다. 막대를 누르면 해당 기간으로 조회합니다.
          </Help>
        </div>
        {!scope.type && (
          <div className="ml-switch" role="group" aria-label="주간 수익 종류">
            {activities.map(([id, label]) => (
              <button key={id} aria-pressed={key === id} onClick={() => setActivity(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="ml-week-bars">
        {[current, previous].map(({ from, to, totals }) => {
          const fraction = peak > 0n ? Number((totals[key] * 10000n) / peak) / 10000 : 0
          const dates = from.slice(5).replace('-', '.') + ' – ' + to.slice(5).replace('-', '.')
          return (
            <button
              key={from}
              aria-label={from + '부터 ' + to + '까지 ' + amount(totals[key]) + ' 메소 조회'}
              title={from + ' ~ ' + to + ' 조회'}
              aria-pressed={selected(scope, { from, to })}
              onClick={() => setScope({ ...scope, from, to })}
            >
              <span>{dates}</span>
              <span className="ml-track">
                <i style={{ transform: 'scaleX(' + fraction + ')' }} />
              </span>
              <b>{amount(totals[key])}</b>
            </button>
          )
        })}
      </div>
      <div className="ml-delta" aria-live="polite">
        <span>전주 동기 대비</span>
        <b className={delta > 0n ? 'positive' : delta < 0n ? 'negative' : ''}>{amount(delta, true)} 메소</b>
      </div>
    </section>
  )
}
