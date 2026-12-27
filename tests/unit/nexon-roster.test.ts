import { afterEach, expect, it, vi } from 'vitest'
import { emptyData, currencies } from '../../src/domain/model'
import { validate } from '../../src/domain/validation'
import { importRoster, initialDestinations, previewRoster } from '../../src/features/entries/rosterData'
import { saveAccount } from '../../src/features/entries/characterData'
import { connectNexon, disconnectNexon } from '../../src/providers/nexon'
import { parseRoster, requestRoster } from '../../src/providers/nexonRoster'

const key = 'live_' + 'test-key'.repeat(8)
const signal = () => new AbortController().signal
const hero = {
  ocid: 'private-ocid',
  character_name: '단풍봄',
  character_class: '비숍',
  world_name: '스카니아',
  character_level: 280,
}
const payload = {
  account_list: [
    {
      account_id: 'private-account',
      character_list: [
        { ...hero, character_name: '단풍가을', character_level: 252 },
        hero,
        { ...hero, character_class: '' },
        { ...hero, character_level: -1 },
      ],
    },
    {
      account_id: 'second-private',
      character_list: [
        { ...hero, character_name: '단풍여름' },
        { ...hero, world_name: '루나' },
      ],
    },
  ],
}

afterEach(() => {
  disconnectNexon()
  vi.unstubAllGlobals()
})

it('본인 목록은 요청할 때만 불러오며 유효한 네 필드와 이번 응답의 계정 순번만 남긴다', async () => {
  const request = vi.fn(async (url: URL, init: RequestInit) => {
    expect(init.headers).toEqual({ 'x-nxopen-api-key': key })
    expect(init.cache).toBe('no-store')
    if (url.pathname.endsWith('/notice')) return Response.json({ notice: [] })
    expect(url.href).toBe('https://open.api.nexon.com/maplestory/v1/character/list')
    return Response.json(payload)
  })
  vi.stubGlobal('fetch', request)
  await expect(requestRoster(signal())).rejects.toThrow('먼저 연결')
  expect(request).not.toHaveBeenCalled()
  await connectNexon(key, signal())
  expect(request).toHaveBeenCalledTimes(1)
  const result = await requestRoster(signal())
  expect(request).toHaveBeenCalledTimes(2)
  expect(result.invalid).toBe(2)
  expect(result.characters.map((c) => c.group)).toEqual([1, 1, 2, 2])
  expect(result.characters[1]).toEqual({
    name: '단풍봄',
    job: '비숍',
    world: '스카니아',
    level: 280,
    group: 1,
  })
  expect(JSON.stringify(result)).not.toMatch(/ocid|account_id|private|live_/)
  disconnectNexon()
  await expect(requestRoster(signal())).rejects.toThrow('먼저 연결')
})

it('빈 계정과 형식 오류를 구별하고 민감한 응답은 오류에 표시하지 않는다', () => {
  for (const account_list of [[], [{ character_list: [] }]])
    expect(parseRoster({ account_list })).toEqual({ characters: [], invalid: 0 })
  for (const raw of [
    null,
    { account_list: key },
    { account_list: [{ character_list: [{ character_name: key }] }] },
  ]) {
    expect(() => parseRoster(raw)).toThrow(/캐릭터/)
    expect(() => parseRoster(raw)).not.toThrow(key)
  }
})

it('여러 계정에서 선택한 캐릭터와 지갑만 한 장부에 추가하고 별칭과 분류를 보존한다', () => {
  const data = saveAccount(emptyData(), '기존 장부')
  const preview = previewRoster(data, parseRoster(payload).characters)
  const targets = initialDestinations(data, preview)
  expect(targets[1].accountId).toBe('')
  targets[1].accountId = data.accounts[0].id
  targets[2].alias = '  보스용  '
  const [first, , second] = preview.rows
  const saved = validate(
    importRoster(data, [first.character, second.character], targets, {
      [first.key]: '본캐',
      [second.key]: '주보캐',
    }),
  )
  expect(saved.accounts.map((a) => a.name)).toEqual(['기존 장부', '보스용'])
  expect(saved.characters.map((c) => [c.name, c.role, c.accountId])).toEqual([
    ['단풍봄', '본캐', saved.accounts[0].id],
    ['단풍여름', '주보캐', saved.accounts[1].id],
  ])
  for (const c of saved.characters)
    expect(saved.wallets.filter((w) => w.characterId === c.id).map((w) => w.currency)).toEqual(currencies)
  expect(JSON.stringify(saved)).not.toMatch(/ocid|account_id|private|단풍가을|live_/)
  expect(data.characters).toHaveLength(0)
  expect(data.accounts).toHaveLength(1)
  const one = importRoster(data, [second.character], targets, {})
  expect(one.accounts.map((a) => a.name)).toEqual(['기존 장부', '보스용'])
  expect(one.characters[0].role).toBe('부캐')
})

