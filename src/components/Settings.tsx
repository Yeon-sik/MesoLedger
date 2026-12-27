import { useState, useEffect } from 'react'
import { Download, FileSpreadsheet, HardDrive, Upload, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { download, Modal, type PageProps } from './shared'
import { Help } from './Help'
import {
  load,
  save as commit,
  exportBackup,
  exportCsv,
  mergeBackup,
  MAX_BACKUP_BYTES,
  parseBackupWithMetadata,
} from '../database'
import { emptyData, type Data } from '../domain/model'
import { appUrl, href } from '../site'
import { NexonSettings } from './NexonAccess'
import { RosterButton } from '../features/entries/RosterImport'

const count = (data: Data) =>
  '계정 ' +
  data.accounts.length +
  '개 · 캐릭터 ' +
  data.characters.length +
  '명 · 거래 ' +
  data.transactions.length +
  '건 · 장비 ' +
  data.items.length +
  '개 · 활동 ' +
  data.sessions.length +
  '건 · 시나리오 ' +
  data.scenarios.length +
  '개'
export function Settings(props: PageProps) {
  const { data, save } = props
  const [category, setCategory] = useState('')
  const [backup, preview] = useState<ReturnType<typeof parseBackupWithMetadata>>()
  const [error, fail] = useState('')
  const [merge, setMerge] = useState(false)
  const [storage, setStorage] = useState('')
  const [status, report] = useState('')
  const demo = data.profile.demo
  const s = data.settings
  const update = (patch: Partial<Data['settings']>) => save({ ...data, settings: { ...s, ...patch } })
  const filename = (demo ? 'demo-' : '') + 'meso-ledger-' + format(new Date(), 'yyyyMMdd-HHmmss')
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then(({ usage, quota }) => {
        if (usage !== undefined && quota)
          setStorage(
            '이 주소의 저장공간 ' +
              (usage / 1048576).toFixed(1) +
              ' / ' +
              Math.round(quota / 1048576).toLocaleString() +
              ' MiB 사용',
          )
      })
      .catch(() => setStorage('브라우저에서 여유 공간을 확인할 수 없습니다.'))
  }, [data])
  async function inspect(file?: File) {
    if (!file) return
    fail('')
    report('')
    setMerge(false)
    try {
      if (file.size > MAX_BACKUP_BYTES) throw Error('32 MiB 이하 파일만 복원할 수 있습니다.')
      const item = parseBackupWithMetadata(await file.text())
      const cutoff = Date.now()
      if (
        item.data.transactions.some((t) => Date.parse(t.occurredAt) > cutoff) ||
        item.data.valuations.some((v) => Date.parse(v.valuedAt) > cutoff) ||
        item.data.sessions.some((s) => Date.parse(s.end ?? s.start) > cutoff)
      ) {
        throw Error(
          '미래에 발생한 기록이 있습니다. 기기 시간과 원본 장부의 일시를 확인한 후 다시 시도하세요.',
        )
      }
      if (item.data.profile.demo !== demo)
        throw Error('데모와 개인 장부가 구분됩니다. 해당 장부 화면에서 복원하세요.')
      preview(item)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  async function restore() {
    if (!backup) return
    try {
      const result = merge ? mergeBackup(data, backup.data) : backup.data
      if (await save(result, '복원 완료')) {
        preview(undefined)
        report('복원 완료 · ' + count(result))
        fail('')
      }
    } catch (e) {
      fail((e as Error).message)
    }
  }
  async function removeDemo() {
    if (!confirm('데모 장부의 변경 내역까지 모두 삭제할까요? 내 장부는 유지됩니다.')) return
    try {
      const next = emptyData()
      next.profile.demo = true
      if (demo) {
        if (await save(next)) location.assign(appUrl('settings'))
      } else {
        await commit(next, (await load(true)).revision, true)
        report('데모 데이터 삭제 완료')
      }
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <div className="stack settings">
      <NexonSettings>
        <RosterButton {...props} />
      </NexonSettings>
      <section className="panel stack">
        <div className="between">
          <div className="row">
            <h2>
              <HardDrive />
              브라우저 저장소
            </h2>
            <Help label="저장 위치">
              이 브라우저의 IndexedDB에 자동 저장됩니다. 다른 기기로 옮기려면 JSON으로 백업한 뒤 복원하세요.
            </Help>
          </div>
          <small className="positive">{storage}</small>
        </div>
        <p>{count(data)}</p>
        <p className="muted">사이트 데이터를 지우기 전에 백업하세요. 백업 파일은 암호화되지 않습니다.</p>
        <div className="actions">
          <button className="primary" onClick={() => download(filename + '.json', exportBackup(data))}>
            <Download />
            JSON 백업
          </button>
          <label className="btn file">
            <Upload />
            JSON 복원
            <input
              type="file"
              aria-label="JSON 복원"
              accept=".json,application/json"
              onChange={(e) => {
                void inspect(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <button onClick={() => download(filename + '.csv', exportCsv(data))}>
            <FileSpreadsheet />
            거래 CSV 내보내기
          </button>
        </div>
        <a href={href('guide/backup/')}>기기·도메인 이전과 복구 방법 →</a>
        {status && (
          <p role="status" className="positive">
            {status}
          </p>
        )}
        {!backup && error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      <div className="grid2">
        <section className="panel stack">
          <h2>화면 설정</h2>
          <label>
            테마
            <select value={s.theme} onChange={(e) => update({ theme: e.target.value as typeof s.theme })}>
              <option value="dark">다크</option>
              <option value="light">라이트</option>
            </select>
          </label>
          <label>
            메소 표시 단위
            <select value={s.unit} onChange={(e) => update({ unit: e.target.value as typeof s.unit })}>
              <option value="compact">억·만 단위</option>
              <option value="full">전체 숫자</option>
            </select>
          </label>
        </section>
        <section className="panel stack">
          <div className="row">
            <h2>거래 카테고리</h2>
            <Help label="카테고리 추천">추천 목록에서 삭제해도 기존 거래의 분류는 유지됩니다.</Help>
          </div>
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault()
              const name = category.trim()
              if (!name || s.categories.includes(name)) return
              if (await update({ categories: [...s.categories, name] })) setCategory('')
            }}
          >
            <input
              className="flex-1"
              required
              aria-label="새 카테고리"
              placeholder="새 카테고리"
              maxLength={50}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <button disabled={!category.trim() || s.categories.includes(category.trim())}>추가</button>
          </form>
          <div className="row">
            {s.categories.map((c) => (
              <button
                key={c}
                aria-label={c + ' 삭제'}
                onClick={() => {
                  if (confirm(c + ' 추천을 삭제할까요? 이전 거래는 유지됩니다.'))
                    void update({
                      categories: s.categories.filter((x) => x !== c),
                      lastCategory: c === s.lastCategory ? undefined : s.lastCategory,
                    })
                }}
              >
                {c} ×
              </button>
            ))}
          </div>
        </section>
      </div>
      <section className="panel stack">
        <div className="row">
          <h2>데모와 초기화</h2>
          <Help label="데모 장부">
            예시 장부는 개인 기록과 분리해 저장합니다. 다시 열면 이전 데모 작업을 이어갑니다.
          </Help>
        </div>
        <div className="actions">
          <a className="btn" href={appUrl('', !demo)}>
            {demo ? '내 장부로 돌아가기' : '데모 데이터 불러오기'}
          </a>
          <button onClick={removeDemo}>데모 데이터 삭제</button>
          {!demo && (
            <button
              className="danger"
              onClick={async () => {
                if (
                  confirm(
                    '내 장부의 모든 기록과 설정을 지웁니다. 백업이 없으면 복구할 수 없습니다. 초기화할까요?',
                  ) &&
                  (await save(emptyData(), '초기화 완료'))
                ) {
                  fail('')
                  report('내 장부 초기화 완료')
                }
              }}
            >
              <Trash2 />내 장부 초기화
            </button>
          )}
        </div>
      </section>
      <section className="panel stack">
        <div className="row">
          <h2>계산과 개인정보</h2>
          <Help label="계산 규칙">
            메소·원화·포인트를 분리합니다. 구매와 강화는 장비 원가에 더하며 판매 수수료를 뺀 순매각대금에서
            원가를 차감합니다. 폐기 시 원가 전액을 손실로 처리합니다.
          </Help>
        </div>
        <div className="row">
          <a href={href('guide/')}>계산 가이드</a>
          <a href={href('privacy/')}>개인정보 안내</a>
          <a href={href('terms/')}>이용 조건</a>
        </div>
      </section>
      {backup && (
        <Modal
          title="백업 복원 확인"
          close={() => {
            preview(undefined)
            fail('')
          }}
        >
          <div className="stack">
            <p>
              버전 {backup.schemaVersion} · {new Date(backup.exportedAt).toLocaleString('ko-KR')}
            </p>
            <p>
              현재 장부
              <br />
              {count(data)}
            </p>
            <p>
              불러올 장부
              <br />
              {count(backup.data)}
            </p>
            <label>
              복원 방식
              <select
                value={merge ? 'merge' : 'replace'}
                onChange={(e) => {
                  setMerge(e.target.value === 'merge')
                  fail('')
                }}
              >
                <option value="replace">전체 교체</option>
                <option value="merge">기존 장부에 병합</option>
              </select>
            </label>
            <p>
              {merge
                ? '현재 설정을 유지하고 새 기록을 추가합니다. ID나 이름이 충돌하거나 시간이 겹치면 전체를 취소합니다.'
                : '현재 장부와 설정을 모두 교체합니다. 기존 기록은 백업하지 않으면 복구할 수 없습니다.'}
            </p>
            <button onClick={() => download(filename + '.json', exportBackup(data))}>현재 장부 백업</button>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" onClick={restore}>
              {merge ? '병합하여 복원' : '교체하여 복원'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
