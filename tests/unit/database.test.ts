import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  exportBackup,
  exportCsv,
  load,
  MAX_BACKUP_BYTES,
  mergeBackup,
  parseBackup,
  parseBackupWithMetadata,
  readBackup,
  save,
  subscribe,
} from '../../src/database'
import { calculate } from '../../src/domain/ledger'
import { emptyData, SCHEMA_VERSION, uid } from '../../src/domain/model'
import { day, fixture, item, record, register, session } from './ledger-fixtures'

describe('백업 형식과 복구', () => {
  it('모든 필드와 큰 정수, 평가액, 열린 타이머를 JSON으로 왕복한다', async () => {
    const d = fixture()
    const gear = item(d)
    record(d, 'purchase', '9007199254740993', gear)
    d.valuations.push({ id: uid(), ...gear, amount: '0', valuedAt: day(2) })
    d.scenarios.push({
      id: uid(),
      name: '가',
      investment: '10',
      maintenance: '2',
      weekly: '7',
      resale: '4',
      balance: '110',
      weeks: 12,
    })
    session(d, day(2))
    const json = exportBackup(d)
    const info = parseBackupWithMetadata(json)
    expect(info.schemaVersion).toBe(SCHEMA_VERSION)
    expect(Date.parse(info.exportedAt)).toBeGreaterThan(0)
    expect(info.data).toEqual(d)
    const restored = await readBackup(new File([json], 'ledger.json'))
    expect(restored).toEqual(d)
    expect(calculate(restored)).toEqual(calculate(d))
  })

  it('구형 파일의 시나리오 배열을 생성하고, 현 버전 필드 누락은 거부한다', () => {
    const d = fixture()
    const raw = JSON.parse(exportBackup(d))
    delete raw.scenarios
    expect(() => parseBackup(JSON.stringify(raw))).toThrow(/scenarios/)
    raw.schemaVersion = 1
    expect(parseBackup(JSON.stringify(raw))).toEqual(d)
    expect(parseBackupWithMetadata(JSON.stringify(raw)).schemaVersion).toBe(1)
  })

  it('손상·타 형식·미래 버전·엄격한 스키마 위반을 거부한다', () => {
    const raw = JSON.parse(exportBackup(fixture()))
    expect(() => parseBackup('{')).toThrow(/손상/)
    expect(() => parseBackup('[]')).toThrow(/백업 파일/)
    expect(() => parseBackup(JSON.stringify({ ...raw, format: 'other' }))).toThrow(/백업 파일/)
    expect(() => parseBackup(JSON.stringify({ ...raw, schemaVersion: 99 }))).toThrow(/버전/)
    expect(() => parseBackup(JSON.stringify({ ...raw, exportedAt: '2025-02-30T00:00:00.000Z' }))).toThrow(
      /exportedAt/,
    )
    expect(() => parseBackup(JSON.stringify({ ...raw, unknownField: true }))).toThrow(/형식/)
    expect(() => parseBackup(JSON.stringify({ ...raw, transactions: Array(2100).fill({}) }))).toThrow(
      /transactions/,
    )
  })

  it('파일 크기를 읽기 전에 확인하고 UTF-8 바이트 기준으로도 제한한다', async () => {
    const text = vi.fn()
    const file = { size: MAX_BACKUP_BYTES + 1, text } as unknown as File
    await expect(readBackup(file)).rejects.toThrow(/32 MiB/)
    expect(text).not.toHaveBeenCalled()
    expect(() => parseBackup('억'.repeat(Math.ceil(MAX_BACKUP_BYTES / 3)))).toThrow(/32 MiB/)
  })

  it('테이블 간 중복 UUID 및 존재하지 않는 참조를 거부한다', () => {
    const d = fixture()
    const raw = JSON.parse(exportBackup(d))
    raw.wallets[0].id = raw.characters[0].id
    expect(() => parseBackup(JSON.stringify(raw))).toThrow(/중복/)
    raw.wallets[0].id = uid()
    raw.characters[0].accountId = uid()
    expect(() => parseBackup(JSON.stringify(raw))).toThrow(/계정/)
  })

  it('병합은 기존 설정을 보존하고 같은 기록은 건너뛰며 동일 ID 충돌은 거부한다', () => {
    const d = fixture()
    const incoming = structuredClone(d)
    incoming.settings.theme = 'light'
    record(incoming, 'boss', '50000')
    const merged = mergeBackup(d, incoming)
    expect(merged.settings.theme).toBe('dark')
    expect(merged.transactions).toHaveLength(1)
    expect(mergeBackup(merged, incoming)).toEqual(merged)
    incoming.characters[0].name = '수정된 이름'
    expect(() => mergeBackup(d, incoming)).toThrow(/ID/)
    expect(d.characters[0].name).toBe('유월')
    expect(d.transactions).toHaveLength(0)
  })

  it('두 장부 각각 유효해도 병합 후 타이머가 중복되거나 데모와 섞이면 거부한다', () => {
    const d = fixture()
    const incoming = fixture()
    incoming.accounts[0].name = '두 번째 계정'
    session(d, day(1))
    session(incoming, day(2))
    expect(() => mergeBackup(d, incoming)).toThrow(/겹칩니다/)
    incoming.profile.demo = true
    expect(() => mergeBackup(d, incoming)).toThrow(/데모/)
  })

  it('ID가 다르더라도 화면과 동일한 이름 중복 규칙을 적용한다', () => {
    const d = fixture()
    const second = fixture()
    expect(() => mergeBackup(d, second)).toThrow(/이름의 계정/)
    register(d, '유월', d.accounts[0].id)
    expect(() => exportBackup(d)).toThrow(/닉네임/)
    second.settings.categories.push('보스', '보스')
    expect(() => exportBackup(second)).toThrow(/카테고리/)
  })

  it('UTF-8 BOM, 큰 정수 보존, CSV 수식과 줄 및 따옴표 처리를 검증한다', () => {
    const d = fixture()
    d.characters[0].name = '＠수식'
    d.accounts[0].name = '   -123'
    const tx = record(d, 'boss', '9007199254740993', {
      category: '=1+2',
      description: '\r\n+1;"제목",내용',
    })
    record(d, 'hunt', '1000')
    const csv = exportCsv(d, [tx])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2)
    expect(csv).toContain('"\t＠수식"')
    expect(csv).toContain('"\t   -123"')
    expect(csv).toContain('"\t=1+2"')
    expect(csv).toContain('"\t  +1;""제목"",내용"')
    expect(csv).toContain('"\t9007199254740993"')
    expect(csv).not.toContain('사냥 수익')
  })
})

