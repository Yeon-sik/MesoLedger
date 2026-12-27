import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { api, personalKey, mockNexon, connectForLookup } from './nexon-mock'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const keyDialog = (page: Page) => page.getByRole('dialog', { name: '넥슨 API 연결', exact: true })
const accessStatus = (page: Page) => page.getByRole('region', { name: '넥슨 Open API' })

test('연결과 해제, 같은 탭의 화면 전환, 새 탭과 강력 새로고침에서 키 수명을 구분한다', async ({
  page,
  context,
}) => {
  const logs: string[] = []
  page.on('console', (msg) => logs.push(msg.text()))
  page.on('request', (req) => {
    if (req.url().startsWith(api)) return
    expect(req.headers()['x-nxopen-api-key']).toBeUndefined()
    expect(req.url()).not.toContain(personalKey)
    expect(req.postData()).toBeNull()
  })
  const calls = await mockNexon(page)
  await page.goto('app/settings/')
  await expect(accessStatus(page)).toContainText('연결 안 됨')
  await button(page, '개인 키 연결').click()
  const dialog = keyDialog(page)
  const key = dialog.getByLabel('개인 API 키', { exact: true })
  await expect(key).toHaveAttribute('type', 'password')
  await key.fill('invalid')
  await button(page, '연결 확인').click()
  await expect(dialog.getByRole('alert')).toContainText('전체')
  await expect(key).toHaveValue('')
  expect(calls).toHaveLength(0)
  await key.fill('  ' + personalKey + '  ')
  await key.press('Enter')
  await expect(accessStatus(page)).toContainText('이 탭에서 연결됨')
  expect(calls).toEqual(['notice'])
  await page.getByRole('link', { name: '장비 자산' }).click()
  await page.getByLabel('미리 볼 닉네임').fill('단풍별')
  await button(page, '장비 조회').click()
  await expect(page.locator('.equip-sync')).toContainText('장착 0개')
  await button(page, '이 캐릭터 등록').click()
  await page.getByLabel('계정 이름').fill('개인용')
  await button(page, '캐릭터 저장').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: '데이터 관리' }).click()
  await expect(accessStatus(page)).toContainText('이 탭에서 연결됨')
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('meso-ledger')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const contents = await new Promise<unknown[]>((resolve, reject) => {
      const get = db.transaction('books').objectStore('books').getAll()
      get.onsuccess = () => resolve(get.result)
      get.onerror = () => reject(get.error)
    })
    db.close()
    return JSON.stringify([
      contents,
      localStorage,
      sessionStorage,
      document.cookie,
      location.href,
      document.documentElement.outerHTML,
    ])
  })
  expect(stored).toContain('단풍별')
  expect(stored).not.toContain(personalKey)
  expect(stored).not.toContain('id-단풍별')
  expect(logs.join(' ')).not.toContain(personalKey)
  const saving = page.waitForEvent('download')
  await button(page, 'JSON 백업').click()
  const backup = await readFile(await (await saving).path(), 'utf8')
  expect(backup).toContain('단풍별')
  expect(backup).not.toContain(personalKey)
  expect(backup).not.toContain('id-단풍별')
  const other = await context.newPage()
  await other.goto(page.url())
  await expect(accessStatus(other)).toContainText('연결 안 됨')
  await other.close()
  await button(page, '연결 해제').click()
  await expect(accessStatus(page)).toContainText('연결 안 됨')
  await page.getByRole('link', { name: '장비 자산' }).click()
  await button(page, '장비 조회').click()
  await expect(keyDialog(page)).toBeVisible()
  expect(calls).toHaveLength(6)
  await connectForLookup(page)
  await expect(page.locator('.equip-sync')).toContainText('장착 0개')
  expect(calls).toHaveLength(12)
  await page.reload()
  await expect(button(page, '넥슨 API 연결')).toBeVisible()
  await expect(page.locator('.equip-sync')).toHaveCount(0)
  expect(calls).toHaveLength(12)
})

test('민감한 오류 응답은 숨기고 조회를 취소해도 입력하던 캐릭터는 유지한다', async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 720 })
  await page.route(api + 'notice', (route) =>
    route.fulfill({ status: 403, json: { error: { message: personalKey } } }),
  )
  await page.goto('app/characters/')
  await button(page, '캐릭터 추가').click()
  await page.getByLabel('닉네임').fill('겨울단풍')
  await page.getByRole('dialog').getByRole('button', { name: '넥슨 캐릭터 검색', exact: true }).click()
  const dialog = keyDialog(page)
  const key = dialog.getByLabel('개인 API 키', { exact: true })
  await key.fill(personalKey)
  await button(page, '연결 후 조회').click()
  await expect(dialog.getByRole('alert')).toContainText('권한')
  await expect(dialog).not.toContainText(personalKey)
  await expect(key).toHaveValue('')
  await dialog.getByText('API 키 확인 및 발급 방법').click()
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('닉네임')).toHaveValue('겨울단풍')
})

test('요청 도중 해제하면 늦은 조회 결과를 표시하지 않는다', async ({ page }) => {
  const gate = Promise.withResolvers<void>()
  const start = Promise.withResolvers<void>()
  await mockNexon(page, (path, _url, route) => {
    if (path === 'id') {
      start.resolve()
      return gate.promise.then(() => route.fulfill({ json: { ocid: 'late' } }))
    }
  })
  await page.goto('app/items/')
  await page.getByLabel('미리 볼 닉네임').fill('봄단풍')
  await button(page, '장비 조회').click()
  await connectForLookup(page)
  await start.promise
  await button(page, '넥슨 API 연결됨').click()
  await button(page, '연결 해제').click()
  gate.resolve()
  await expect(page.locator('.equip-look')).not.toContainText('봄단풍')
  await expect(page.getByLabel('미리 볼 닉네임')).toHaveValue('')
  await expect(button(page, '넥슨 API 연결')).toBeVisible()
})
