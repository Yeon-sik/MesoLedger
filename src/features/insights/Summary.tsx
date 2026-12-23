import { useMemo, useState, type ReactNode } from 'react'
import { subDays } from 'date-fns'
import { SlidersHorizontal, RotateCcw, CircleAlert, Calculator } from 'lucide-react'
import { txLabels, type Data, type TxType } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import type { PageProps } from '../../components/shared'
import { Chart } from './Chart'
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
      <div className="between">
        <button
          className="filter-trigger"
          aria-expanded={expanded}
          aria-controls="ledger-filters"
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={16} /> 조회 조건{filterCount ? ' ' + filterCount : ''}
        </button>
        <div className="row">
          {[7, 30].map((days) => (
            <button
              key={days}
              onClick={() =>
                setScope({
                  ...scope,
                  from: localDay(subDays(new Date(), days - 1)),
                  to: localDay(new Date()),
                })
              }
            >
              최근 {days}일
            </button>
          ))}
          <button onClick={() => setScope({})}>
            <RotateCcw size={14} /> 전체
          </button>
        </div>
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
      {!timeOnly && (scope.from || scope.to || scope.type) && (
        <p className="muted">
          잔액·보유 장비는 종료일 기준입니다. 거래 유형은 수입·지출 등 기간 합계에만 적용하며 플레이
          시간에는 적용하지 않습니다.
        </p>
      )}
    </section>
  )
  return { scope, filters, result, invalid, amount }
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
}: {
  label: string
  children: ReactNode
  note?: ReactNode
  color?: string
  featured?: boolean
}) {
  return (
    <div className={'panel ml-stat' + (featured ? ' ml-featured' : '')}>
      <span className="muted">{label}</span>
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
      <span>
        보유 장비 {count}개가 미평가 상태입니다. 추정 자산과 평가손익에는 가격을 입력한 장비만 포함합니다.
      </span>
    </div>
  )
}

export function Dashboard({ data, go, quick }: PageProps) {
  const { scope, filters, result, invalid, amount } = useSummary(data)
  const { ledger: l, activity7, activity30, timeMs, netIncome } = result
  const charts = useMemo(() => dashboardCharts(data, scope, result), [data, scope, result])
  if (invalid) return filters
  return (
    <div className="stack ml-insights">
      {filters}
      <div className="ml-metrics">
        <Metric label="보유 메소" featured note={`메이플포인트 ${amount(l.mp)} MP`}>
          {amount(l.balance)}
        </Metric>
        <Metric label="활동 순수익" color={tone(netIncome)} note="활동 수익 − 소비성 지출">
          {amount(netIncome, true)}
        </Metric>
        <Metric label="실현손익" color={tone(l.realized)} note="장비 매각·폐기 기준">
          {amount(l.realized, true)}
        </Metric>
        <Metric label="실제 현금 지출" note={`PC방 ${amount(l.pcbang)}원 포함`}>
          {amount(l.cash)}원
        </Metric>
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
        <Metric label="최근 7일 순수익" color={tone(activity7)}>
          {amount(activity7, true)}
        </Metric>
        <Metric label="최근 30일 순수익" color={tone(activity30)}>
          {amount(activity30, true)}
        </Metric>
        <Metric label="누적 플레이 시간">{duration(timeMs)}</Metric>
      </div>
      <Missing count={l.unvalued} />
      <p className="muted ml-note">
        별도 표기가 없는 금액은 메소입니다. 최근 순수익은 선택한 기간 안에서 종료일 또는 오늘을 기준으로
        계산합니다.
      </p>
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
  const analysis = useMemo(() => profitability(data, scope, result), [data, scope, result])
  const items = new Map(data.items.map((item) => [item.id, item.name]))
  const names = characterNames(data)
  const profit = netIncome + l.realized
  if (invalid) return filters
  return (
    <div className="stack ml-insights">
      {filters}
      <div className="ml-metrics">
        <Metric featured label="추정 자산 가치" note="보유 메소 + 평가한 장비">
          {assetEstimate === null ? '미평가' : amount(assetEstimate)}
        </Metric>
        <Metric label="총 확정손익" color={tone(profit)} note="활동 순수익 + 장비 실현손익">
          {amount(profit, true)}
        </Metric>
        <Metric label="순현금 지출" note={`PC방 ${amount(l.pcbang)}원 포함`}>
          {amount(l.cash)}원
        </Metric>
        <Metric
          label="시간당 활동 순수익"
          color={tone(hourlyIncome)}
          note={`플레이 ${duration(result.timeMs)}`}
        >
          {amount(hourlyIncome, true)}
        </Metric>
      </div>
      <Missing count={l.unvalued} />
      <p className="muted ml-note">
        원으로 표시한 현금을 제외한 금액은 모두 메소입니다. 시간당 금액은 종료한 세션 기준으로 소수점 이하를
        버립니다.
      </p>
      <div className="grid2 ml-charts">
        <Chart
          title="누적 수익과 투자 원가"
          data={[{ name: '선택 기간', values: [l.income, l.investment] }]}
          labels={['활동 수익', '장비 취득·강화']}
        />
        <Chart
          title="주간 보스 수익"
          caption="월요일 시작 · 거래가 있는 주"
          data={analysis.weekly}
          labels={['보스 수익']}
          kind="line"
        />
      </div>
      <section className="panel stack">
        <h3>전체 장비 투자 단순 회수기간</h3>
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
        <p className="muted">
          이 계산은 모든 거래 유형을 포함합니다. 선택 기간의 투자 원가와 {scope.from ? '선택한' : '최근'}{' '}
          {analysis.days.toString()}일 평균을 사용합니다. 주간 수익은 표시할 때만 소수점을 버리고, 회수
          주수는 올림합니다. 이 수익이 유지된다는 가정이며 장비 판매 후 수익 유지나 실제 이익을 보장하지
          않습니다.
        </p>
        <div>
          <button onClick={() => go('scenarios')}>
            <Calculator size={16} /> 특정 투자로 늘어난 수익 따로 계산
          </button>
        </div>
      </section>
      <Breakdown label="캐릭터" amount={amount} rows={analysis.chars} />
      <Breakdown label="계정" amount={amount} rows={analysis.accounts} />
      <section className="panel stack">
        <h3>보스 활동별 시간 효율</h3>
        <p className="muted">
          보스 수익과 보스 시간 기록에서 같은 카테고리명을 사용하세요. 카테고리별 총수익을 해당 플레이
          시간으로 나눕니다.
        </p>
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
