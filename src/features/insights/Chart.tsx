import { useState, type ReactNode } from 'react'
import { Help } from '../../components/Help'
import {
  ResponsiveContainer,
  BarChart,
  LineChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
} from 'recharts'
import { clock } from './math'

export type Point = { name: string; values: bigint[] }

type ChartProps = {
  title: string
  labels: string[]
  data: Point[]
  kind?: 'line' | 'bar' | 'pie'
  unit?: '메소' | '원' | '시간'
  caption?: string
  controls?: ReactNode
}

const colors = ['var(--gold)', 'var(--purple)', 'var(--positive)', 'var(--negative)']

// Only graph coordinates are approximations. The tooltip and accessible data table retain exact integers.
function scaleFor(data: Point[], unit: ChartProps['unit']): [bigint, string] {
  if (unit === '시간') return [3_600_000n, '시간']
  const peak = data.reduce(
    (max, row) => row.values.reduce((m, n) => (n > m ? n : -n > m ? -n : m), max),
    0n,
  )
  const power = Math.floor((peak.toString().length - 1) / 4)
  const suffix = ['', '만', '억', '조', '경', '해'][power] ?? `10^${power * 4} `
  return [10n ** BigInt(power * 4), suffix + unit]
}

const tick = { fill: 'var(--muted)', fontSize: 11 }
const axis = { tick, tickLine: false, axisLine: false } as const

export function Chart({ title, labels, data, kind = 'bar', unit = '메소', caption, controls }: ChartProps) {
  const [hidden, setHidden] = useState<number[]>([])
  const [scale, axisUnit] = scaleFor(data, unit)
  const chartData = data.map(({ name, values }, i) => ({
    name,
    i,
    ...(kind === 'pie' ? { fill: colors[i % colors.length] } : {}),
    ...Object.fromEntries(
      values.map((v, n) => ['v' + n, Number(v / scale) + Number(v % scale) / Number(scale)]),
    ),
  }))
  const pie = kind === 'pie'
  const total = pie ? data.reduce((all, row) => all + row.values[0], 0n) : 0n
  function exact(value: bigint) {
    return unit === '시간'
      ? clock(Number(value)) + (value % 1000n ? '.' + String(value % 1000n).padStart(3, '0') : '')
      : value.toLocaleString('ko-KR') + ' ' + unit
  }
  const hasValues = data.some((row) => row.values.some((n) => n !== 0n))
  const tooltip = (
    <Tooltip
      cursor={{ fill: 'var(--line)', opacity: 0.35 }}
      content={({ active, payload }) => {
        const row = data[payload?.[0]?.payload?.i]
        if (!active || !row) return null
        return (
          <div className="ml-tooltip">
            <strong>{row.name}</strong>
            {row.values.map(
              (value, i) =>
                !hidden.includes(i) && (
                  <div key={i}>
                    {labels[i]} {exact(value)}
                  </div>
                ),
            )}
          </div>
        )
      }}
    />
  )
  const axes = (
    <>
      <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
      <XAxis
        {...axis}
        dataKey="name"
        minTickGap={15}
        tickMargin={10}
        tickFormatter={(value) => (value.length > 11 ? value.slice(0, 10) + '…' : value)}
      />
      <YAxis
        {...axis}
        width={53}
        tickFormatter={(v) =>
          Number(Number(v).toPrecision(3)).toLocaleString('ko-KR', { maximumFractionDigits: 6 })
        }
      />
      {tooltip}
    </>
  )
  return (
    <section className="panel ml-chart">
      <div className="between">
        <div className="ml-title">
          <h3>{title}</h3>
          {caption && <Help label={title}>{caption}</Help>}
        </div>
        {controls}
        <span className="muted">{axisUnit}</span>
      </div>
      {hasValues ? (
        <>
          <div className={pie ? 'ml-pie' : ''}>
            <div className="ml-plot">
              <ResponsiveContainer
                width="100%"
                height="100%"
                minWidth={0}
                initialDimension={{ width: 300, height: 200 }}
              >
                {pie ? (
                  <PieChart>
                    <Pie
                      data={chartData}
                      nameKey="name"
                      dataKey="v0"
                      innerRadius="63%"
                      outerRadius="90%"
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive={false}
                    />
                    {tooltip}
                  </PieChart>
                ) : kind === 'line' ? (
                  <LineChart data={chartData} margin={{ left: 0, top: 10, right: 18, bottom: 5 }}>
                    {axes}
                    {labels.map((label, i) => (
                      <Line
                        key={label}
                        hide={hidden.includes(i)}
                        type="linear"
                        dataKey={'v' + i}
                        stroke={colors[i]}
                        strokeWidth={2.5}
                        strokeDasharray={i === 1 ? '5 3' : undefined}
                        dot={data.length <= 24}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                ) : (
                  <BarChart data={chartData} margin={{ left: 0, top: 10, right: 12, bottom: 5 }}>
                    {axes}
                    {labels.map((label, i) => (
                      <Bar
                        key={label}
                        hide={hidden.includes(i)}
                        dataKey={'v' + i}
                        fill={colors[i]}
                        maxBarSize={40}
                        radius={[5, 5, 0, 0]}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
            <div className="ml-legend">
              {(pie ? data.map((row) => row.name) : labels).map((label, i) =>
                !pie && labels.length > 1 ? (
                  <button
                    key={i}
                    aria-pressed={!hidden.includes(i)}
                    disabled={!hidden.includes(i) && hidden.length === labels.length - 1}
                    onClick={() =>
                      setHidden((old) => (old.includes(i) ? old.filter((n) => n !== i) : [...old, i]))
                    }
                  >
                    <i style={{ background: colors[i % colors.length] }} />
                    {label}
                  </button>
                ) : (
                  <span key={i}>
                    <i style={{ background: colors[i % colors.length] }} />
                    {label}
                    {pie && total > 0n && (
                      <strong>{Number((data[i].values[0] * 1000n) / total) / 10}%</strong>
                    )}
                  </span>
                ),
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="empty">표시할 {unit} 기록이 없습니다.</p>
      )}
      {data.length > 0 && (
        <details className="ml-data">
          <summary>정확한 수치 보기</summary>
          <div className="table-wrap">
            <table aria-label={title}>
              <thead>
                <tr>
                  <th>구분</th>
                  {labels.map((v) => (
                    <th className="num" key={v}>
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">{row.name}</th>
                    {row.values.map((v, k) => (
                      <td className="num" key={k}>
                        {exact(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  )
}