describe('Dexie 원자적 저장과 탭 경합', () => {
  const old = fixture()
  beforeAll(async () => {
    const db = new Dexie('meso-ledger')
    db.version(1).stores({ books: 'key' })
    const { scenarios: _scenarios, ...data } = old
    await db.table('books').put({ key: 'current', data })
    db.close()
  })

  it('v1 저장소를 열면서 기록을 유지하고 revision과 시나리오를 추가한다', async () => {
    expect(await load()).toEqual({ revision: 1, data: old })
  })

  it('캐릭터 등록·수정·보관·삭제 및 사용 중인 참조를 보호한다', async () => {
    const a = await load()
    const c = register(a.data, '새 캐릭터')
    await save(a.data, a.revision)
    const b = await load()
    const existing = b.data.characters.find((character) => character.id === c.id)!
    existing.name = '닉네임 변경'
    existing.archived = true
    await save(b.data, b.revision)
    const saved = await load()
    expect(saved.data.characters.at(-1)).toMatchObject({ id: c.id, name: '닉네임 변경', archived: true })
    saved.data.characters.pop()
    await expect(save(saved.data, saved.revision)).rejects.toThrow(/지갑/)
    saved.data.wallets = saved.data.wallets.filter((w) => w.characterId !== c.id)
    await save(saved.data, saved.revision)
    expect((await load()).data.characters).toHaveLength(1)
  })

  it('두 탭이 동시에 저장해도 하나만 성공하며 오래된 초기화는 차단한다', async () => {
    const [a, b] = await Promise.all([load(), load()])
    session(a.data, day(2))
    session(b.data, day(3))
    const result = await Promise.allSettled([save(a.data, a.revision), save(b.data, b.revision)])
    expect(result.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
    expect((await load()).data.sessions).toHaveLength(1)
    await expect(save(emptyData(), a.revision)).rejects.toThrow(/다른 탭/)
  })

  it('복원 후보가 잘못되거나 쓰기 중 용량 오류가 발생해도 원본을 보존한다', async () => {
    const original = await load()
    const broken = fixture()
    broken.accounts = []
    await expect(save(broken, original.revision)).rejects.toThrow(/계정/)
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    try {
      await expect(save(emptyData(), original.revision)).rejects.toThrow(/저장 공간/)
    } finally {
      put.mockRestore()
    }
    expect(await load()).toEqual(original)
  })

  it('실시간 변경을 구독하고 초기화 후 백업본을 원자적으로 복원한다', async () => {
    const original = await load()
    const backup = exportBackup(original.data)
    const received = vi.fn()
    const errors = vi.fn()
    const unsubscribe = subscribe(received, errors)
    try {
      await vi.waitFor(() => expect(received).toHaveBeenCalledWith(original))
      const blank = await save(emptyData(), original.revision)
      await vi.waitFor(() => expect(received).toHaveBeenCalledWith(blank))
      const restored = await save(parseBackup(backup), blank.revision)
      await vi.waitFor(() => expect(received).toHaveBeenCalledWith(restored))
      expect(restored.data).toEqual(original.data)
      expect(errors).not.toHaveBeenCalled()
    } finally {
      unsubscribe()
    }
  })

  it('개인·데모 저장소를 분리하고 잘못된 대상에 쓰기를 차단한다', async () => {
    const original = await load()
    const demo = await load(true)
    expect(demo.revision).toBe(0)
    expect(demo.data.profile.demo).toBe(true)
    register(demo.data)
    await expect(save(demo.data, original.revision)).rejects.toThrow(/데모/)
    await save(demo.data, demo.revision, true)
    expect((await load(true)).data.characters).toHaveLength(1)
    expect(await load()).toEqual(original)
  })
})
