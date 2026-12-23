import { useMemo, useState } from 'react'
import { Save, Wallet, Copy } from 'lucide-react'
import { AmountField, type PageProps } from '../../components/shared'
import { uid, type Scenario } from '../../domain/model'
import { calculate } from '../../domain/ledger'
import { formatAmount, parseAmount } from '../../domain/money'
import { simulate, weeksText } from './math'
import { Chart } from './Chart'
import { tone } from './Summary'

type Draft = Omit<Scenario, 'id' | 'weeks'> & { weeks: string; id?: string; original?: Scenario }
type Side = 'A' | 'B'

function initial(record?: Scenario): Draft {
  return record
    ? { ...record, weeks: String(record.weeks), original: record }
    : { name: '', investment: '', weekly: '', maintenance: '', resale: '', balance: '', weeks: '' }
}

function parse(d: Draft) {
  if (!/^\d{1,4}$/.test(d.weeks) || +d.weeks < 1 || +d.weeks > 5200)
    throw new Error('이용 기간은 1~5,200주 사이의 정수로 입력하세요.')
  const fields = {
    investment: parseAmount(d.investment),
    weekly: parseAmount(d.weekly),
    maintenance: parseAmount(d.maintenance),
    resale: parseAmount(d.resale),
    balance: parseAmount(d.balance),
    weeks: Number(d.weeks),
  }
  const result = simulate({
    cost: BigInt(fields.investment),
    balance: BigInt(fields.balance),
    weeks: fields.weeks,
    additional: BigInt(fields.weekly),
    maintenance: BigInt(fields.maintenance),
    disposal: BigInt(fields.resale),
  })
  return { fields, result }
}

function preview(d: Draft) {
  try {
    return parse(d).result
  } catch {
    return null
  }
}

