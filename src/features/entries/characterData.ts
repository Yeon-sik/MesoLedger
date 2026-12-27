import { format, parseISO } from 'date-fns'
import { calculate } from '../../domain/ledger'
import { makeWallets, now, uid, type Character, type Data, type GameAccount } from '../../domain/model'
import { field } from './controls'
import { filterRows, lookup } from './transactions'

export function saveAccount(data: Data, name: string, edit?: GameAccount): Data {
  if (!name) throw Error('계정 이름을 입력하세요.')
  if (data.accounts.some((a) => a.id !== edit?.id && a.name === name))
    throw Error('이미 등록한 계정 이름입니다.')
  const account = { name, id: edit?.id ?? uid() }
  return {
    ...data,
    accounts: edit
      ? data.accounts.map((a) => (a.id === edit.id ? account : a))
      : [...data.accounts, account],
  }
}

export function appendCharacters(data: Data, additions: Character[]): Data {
  if (!additions.length) throw Error('등록할 캐릭터를 선택하세요.')
  return {
    ...data,
    characters: [...data.characters, ...additions],
    wallets: [...data.wallets, ...additions.flatMap((c) => makeWallets(c.id))],
    settings: { ...data.settings, lastCharacterId: additions[0].id },
  }
}

export function saveCharacter(original: Data, form: FormData, edit?: Character): Data {
  // Build both records in memory. EntryForm persists them once all fields are valid.
  const data = form.has('alias') ? saveAccount(original, field(form, 'alias')) : original
  const accountId = form.has('alias') ? data.accounts.at(-1)?.id : field(form, 'account')
  if (!accountId || !data.accounts.some((a) => a.id === accountId)) throw Error('계정을 선택하세요.')
  if (edit && edit.accountId !== accountId && hasHistory(data, edit.id))
    throw Error('기록이 연결된 캐릭터는 소속 계정을 변경할 수 없습니다.')
  const character: Character = {
    id: edit?.id ?? uid(),
    createdAt: edit?.createdAt ?? now(),
    archived: edit?.archived ?? false,
    accountId,
    name: field(form, 'name'),
    world: field(form, 'world'),
    job: field(form, 'job'),
    level: field(form, 'level') ? Number(field(form, 'level')) : undefined,
    role: field(form, 'role') as Character['role'],
    memo: field(form, 'memo'),
  }
  if (!character.name || !character.world || !character.job) throw Error('닉네임, 월드, 직업을 입력하세요.')
  if (
    data.characters.some(
      (c) =>
        c.id !== edit?.id &&
        c.name === character.name &&
        c.world === character.world &&
        c.accountId === character.accountId,
    )
  ) {
    throw Error('같은 계정과 월드에 이미 등록한 닉네임입니다.')
  }
  if (!edit) return appendCharacters(data, [character])
  return {
    ...data,
    characters: data.characters.map((c) => (c.id === edit.id ? character : c)),
    settings: character.archived ? data.settings : { ...data.settings, lastCharacterId: character.id },
  }
}

export const hasHistory = (data: Data, id: string) =>
  data.transactions.some((t) => t.characterId === id || t.toCharacterId === id) ||
  data.sessions.some((s) => s.characterId === id)

export function removeCharacter(data: Data, id: string): Data {
  if (hasHistory(data, id))
    throw Error('기록이 연결된 캐릭터는 삭제할 수 없습니다. 보관 기능을 사용하세요.')
  return {
    ...data,
    characters: data.characters.filter((c) => c.id !== id),
    wallets: data.wallets.filter((w) => w.characterId !== id),
    settings:
      data.settings.lastCharacterId === id
        ? { ...data.settings, lastCharacterId: undefined }
        : data.settings,
  }
}

export function characterDetail(data: Data, characterId: string) {
  const ledger = calculate(data, { characterId })
  const months = new Map<string, bigint>()
  for (const entry of ledger.entries) {
    if (entry.currency !== 'MESO') continue
    const month = format(parseISO(entry.occurredAt), 'yyyy.MM')
    months.set(month, (months.get(month) ?? 0n) + entry.income)
  }
  const trend = [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, income]) => ({ name, values: [income] }))
  const playTime = data.sessions.reduce(
    (sum, session) =>
      session.characterId === characterId && session.end
        ? sum + Date.parse(session.end) - Date.parse(session.start)
        : sum,
    0,
  )
  const names = lookup(data)
  const rows = filterRows(data, names, {
    character: characterId,
    account: '',
    search: '',
    sort: 'recent',
    currency: '',
    from: '',
    to: '',
    type: '',
  })
  return { ledger, trend, rows, names, playTime, held: ledger.items.filter((i) => i.status === 'held') }
}
