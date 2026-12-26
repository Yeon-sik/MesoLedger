import { expect, test, type Page } from '@playwright/test'
import { exportBackup } from '../../src/database/backup'
import { sampleData } from '../../src/domain/demo'
import { uid } from '../../src/domain/model'

const relay = 'http://127.0.0.1:4397/equipment'
const icon = 'https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF'
const image = 'https://open.api.nexon.com/static/maplestory/character/look/TEST?wmotion=W00'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const staff = {
  slot: '무기',
  name: '제네시스 스태프',
  icon,
  grade: '레전드리',
  fields: { 스타포스: '22', '전체 옵션': 'attack_power 98 · armor 0' },
}
const response = (name: string, world: string, items: unknown[]) => ({
  profile: { name, world, image, job: '비숍', level: 275 },
  frames: [{ day: '', preset: 2, items }],
  cash: [{ slot: '모자', name: '봄 모자', icon, fields: {} }],
  android: null,
})

test('장비창은 25개 고정 칸에 실착 아이템만 넣고 치장과 구매 등록을 구분한다', async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 780 })
  const calls: unknown[] = []
  await page.route(relay, (route) => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({
      json: response('봄단풍', '루나', [staff, { ...staff, slot: '반지4', name: '반지' }]),
    })
  })
  await page.route('https://open.api.nexon.com/**', (route) => {
    expect(route.request().headers().referer).toBeUndefined()
    return route.abort()
  })
  await page.goto('app/items/')
  const board = page.getByRole('region', { name: '메이플스토리 장비창' })
  await expect(board.locator('.equip-slot')).toHaveCount(25)
  await expect(board.locator('img')).toHaveCount(0)
  expect(calls).toHaveLength(0)
  await page.getByLabel('미리 볼 닉네임').fill('봄단풍')
  await button(page, '장비 조회').click()
  await expect(board).toContainText('장착 2개')
  expect(calls).toEqual([{ name: '봄단풍', dates: [], equipmentWindow: true }])
  await expect(board).toContainText('공격력 98')
  await expect(board).toContainText('외형 조회 불가')
  await expect(button(page, '반지4')).toHaveAttribute('data-equipped', 'true')
  await expect(button(page, '반지1')).toHaveAttribute('data-equipped', 'false')
  await expect(button(page, '무기')).toHaveAttribute('data-grade', '레전드리')
  await button(page, '기계 심장').click()
  await expect(board).toContainText('미착용')
  await button(page, '치장').click()
  await expect(button(page, '무기')).toHaveAttribute('data-equipped', 'false')
  await button(page, '모자').click()
  await expect(board).toContainText('봄 모자')
  await button(page, '장비').click()
  await expect(board).toContainText(staff.name)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
    1,
  )
  await button(page, '이 캐릭터 등록').click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByLabel('닉네임')).toHaveValue('봄단풍')
  await modal.getByLabel('계정 이름').fill('주계정')
  await button(page, '캐릭터 저장').click()
  await expect(modal).toBeHidden()
  await expect(button(page, '장비 등록')).toBeEnabled()
  await expect(board).toContainText(staff.name)
  await expect(page.getByRole('article')).toHaveCount(0)
  await button(page, '장비 등록').click()
  await expect(modal.getByLabel('아이템명')).toHaveValue(staff.name)
  await expect(modal.getByLabel('장비 부위', { exact: true })).toHaveValue('무기')
  await button(page, '취소').click()
  await page.reload()
  await expect(board).toContainText(staff.name)
  await expect(page.getByRole('article')).toHaveCount(0)
})

test('두 계정의 장비와 소유자 필터가 분리되고 잘못된 월드 응답은 표시하지 않는다', async ({ page }) => {
  const data = sampleData()
  data.profile.demo = false
  const [main, alt, other] = data.characters
  other.accountId = uid()
  data.accounts.push({ id: other.accountId, name: '두 번째 계정' })
  for (const t of data.transactions) if (t.characterId === other.id) t.accountId = other.accountId
  data.settings.lastCharacterId = main.id
  await page.route('https://open.api.nexon.com/**', (route) => route.abort())
  await page.route(relay, (route) => {
    const { name } = route.request().postDataJSON()
    const owner = data.characters.find((c) => c.name === name)!
    return route.fulfill({
      json: response(
        name,
        name === other.name ? '다른 월드' : owner.world,
        name === alt.name ? [] : [staff],
      ),
    })
  })
  await page.goto('app/settings/')
  await page.getByLabel('JSON 복원').setInputFiles({
    name: 'equipment.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportBackup(data)),
  })
  await button(page, '교체하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('app/items/')
  const account = page.getByLabel('기준 계정', { exact: true })
  const character = page.getByLabel('기준 캐릭터', { exact: true })
  await account.selectOption(main.accountId)
  await character.selectOption(main.id)
  await expect(page.locator('.equip-focus')).toContainText(staff.name)
  await expect(page.getByRole('article')).toContainText(main.name)
  await character.selectOption(alt.id)
  await expect(page.locator('.equip-sync')).toContainText('장착 0개')
  await expect(page.locator('.equip-focus')).toContainText('미착용')
  await expect(page.getByRole('article')).toContainText(alt.name)
  await account.selectOption(other.accountId)
  await expect(character.locator('option').filter({ hasText: main.name })).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('월드')
  await expect(page.locator('.equip-slot[data-equipped=true]')).toHaveCount(0)
  await expect(page.locator('.equip-focus')).not.toContainText('미착용')
  await expect(page.getByRole('article')).toContainText('별무리 반지')
  await expect(page.getByRole('article')).toContainText(other.name)
  await page.getByRole('link', { name: '시간·PC방' }).click()
  await expect(account).toHaveValue(other.accountId)
  await expect(page.getByLabel('플레이 캐릭터')).toHaveValue(other.id)
})
