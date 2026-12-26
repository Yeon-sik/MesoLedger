import { useMemo, useState, type ReactNode } from 'react'
import { SlidersHorizontal, CircleAlert, Calculator, ChevronDown } from 'lucide-react'
import { txLabels, type Data, type TxType } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import type { PageProps } from '../../components/shared'
import { Help } from '../../components/Help'
import { Chart } from './Chart'
import { PeriodChooser, WeekComparison } from './WeekComparison'
import { bossWeekStart } from './weeks'
import {
  characterNames,
  charactersIn,
  dashboardCharts,
  profitability,
  report,
  type Scope,
  type Performance,
} from './reports'
import { duration, hourly, localDay, weeksText } from './math'

function filterDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
}

export function useSummary(data: Data, timeOnly = false) {
  const [scope, setScope] = useState<Scope>({})
  const [expanded, setExpanded] = useState(() => !window.matchMedia('(max-width:700px)').matches)
  const filterCount = Object.values(scope).filter(Boolean).length
  const names = characterNames(data)
  const worlds = [...new Set(charactersIn(data, { accountId: scope.accountId }).map((c) => c.world))]
  const chars = charactersIn(data, { ...scope, characterId: undefined })
  const invalid = !!(scope.from && scope.from > (scope.to || localDay(new Date())))
  const result = useMemo(() => report(data, scope), [data, scope])
  const amount = (v: bigint | null, signed = false) =>
    v === null ? '—' : (signed && v > 0n ? '+' : '') + formatAmount(v, data.settings.unit)
  const filters = (
    <section className="panel ml-filter">
      <div className="between ml-filter-header">
        <div className="ml-title">
          <button
            className="filter-trigger"
            aria-expanded={expanded}
            aria-controls="ledger-filters"
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal size={16} /> 조회 조건{filterCount ? ' ' + filterCount : ''}
          </button>
          <Help label="조회 조건">
            주보 기준은 목요일부터 수요일까지입니다. 날짜는 기기 현지 시각을 따릅니다.
            {timeOnly
              ? ' 종료한 기록 중 조회 기간과 겹치는 시간만 합산합니다. PC방 지출은 결제일 기준입니다.'
              : ' 잔액·보유 장비는 종료일 기준입니다. 거래 유형은 기간 합계에만 적용하며 플레이 시간에는 적용하지 않습니다.'}
          </Help>
          {(scope.from || scope.to) && (
            <span className="muted" aria-live="polite">
              {scope.from || '처음'} ~ {scope.to || '끝'}
            </span>
          )}
        </div>
        <PeriodChooser scope={scope} setScope={setScope} />
      </div>
      <div id="ledger-filters" className="ml-fields" hidden={!expanded}>
        <label>
          계정
          <select
            value={scope.accountId ?? ''}
            onChange={(e) =>
              setScope({
                ...scope,
                accountId: e.target.value || undefined,
                world: undefined,
                characterId: undefined,
              })
            }
          >
            <option value="">모든 계정</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          월드
          <select
            value={scope.world ?? ''}
            onChange={(e) =>
              setScope({ ...scope, world: e.target.value || undefined, characterId: undefined })
            }
          >
            <option value="">모든 월드</option>
            {worlds.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </label>
        <label>
          캐릭터
          <select
            value={scope.characterId ?? ''}
            onChange={(e) => setScope({ ...scope, characterId: e.target.value || undefined })}
          >
            <option value="">모든 캐릭터</option>
            {chars.map((c) => (
              <option key={c.id} value={c.id}>
                {names.get(c.id)}
                {c.archived && ' · 보관'}
              </option>
            ))}
          </select>
        </label>
        {!timeOnly && (
          <label>
            거래 유형
            <select
              value={scope.type ?? ''}
              onChange={(e) => setScope({ ...scope, type: (e.target.value as TxType) || undefined })}
            >
              <option value="">모든 거래</option>
              {Object.entries(txLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          시작일
          <input
            type="date"
            min="0001-01-01"
            max={scope.to || '9999-12-31'}
            value={scope.from ?? ''}
            onChange={(e) => setScope({ ...scope, from: filterDate(e.target.value) })}
          />
        </label>
        <label>
          종료일
          <input
            type="date"
            min={scope.from || '0001-01-01'}
            max="9999-12-31"
            value={scope.to ?? ''}
            onChange={(e) => setScope({ ...scope, to: filterDate(e.target.value) })}
          />
        </label>
      </div>
      {invalid && (
        <p role="alert" className="error">
          시작일은 종료일보다 늦을 수 없습니다.
        </p>
      )}
      {!expanded && (scope.accountId || scope.world || scope.characterId || scope.type) && (
        <small className="muted">
          {[
            scope.characterId
              ? names.get(scope.characterId)
              : data.accounts.find((a) => a.id === scope.accountId)?.name,
            !scope.characterId && scope.world,
            scope.type && txLabels[scope.type],
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      )}
    </section>
  )
  return { scope, setScope, filters, result, invalid, amount }
}

export function tone(value: bigint | null) {
  return !value ? '' : value > 0n ? 'positive' : 'negative'
}

export function Metric({
  label,
  children,
  note,
  color,
  featured,
  help,
}: {
  label: string
  children: ReactNode
  note?: ReactNode
  color?: string
  featured?: boolean
  help?: ReactNode
}) {
  return (
    <div className={'panel ml-stat' + (featured ? ' ml-featured' : '')}>
      <div className="ml-title">
        <span className="muted">{label}</span>
        {help && <Help label={label}>{help}</Help>}
      </div>
      <strong className={color}>{children}</strong>
      {note !== undefined && <small className="muted">{note}</small>}
    </div>
  )
}

function Missing({ count }: { count: number }) {
  if (!count) return null
  return (
    <div className="ml-warning">
      <CircleAlert size={17} />
      <span>미평가 장비 {count}개 제외</span>
      <Help label="미평가 장비">추정 자산과 평가손익에는 가격을 입력한 보유 장비만 포함합니다.</Help>
    </div>
  )
}

export function Dashboard({ data, go, quick }: PageProps) {
  const { scope, setScope, filters, result, invalid, amount } = useSummary(data)
  const { ledger: l, activity7, activity30, timeMs, netIncome } = result
  const charts = useMemo(() => dashboardCharts(data, scope, result), [data, scope, result])
  if (invalid) return filters
  return (
    <div className="stack ml-insights">
      {filters}
      <div className="panel ml-account">
        <div className="ml-metrics ml-primary-metrics">
          <Metric label="보유 메소" featured note={`메이플포인트 ${amount(l.mp)} MP`}>
            {amount(l.balance)}
          </Metric>
          <Metric
            label="활동 순수익"
            color={tone(netIncome)}
            help="활동 수익에서 소비성 지출을 뺀 메소입니다."
          >
            {amount(netIncome, true)}
          </Metric>
          <Metric
            label="실현손익"
            color={tone(l.realized)}
            help="장비를 매각하거나 폐기했을 때 확정된 손익입니다."
          >
            {amount(l.realized, true)}
          </Metric>
          <Metric label="실제 현금 지출" note={`PC방 ${amount(l.pcbang)}원 포함`}>
            {amount(l.cash)}원
          </Metric>
        </div>
        <WeekComparison comparison={charts.comparison} scope={scope} setScope={setScope} amount={amount} />
        <div className="between ml-account-tools">
          <details className="ml-more">
            <summary>
              장비·메소·플레이 상세 <ChevronDown size={16} />
            </summary>
            <div className="ml-metrics ml-extra-metrics">
              <Metric label="누적 메소 유입">{amount(l.inflow)}</Metric>
              <Metric label="누적 메소 유출">{amount(l.outflow)}</Metric>
              <Metric label="장비 취득·강화 원가" note={`보유 원가 ${amount(l.heldCost)}`}>
                {amount(l.investment)}
              </Metric>
              <Metric
                label="장비 평가액"
                note={l.unvalued ? `미평가 ${l.unvalued}개 제외` : '입력한 처분가 기준'}
              >
                {l.valuation === null ? '미평가' : amount(l.valuation)}
              </Metric>
              <Metric label="미실현 평가손익" color={tone(l.unrealized)}>
                {l.unrealized === null ? '미평가' : amount(l.unrealized, true)}
              </Metric>
              <Metric
                label="최근 7일 순수익"
                color={tone(activity7)}
                help="조회 기간 안에서 종료일 또는 오늘까지 7일간의 활동 순수익입니다."
              >
                {amount(activity7, true)}
              </Metric>
              <Metric
                label="최근 30일 순수익"
                color={tone(activity30)}
                help="조회 기간 안에서 종료일 또는 오늘까지 30일간의 활동 순수익입니다."
              >
                {amount(activity30, true)}
              </Metric>
              <Metric label="누적 플레이 시간">{duration(timeMs)}</Metric>
            </div>
          </details>
          <Missing count={l.unvalued} />
        </div>
      </div>
      {!l.entries.length && (
        <div className="panel empty">
          <p>조회 조건에 맞는 거래가 없습니다.</p>
          <button
            className="primary"
            onClick={() => (data.characters.some((c) => !c.archived) ? quick() : go('characters'))}
          >
            {data.characters.some((c) => !c.archived) ? '거래 추가' : '캐릭터 등록'}
          </button>
        </div>
      )}
      {(l.entries.length > 0 || charts.changes.length > 0) && (
        <div className="grid2 ml-charts">
          <Chart
            title="월별 활동 수익과 소비"
            labels={['활동 수익', '소비성 지출']}
            data={charts.monthly}
            kind="line"
          />
          <Chart
            title="누적 자산 변화"
            caption="거래일 말 보유 메소 + 보유 장비 원가"
            labels={['장부 자산']}
            data={charts.changes}
            kind="line"
          />
          <Chart title="캐릭터별 메소 수익" labels={['활동 수익']} data={charts.byCharacter} />
          <Chart title="투자금 구성" labels={['투자 원가']} data={charts.investment} kind="pie" />
          <div className="wide">
            <Chart title="지출 카테고리 비교" labels={['사용 메소']} data={charts.categories} />
          </div>
        </div>
      )}
    </div>
  )
}

type Amount = ReturnType<typeof useSummary>['amount']

function Breakdown({
  label,
  rows,
  amount,
}: {
  label: string
  rows: (Performance & { id: string; name: string })[]
  amount: Amount
}) {
  return (
    <section className="panel stack">
      <h3>{label}별 손익</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{label}</th>
              {[
                '활동 수익',
                '소비',
                '장비 투자',
                '장비 실현손익',
                '총 확정손익',
                '현금 지출',
                '플레이',
                '활동 순수익/시간',
              ].map((h) => (
                <th className="num" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const profit = r.income - r.expenses + r.realized
              return (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  <td className="num">{amount(r.income)}</td>
                  <td className="num">{amount(r.expenses)}</td>
                  <td className="num">{amount(r.investment)}</td>
                  <td className={'num ' + tone(r.realized)}>{amount(r.realized, true)}</td>
                  <td className={'num ' + tone(profit)}>{amount(profit, true)}</td>
                  <td className="num">{amount(r.cash)}원</td>
                  <td className="num">{duration(r.ms)}</td>
                  <td className="num">{amount(hourly(r.income - r.expenses, r.ms), true)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="empty">해당하는 {label} 기록이 없습니다.</p>}
    </section>
  )
}

export function Analytics({ data, go }: PageProps) {
  const { scope, filters, result, invalid, amount } = useSummary(data)
  const { ledger: l, hourlyIncome, assetEstimate, netIncome } = result
  const [weekStartsOn, setWeekStartsOn] = useState<1 | 4>(bossWeekStart)
  const analysis = useMemo(
    () => profitability(data, scope, result, weekStartsOn),
    [data, scope, result, weekStartsOn],
  )
  const items = new Map(data.items.map((item) => [item.id, item.name]))
  const names = characterNames(data)
  const profit = netIncome + l.realized
  if (invalid) return filters
  return (
    <div className="stack ml-insights">
      {filters}
      <div className="ml-metrics">
        <Metric featured label="추정 자산 가치" help="보유 메소에 가격을 입력한 장비 평가액을 더합니다.">
          {assetEstimate === null ? '미평가' : amount(assetEstimate)}
        </Metric>
        <Metric label="총 확정손익" color={tone(profit)} help="활동 순수익과 장비 실현손익의 합계입니다.">
          {amount(profit, true)}
        </Metric>
        <Metric label="순현금 지출" note={`PC방 ${amount(l.pcbang)}원 포함`}>
          {amount(l.cash)}원
        </Metric>
        <Metric
          label="시간당 활동 순수익"
          help="활동 순수익을 종료한 세션의 플레이 시간으로 나누고 소수점 이하는 버립니다."
          color={tone(hourlyIncome)}
          note={`플레이 ${duration(result.timeMs)}`}
        >
          {amount(hourlyIncome, true)}
        </Metric>
      </div>
      <Missing count={l.unvalued} />
      <div className="grid2 ml-charts">
        <Chart
          title="누적 수익과 투자 원가"
          data={[{ name: '선택 기간', values: [l.income, l.investment] }]}
          labels={['활동 수익', '장비 취득·강화']}
        />
        <Chart
          title="주간 보스 수익"
          caption="조회 기간에 보스 수익이 있는 주만 표시합니다. 가로축은 각 주의 시작일입니다."
          controls={
            <div className="ml-switch" role="group" aria-label="주간 보스 수익 집계 기준">
              <button
                aria-pressed={weekStartsOn === bossWeekStart}
                onClick={() => setWeekStartsOn(bossWeekStart)}
              >
                목~수
              </button>
              <button aria-pressed={weekStartsOn === 1} onClick={() => setWeekStartsOn(1)}>
                월~일
              </button>
            </div>
          }
          data={analysis.weekly}
          labels={['보스 수익']}
          kind="line"
        />
      </div>
      <section className="panel stack">
        <div className="ml-title">
          <h3>전체 장비 투자 단순 회수기간</h3>
          <Help label="단순 회수기간">
            거래 유형과 관계없이 기간 내 투자 원가와 {scope.from ? '선택한' : '최근'}{' '}
            {analysis.days.toString()}일 평균을 사용합니다. 주간 수익은 표시할 때만 소수점을 버리고, 회수
            주수는 올림합니다. 현재 수익이 유지된다는 가정이며 실제 이익이나 매각 후 수익을 보장하지
            않습니다.
          </Help>
        </div>
        <div className="ml-formula">
          <span>
            투자 원가 <b>{amount(analysis.recoveryInvestment)}</b>
          </span>
          <span>÷</span>
          <span>
            주간 활동 순수익 <b>{amount(analysis.rate, true)}</b>
          </span>
          <span>=</span>
          <strong>{weeksText(analysis.recovery)}</strong>
        </div>
        <div>
          <button onClick={() => go('scenarios')}>
            <Calculator size={16} /> 특정 투자로 늘어난 수익 따로 계산
          </button>
        </div>
      </section>
      <Breakdown label="캐릭터" amount={amount} rows={analysis.chars} />
      <Breakdown label="계정" amount={amount} rows={analysis.accounts} />
      <section className="panel stack">
        <div className="ml-title">
          <h3>보스 활동별 시간 효율</h3>
          <Help label="보스 활동별 시간 효율">
            카테고리 이름이 같은 보스 수익과 플레이 기록을 묶어 시간당 수익을 계산합니다.
          </Help>
        </div>
        {analysis.boss.length === 0 ? (
          <p className="empty">보스 수익이나 플레이 시간을 기록하세요.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>카테고리</th>
                  <th className="num">수익</th>
                  <th className="num">시간</th>
                  <th className="num">시간당 수익</th>
                </tr>
              </thead>
              <tbody>
                {analysis.boss.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td className="num">{amount(row.income)}</td>
                    <td className="num">{duration(row.ms)}</td>
                    <td className="num">{amount(row.perHour)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel stack">
        <h3>장비별 손익 · 종료일 기준</h3>
        {l.items.length === 0 ? (
          <p className="empty">등록한 장비가 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>장비</th>
                  <th>소유·처분 캐릭터</th>
                  <th>상태</th>
                  <th className="num">누적 원가</th>
                  <th className="num">평가액</th>
                  <th className="num">평가손익</th>
                  <th className="num">실현손익</th>
                </tr>
              </thead>
              <tbody>
                {l.items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">{items.get(item.id)}</th>
                    <td>{names.get(item.characterId)}</td>
                    <td>{{ held: '보유', sold: '판매', discarded: '폐기' }[item.status]}</td>
                    <td className="num">{amount(item.cost)}</td>
                    <td className="num">
                      {item.status !== 'held' ? '—' : item.value === null ? '미평가' : amount(item.value)}
                    </td>
                    <td className={'num ' + tone(item.unrealized)}>{amount(item.unrealized, true)}</td>
                    <td className={'num ' + tone(item.realized)}>{amount(item.realized, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