it('응답 순서가 바뀌어도 기존 캐릭터가 한 계정에만 일치할 때 장부 계정을 제안한다', () => {
  const rows = parseRoster(payload).characters
  const saved = importRoster(
    emptyData(),
    rows,
    {
      1: { accountId: '', alias: '첫째' },
      2: { accountId: '', alias: '둘째' },
    },
    {},
  )
  const reversed = rows.map((c) => ({ ...c, group: 3 - c.group }))
  const targets = initialDestinations(saved, previewRoster(saved, reversed))
  expect(targets[1].accountId).toBe(saved.accounts[1].id)
  expect(targets[2].accountId).toBe(saved.accounts[0].id)

  const split = rows.map((c, index) => ({ ...c, group: index === 0 ? 3 : c.group }))
  const ambiguous = initialDestinations(saved, previewRoster(saved, split))
  expect(ambiguous[1].accountId).toBe('')
  expect(ambiguous[3].accountId).toBe('')
  expect(ambiguous[2].accountId).toBe(saved.accounts[1].id)
  const merged = rows.map((c) => ({ ...c, group: 1 }))
  expect(initialDestinations(saved, previewRoster(saved, merged))[1].accountId).toBe('')
})

it('보관 캐릭터와 응답 중복을 월드·닉네임으로 걸러내고 저장할 때도 재검사한다', () => {
  const data = emptyData()
  const c = { group: 1, name: 'Maple', level: 231, job: '비숍', world: '루나' }
  const targets = { 1: { accountId: '', alias: '주계정' } }
  const saved = importRoster(data, [c], targets, {})
  saved.characters[0].archived = true
  const dupe = { ...c, name: ' MAPLE ', group: 2 }
  const preview = previewRoster(saved, [c, dupe, { ...c, world: '스카니아' }])
  expect(preview.duplicates).toBe(1)
  expect(preview.rows.map((r) => r.existing?.archived)).toEqual([true, undefined])
  expect(() => importRoster(saved, [dupe], { 2: { accountId: '', alias: '다른 계정' } }, {})).toThrow(
    '이미 등록',
  )
  expect(() => importRoster(data, [c, c], targets, {})).toThrow('이미 등록')
  expect(saved.characters).toHaveLength(1)
  expect(saved.characters[0].archived).toBe(true)
})

it('계정 충돌·잘못된 선택·데모에서는 일부만 추가하거나 기존 기록을 변경하지 않는다', () => {
  const data = saveAccount(emptyData(), '기본')
  const rows = parseRoster(payload).characters
  const before = JSON.stringify(data)
  const target = { accountId: data.accounts[0].id, alias: '' }
  const alias = { accountId: '', alias: '새 장부' }
  expect(() => importRoster(data, rows, { 1: target, 2: target }, {})).toThrow('서로 다른')
  expect(() => importRoster(data, rows, { 1: alias, 2: alias }, {})).toThrow('이미 등록한 계정')
  expect(() => importRoster(data, rows, { 1: alias, 2: { ...alias, accountId: 'gone' } }, {})).toThrow(
    '다시 선택',
  )
  expect(() => importRoster(data, [], {}, {})).toThrow('선택')
  expect(() => importRoster({ ...data, profile: { ...data.profile, demo: true } }, rows, {}, {})).toThrow(
    '내 장부',
  )
  expect(JSON.stringify(data)).toBe(before)
})
