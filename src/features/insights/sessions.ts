import { parseISO } from 'date-fns'
import { now, uid, type Data, type PlaySession, type Transaction } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { localInput } from './math'

export type SessionInfo = Pick<PlaySession, 'characterId' | 'activity' | 'pcbang' | 'category'>

export function initialInfo(data: Data, players = data.characters): SessionInfo {
  const active = players.filter((c) => !c.archived)
  return {
    characterId: active.find((c) => c.id === data.settings.lastCharacterId)?.id ?? active[0]?.id ?? '',
    activity: '보스',
    pcbang: false,
    category: '',
  }
}

export function sessionTime(raw: string, previous?: string) {
  const canonical = raw.length === 16 ? raw + ':00' : raw
  if (previous && localInput(parseISO(previous)) === canonical) return previous
  const date = parseISO(raw)
  if (!Number.isFinite(+date) || localInput(date) !== canonical)
    throw new Error('유효한 날짜와 시간을 입력하세요.')
  if (+date > Date.now())
    throw new Error('실제 플레이한 시각을 입력하세요. 미래 시각은 기록할 수 없습니다.')
  return date.toISOString()
}

export function sessionData(
  data: Data,
  session: PlaySession,
  rawPayment: string,
  previous?: PlaySession,
): Data {
  const player = data.characters.find((c) => c.id === session.characterId)
  if (!player) throw new Error('캐릭터를 선택하세요.')
  const old = data.transactions.find((t) => t.id === previous?.transactionId)
  const amount = session.pcbang && rawPayment.trim() ? parseAmount(rawPayment) : '0'
  const payment: Transaction | undefined =
    amount === '0'
      ? undefined
      : {
          id: old?.id ?? uid(),
          type: 'pcbang',
          amount,
          currency: 'KRW',
          characterId: player.id,
          accountId: player.accountId,
          category: old?.category ?? 'PC방',
          description: old?.description ?? '플레이 시간 기록에서 등록',
          occurredAt: old && old.occurredAt !== previous?.start ? old.occurredAt : session.start,
          createdAt: old?.createdAt ?? now(),
          updatedAt: now(),
          ...(old?.relatedId ? { relatedId: old.relatedId } : {}),
        }
  const record: PlaySession = { ...session, category: session.category.trim(), transactionId: payment?.id }
  const sessions = previous
    ? data.sessions.map((s) => (s.id === previous.id ? record : s))
    : [...data.sessions, record]
  const transactions = old
    ? data.transactions.flatMap((t) => (t.id !== old.id ? [t] : payment ? [payment] : []))
    : payment
      ? [...data.transactions, payment]
      : data.transactions
  return { ...data, transactions, sessions, settings: { ...data.settings, lastCharacterId: player.id } }
}