export function Scenarios({ data, save }: PageProps) {
  const [forms, setForms] = useState(() => ({
    A: initial(data.scenarios[0]),
    B: initial(data.scenarios[1]),
  }))
  const [error, setError] = useState<Partial<Record<Side, string>>>({})
  const [busy, setBusy] = useState(false)
  const format = (n: bigint, signed = false) =>
    (signed && n > 0n ? '+' : '') + formatAmount(n, data.settings.unit)
  const results = { A: preview(forms.A), B: preview(forms.B) }
  const sides: Side[] = ['A', 'B']
  const balance = useMemo(() => calculate(data).balance, [data])
  function unchanged(draft: Draft) {
    if (!draft.id) return true
    const current = data.scenarios.find((s) => s.id === draft.id)
    return (
      !!current &&
      Object.entries(current).every(([field, value]) => value === draft.original?.[field as keyof Scenario])
    )
  }
  function update(side: Side, draft: Draft) {
    setError((old) => ({ ...old, [side]: '' }))
    setForms((old) => ({ ...old, [side]: draft }))
  }
  async function commit(side: Side) {
    if (busy) return
    setBusy(true)
    try {
      const draft = forms[side]
      if (!unchanged(draft))
        throw new Error('다른 탭에서 변경된 시나리오입니다. 저장 목록에서 다시 선택하세요.')
      const name = draft.name.trim()
      if (!name) throw new Error('저장할 시나리오의 이름을 입력하세요.')
      const { fields } = parse(draft)
      const entry = { ...fields, name, id: draft.id ?? uid() }
      const scenarios = draft.id
        ? data.scenarios.map((s) => (s.id === draft.id ? entry : s))
        : [...data.scenarios, entry]
      if (await save({ ...data, scenarios }, '시나리오를 저장했습니다.')) update(side, initial(entry))
    } catch (err) {
      setError((old) => ({ ...old, [side]: err instanceof Error ? err.message : '입력을 확인하세요.' }))
    } finally {
      setBusy(false)
    }
  }
  async function remove(side: Side) {
    const id = forms[side].id
    if (!unchanged(forms[side])) {
      setError((old) => ({
        ...old,
        [side]: '다른 탭에서 변경된 시나리오입니다. 저장 목록에서 다시 선택하세요.',
      }))
      return
    }
    if (!id || !confirm('저장된 시나리오를 삭제할까요?')) return
    if (
      await save(
        { ...data, scenarios: data.scenarios.filter((s) => s.id !== id) },
        '시나리오를 삭제했습니다.',
      )
    )
      update(side, initial())
  }
  const metrics = [
    ['liquid', '투자 후 유동 메소'],
    ['weekly', '유지비 차감 후 매주 증가분'],
    ['earnings', '누적 추가 순수익'],
    ['payback', '단순 회수기간'],
    ['withoutSale', '종료 시 순효과 · 미처분'],
    ['withSale', '종료 시 순효과 · 처분 포함'],
  ] as const
  return (
    <div className="stack ml-insights">
      <p className="muted ml-note">
        사용자가 입력한 가정으로 계산한 결과입니다. 기존 수익을 제외하고, 투자로 늘어나는 수익만 입력하세요.
        모든 금액의 단위는 메소입니다.
      </p>
      <div className="grid2 ml-charts">
        {sides.map((side) => {
          const draft = forms[side]
          const other = side === 'A' ? 'B' : 'A'
          const change = (field: keyof Draft) => (value: string) =>
            update(side, { ...draft, [field]: value })
          const result = results[side]
          return (
            <form
              className="panel stack"
              key={side}
              aria-label={'시나리오 ' + side}
              onSubmit={(e) => {
                e.preventDefault()
                void commit(side)
              }}
            >
              <div className="between">
                <h3>시나리오 {side}</h3>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      Object.values(draft).some(Boolean) &&
                      !confirm('현재 입력을 다른 시나리오의 사본으로 교체할까요? 저장한 원본은 유지됩니다.')
                    )
                      return
                    update(side, { ...forms[other], id: undefined, original: undefined, name: '' })
                  }}
                >
                  <Copy size={15} />
                  {other} 값 가져오기
                </button>
              </div>
              <label>
                저장한 시나리오
                <select
                  value={draft.id ?? ''}
                  onChange={(e) =>
                    update(side, initial(data.scenarios.find((s) => s.id === e.target.value)))
                  }
                >
                  <option value="">새 시나리오</option>
                  {data.scenarios.map((s) => (
                    <option key={s.id} disabled={s.id === forms[other].id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                이름
                <input
                  maxLength={40}
                  required
                  value={draft.name}
                  onChange={(e) => change('name')(e.target.value)}
                  placeholder="저장할 이름"
                />
              </label>
              <div className="form-grid">
                <AmountField
                  label="투자 예정 메소"
                  value={draft.investment}
                  onChange={change('investment')}
                />
                <AmountField label="보유 메소" value={draft.balance} onChange={change('balance')} />
                <AmountField label="추가 주간 순수익" value={draft.weekly} onChange={change('weekly')} />
                <AmountField
                  label="별도 주간 유지비"
                  value={draft.maintenance}
                  onChange={change('maintenance')}
                />
                <AmountField label="예상 순처분가" value={draft.resale} onChange={change('resale')} />
                <label>
                  이용 기간 (주)
                  <input
                    type="number"
                    min="1"
                    max="5200"
                    step="1"
                    required
                    value={draft.weeks}
                    onChange={(e) => change('weeks')(e.target.value)}
                  />
                </label>
              </div>
              <div>
                <button
                  type="button"
                  disabled={balance < 0n || balance.toString().length > 30}
                  onClick={() => change('balance')(balance.toString())}
                >
                  <Wallet size={16} /> 장부 잔액 사용 · {format(balance)}
                </button>
              </div>
              {result && (
                <div className="ml-result">
                  <span>처분 포함 순효과</span>
                  <strong className={tone(result.withSale)}>{format(result.withSale, true)}</strong>
                </div>
              )}
              {result && result.liquid < 0n && (
                <p className="negative">보유 메소가 {format(-result.liquid)} 부족합니다.</p>
              )}
              {error[side] && (
                <p role="alert" className="error">
                  {error[side]}
                </p>
              )}
              <div className="actions">
                {draft.id && (
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    onClick={() => void remove(side)}
                  >
                    삭제
                  </button>
                )}
                <button type="button" onClick={() => update(side, initial())}>
                  비우기
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  <Save size={16} />
                  {side} {draft.id ? '변경 저장' : '저장'}
                </button>
              </div>
            </form>
          )
        })}
      </div>
      <section className="panel stack">
        <h3>시나리오 비교</h3>
        {(!results.A || !results.B) && (
          <p className="muted">
            금액과 기간을 모두 입력하면 즉시 계산합니다. 별도 유지비나 처분가가 없으면 0을 입력하세요.
          </p>
        )}
        {results.A && results.B && forms.A.weeks !== forms.B.weeks && (
          <p className="ml-warning">
            이용 기간이 서로 다릅니다. 같은 기간으로 맞추면 순효과를 직접 비교할 수 있습니다.
          </p>
        )}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>지표</th>
                {sides.map((side) => (
                  <th key={side} className="num">
                    {side} {forms[side].name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map(([key, label]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  {sides.map((side) => {
                    const result = results[side]
                    const n = result?.[key] ?? null
                    return (
                      <td key={side} className={'num ' + (key === 'payback' ? '' : tone(n))}>
                        {!result ? '—' : key === 'payback' ? weeksText(n) : format(n!, key !== 'liquid')}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          누적 추가 순수익 = (추가 주간 순수익 − 별도 주간 유지비) × 이용 주수. 여기서 투자금을 빼면 미처분
          순효과이고, 처분 시에는 순처분가를 더합니다.
        </p>
        <p className="muted">
          회수기간은 투자금을 주간 증가분으로 나눈 뒤 주 단위로 올림합니다. 증가분이 계속 유지된다는
          가정이며 처분 이후 수익과 실제 이익은 보장되지 않습니다.
        </p>
      </section>
      {(results.A || results.B) && (
        <Chart
          title="종료 시 예상 순효과"
          labels={['미처분', '처분 포함']}
          data={sides.flatMap((side) => {
            const result = results[side]
            return result
              ? [{ name: '시나리오 ' + side, values: [result.withoutSale, result.withSale] }]
              : []
          })}
        />
      )}
    </div>
  )
}
