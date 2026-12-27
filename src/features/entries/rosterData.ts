import { now, uid, type Character, type Data } from '../../domain/model'
import type { RosterCharacter } from '../../providers/nexonRoster'
import { appendCharacters, saveAccount } from './characterData'

export type Destination = { accountId: string; alias: string; suggestedId?: string }
export type Role = Character['role']

function identity({ world, name }: Pick<Character, 'world' | 'name'>) {
  return JSON.stringify([world, name].map((value) => value.trim().normalize('NFC').toLowerCase()))
}

export function previewRoster(data: Data, characters: RosterCharacter[]) {
  const known = new Map(data.characters.map((c) => [identity(c), c]))
  const unique = new Map<string, RosterCharacter>()
  for (const c of characters) {
    const key = identity(c)
    if (!unique.has(key)) unique.set(key, c)
  }
  const rows = Array.from(unique, ([key, character]) => ({
    key,
    character,
    existing: known.get(key),
  })).sort((a, b) => a.character.group - b.character.group || b.character.level - a.character.level)
  const groups = Array.from(new Set(rows.map((r) => r.character.group)))
  return { rows, groups, duplicates: characters.length - rows.length }
}
export type RosterPreview = ReturnType<typeof previewRoster>
export type RosterRow = RosterPreview['rows'][number]

export function initialDestinations(data: Data, { groups, rows }: RosterPreview) {
  // Response order can change. Only suggest an account for a one-to-one character match.
  const groupByKey = new Map(rows.map((row) => [row.key, row.character.group]))
  const matches = new Map(groups.map((group) => [group, new Set<string>()]))
  for (const c of data.characters) {
    const group = groupByKey.get(identity(c))
    if (group !== undefined) matches.get(group)!.add(c.accountId)
  }
  const taken = new Set(data.accounts.map((a) => a.name))
  const targets: Record<number, Destination> = {}
  for (const [group, candidates] of matches) {
    const [candidate] = candidates
    const unambiguous =
      candidates.size === 1 && !groups.some((g) => g !== group && matches.get(g)!.has(candidate))
    const accountId = unambiguous ? candidate : ''
    let next = group
    let alias = groups.length === 1 ? '내 계정' : '메이플 계정 ' + next++
    while (taken.has(alias)) alias = '메이플 계정 ' + next++
    taken.add(alias)
    targets[group] = { alias, accountId, suggestedId: accountId }
  }
  return targets
}

// Build one candidate book for the existing atomic save. Unselected groups create no records.
export function importRoster(
  data: Data,
  selected: RosterCharacter[],
  destinations: Record<number, Destination>,
  roles: Record<string, Role>,
): Data {
  if (data.profile.demo) throw Error('내 장부에서 캐릭터를 등록하세요.')
  const known = new Set(data.characters.map(identity))
  const accounts = new Map<number, string>()
  const additions: Character[] = []
  const createdAt = now()
  let next = data
  for (const c of selected) {
    const key = identity(c)
    if (known.has(key)) throw Error('같은 월드와 닉네임의 캐릭터가 이미 등록되어 있습니다.')
    known.add(key)
    let accountId = accounts.get(c.group)
    if (!accountId) {
      const target = destinations[c.group]
      if (!target) throw Error('등록할 장부 계정을 선택하세요.')
      accountId = target.accountId
      if (accountId) {
        if (!data.accounts.some((a) => a.id === accountId)) throw Error('장부 계정을 다시 선택하세요.')
        if ([...accounts.values()].includes(accountId))
          throw Error('메이플 계정마다 서로 다른 장부 계정을 선택하세요.')
      } else {
        const alias = target.alias.trim()
        if (!alias || alias.length > 40) throw Error('새 계정 이름을 1~40자로 입력하세요.')
        next = saveAccount(next, alias)
        accountId = next.accounts.at(-1)!.id
      }
      accounts.set(c.group, accountId)
    }
    additions.push({
      id: uid(),
      accountId,
      createdAt,
      archived: false,
      memo: '',
      name: c.name,
      world: c.world,
      job: c.job,
      level: c.level,
      role: roles[key] ?? '부캐',
    })
  }
  return appendCharacters(next, additions)
}
