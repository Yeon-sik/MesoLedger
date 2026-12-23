import {
  backupSchema,
  dataSchema,
  now,
  SCHEMA_VERSION,
  type BackupMetadata,
  type Data,
} from '../domain/model'
import { validate, validateReferences } from '../domain/validation'

export const MAX_BACKUP_BYTES = 32 * 1024 * 1024
const tables = [
  'accounts',
  'characters',
  'wallets',
  'items',
  'transactions',
  'sessions',
  'valuations',
  'scenarios',
] as const

function checkSize(bytes: number) {
  if (bytes > MAX_BACKUP_BYTES)
    throw new Error('32 MiB를 넘는 장부는 복원할 수 없습니다. 파일 크기를 확인하세요.')
}

/** Share this bound with the repository so every committed book can be restored. */
export function serializeBackup(data: Data): string {
  const metadata: BackupMetadata = {
    format: 'meso-ledger',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now(),
  }
  const text = JSON.stringify({ ...metadata, ...data })
  checkSize(new TextEncoder().encode(text).byteLength)
  return text
}

export function exportBackup(data: Data): string {
  return serializeBackup(validate(data))
}

// Version 1 predates scenario storage. Both IndexedDB upgrades and file import
// use the same migration. Never fix missing fields in the current version.
export function migrateV1(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.hasOwn(input, 'scenarios')) {
    throw new Error('1판 장부 형식에 맞지 않습니다.')
  }
  return { ...input, scenarios: [] }
}

function parseJson(text: string): unknown {
  checkSize(text.length)
  checkSize(new TextEncoder().encode(text).byteLength)
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 파일이 손상되었거나 읽을 수 없습니다.')
  }
}

export function parseBackupWithMetadata(text: string) {
  const raw = parseJson(text)
  if (!raw || typeof raw !== 'object' || !('format' in raw) || raw.format !== 'meso-ledger') {
    throw new Error('메소장부 백업 파일이 아닙니다.')
  }
  if (!('schemaVersion' in raw) || (raw.schemaVersion !== SCHEMA_VERSION && raw.schemaVersion !== 1)) {
    throw new Error('지원하지 않는 백업 버전입니다.')
  }
  const schemaVersion = raw.schemaVersion
  const settings: unknown = Reflect.get(raw, 'settings')
  if (
    settings &&
    typeof settings === 'object' &&
    'categories' in settings &&
    Array.isArray(settings.categories) &&
    settings.categories.length > 500
  ) {
    throw new Error('카테고리는 최대 500개까지 복원할 수 있습니다.')
  }
  // A tiny invalid row repeated in a large array can otherwise cause Zod to
  // allocate millions of errors. Fail at the first bad row on large imports.
  for (const key of tables) {
    const rows: unknown = Reflect.get(raw, key)
    if (Array.isArray(rows) && rows.length > 2048) {
      const schema = dataSchema.shape[key].element
      for (const row of rows) {
        if (!schema.safeParse(row).success)
          throw new Error('백업 데이터 형식이 잘못되었습니다 (' + key + ').')
      }
    }
  }
  const migrated = schemaVersion === 1 ? { ...migrateV1(raw), schemaVersion: SCHEMA_VERSION } : raw
  const parsed = backupSchema.safeParse(migrated)
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join('.') || 'data'
    throw new Error('백업 데이터 형식이 잘못되었습니다 (' + path + ').')
  }
  const { format: _format, schemaVersion: _version, exportedAt, ...data } = parsed.data
  return { data: validateReferences(data), exportedAt, schemaVersion }
}

export function parseBackup(text: string): Data {
  return parseBackupWithMetadata(text).data
}

export async function readBackup(file: File) {
  checkSize(file.size)
  return parseBackup(await file.text())
}

function union<T extends { id: string }>(local: T[], incoming: T[]): T[] {
  const combined = new Map(local.map((row) => [row.id, row]))
  for (const row of incoming) {
    const existing = combined.get(row.id)
    // Both inputs came through the same Zod schema, with the same field order.
    if (existing && JSON.stringify(existing) !== JSON.stringify(row)) {
      throw new Error(
        '같은 ID에 내용이 다른 기록이 있어 병합할 수 없습니다. 두 장부를 각각 백업해 비교하세요.',
      )
    }
    combined.set(row.id, row)
  }
  return [...combined.values()]
}

/** Keep this browser's profile and settings. Equal records are idempotent. */
export function mergeBackup(current: Data, incoming: Data): Data {
  const a = validate(current)
  const b = validate(incoming)
  if (a.profile.demo !== b.profile.demo) throw new Error('데모와 개인 장부는 병합할 수 없습니다.')
  const result = validateReferences({
    profile: a.profile,
    settings: a.settings,
    accounts: union(a.accounts, b.accounts),
    characters: union(a.characters, b.characters),
    wallets: union(a.wallets, b.wallets),
    items: union(a.items, b.items),
    transactions: union(a.transactions, b.transactions),
    sessions: union(a.sessions, b.sessions),
    valuations: union(a.valuations, b.valuations),
    scenarios: union(a.scenarios, b.scenarios),
  })
  serializeBackup(result)
  return result
}
