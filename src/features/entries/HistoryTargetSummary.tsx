import type { Character } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import { kstTime } from '../../providers/privateHistory'
import type { HistoryTarget, HoldingPeriod } from './historyPeriod'

export function periodLabel(period: HoldingPeriod) {
  const reason = { itemTransfer: '이전', sale: '판매', discard: '폐기' }
  const end = period.end && period.endedBy ? kstTime(period.end) + ' ' + reason[period.endedBy] : '현재'
  return kstTime(period.start) + ' ~ ' + end
}

export function HistoryTargetSummary({
  target,
  character,
}: {
  target: HistoryTarget
  character: Character
}) {
  const { asset, period } = target
  return (
    <section className="item-match" aria-label="대조할 장비">
      <div className="between">
        <h3>{asset.item.name}</h3>
        <small>
          {asset.item.slot} · {character.name} · {character.world}
        </small>
      </div>
      <dl>
        <div>
          <dt>구매가</dt>
          <dd>{formatAmount(asset.purchase.amount, 'compact')} 메소</dd>
        </div>
        {asset.purchase.occurredAt !== period.start && (
          <div>
            <dt>구매 일시</dt>
            <dd>{kstTime(asset.purchase.occurredAt)}</dd>
          </div>
        )}
        <div>
          <dt>보유 기간</dt>
          <dd>{periodLabel(period)}</dd>
        </div>
      </dl>
      <small>한국 시간 기준 · 강화 당시 보유한 동명 장비만 대조합니다.</small>
    </section>
  )
}
