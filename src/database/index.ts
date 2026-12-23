import Dexie, { liveQuery, type Table } from 'dexie'
import { emptyData, type Data } from '../domain/model'
import { validate } from '../domain/validation'
import { migrateV1, serializeBackup } from './backup'

export { exportCsv } from './csv'
export {
  exportBackup,
  parseBackup,
  parseBackupWithMetadata,
  readBackup,
  mergeBackup,
  MAX_BACKUP_BYTES,
} from './backup'

export type Snapshot = { revision: number; data: Data }
type Book = Snapshot & { key: 'current' }

// Commit the validated record graph as one document, not separate collections
// of recalculated balances. A failed restore cannot leave a partial ledger.
class LedgerDatabase extends Dexie {
  books: Table<Book, string>
  initial = emptyData()

  constructor(demo: boolean) {
    super(demo ? 'meso-ledger-demo' : 'meso-ledger')
    this.initial.profile.demo = demo
    this.version(1).stores({ books: 'key' })
    this.version(2)
      .stores({ books: 'key,revision' })
      .upgrade((tx) =>
        tx
          .table('books')
          .toCollection()
          .modify((book) => {
            book.data = validate(migrateV1(book.data))
            book.revision = 1
          }),
      )
    this.books = this.table('books')
  }
}

let personal: LedgerDatabase | undefined
let example: LedgerDatabase | undefined
function database(demo: boolean) {
  if (demo) return (example ??= new LedgerDatabase(true))
  return (personal ??= new LedgerDatabase(false))
}

function storageError(error: unknown): Error {
  if (error instanceof Error && error.name === 'Error') return error
  if (error instanceof Error && error.name === 'QuotaExceededError') {
    return new Error('브라우저 저장 공간이 부족합니다. 현재 장부를 백업한 후 여유 공간을 확보하세요.')
  }
  return new Error(
    '브라우저 저장소를 사용할 수 없습니다. 사이트 데이터 허용 여부와 여유 공간을 확인하세요.',
  )
}

function assertMode(data: Data, demo: boolean) {
  if (data.profile.demo !== demo)
    throw new Error('개인 장부와 데모 데이터는 서로 다른 저장소를 사용합니다.')
}

export async function load(demo = false): Promise<Snapshot> {
  try {
    const db = database(demo)
    const current = await db.books.get('current')
    if (!current) return { revision: 0, data: structuredClone(db.initial) }
    if (!Number.isSafeInteger(current.revision) || current.revision < 1)
      throw new Error('장부 저장 버전이 손상되었습니다.')
    const data = validate(current.data)
    assertMode(data, demo)
    return { revision: current.revision, data }
  } catch (error) {
    throw storageError(error)
  }
}

export async function save(input: Data, expectedRevision: number, demo = false): Promise<Snapshot> {
  const data = validate(input)
  assertMode(data, demo)
  serializeBackup(data)
  try {
    const db = database(demo)
    return await db.transaction('rw', db.books, async () => {
      const current = await db.books.get('current')
      // The read and conditional write share the same IndexedDB write lock
      // across tabs. A second timer or stale restore must not overwrite it.
      if ((current?.revision ?? 0) !== expectedRevision) {
        throw new Error('다른 탭에서 장부가 변경되었습니다. 최신 내용을 확인하고 다시 시도하세요.')
      }
      const revision = expectedRevision + 1
      await db.books.put({ key: 'current', revision, data })
      return { revision, data }
    })
  } catch (error) {
    throw storageError(error)
  }
}

export function subscribe(
  onSnapshot: (snapshot: Snapshot) => void,
  onError: (error: Error) => void,
  demo = false,
) {
  const sub = liveQuery(() => load(demo)).subscribe({
    next: onSnapshot,
    error: (error) => onError(storageError(error)),
  })
  return () => sub.unsubscribe()
}
