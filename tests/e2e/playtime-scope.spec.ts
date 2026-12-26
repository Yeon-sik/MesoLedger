import { expect, test, type Page } from '@playwright/test'
import { exportBackup } from '../../src/database/backup'
import { sampleData } from '../../src/domain/demo'
import { uid } from '../../src/domain/model'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const combo = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true })
const metric = (page: Page, label: string) =>
  page
    .locator('.ml-stat')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('strong')

async function twoAccounts(page: Page) {
  const data = sampleData()
  data.profile.demo = false
  const [main, alt, other] = data.characters
  other.accountId = uid()
  data.accounts.push({ id: other.accountId, name: '두 번째 계정' })
  for (const t of data.transactions) if (t.characterId === other.id) t.accountId = other.accountId
  data.settings.lastCharacterId = other.id
  await page.goto('app/settings/')
  await page.getByLabel('JSON 복원').setInputFiles({
    name: 'players.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportBackup(data)),
  })
  await button(page, '교체하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('app/time/')
  return { main, alt, other }
}

test('계정과 캐릭터를 바꾸면 PC방 결제·시간과 대시보드 합계가 같은 범위를 사용한다', async ({ page }) => {
  const { main, alt, other } = await twoAccounts(page)
  const account = combo(page, '기준 계정')
  const character = combo(page, '기준 캐릭터')
  const player = combo(page, '플레이 캐릭터')
  await account.selectOption(main.accountId)
  await character.selectOption('')
  await expect(player.locator('option')).not.toContainText([other.name])
  await expect(player).toHaveValue(main.id)
  await expect(metric(page, '플레이 시간')).toHaveText('32시간 0분')
  await character.selectOption(alt.id)
  await expect(player).toHaveValue(alt.id)
  await expect(metric(page, 'PC방 이용')).toHaveText('4시간 0분')
  await button(page, '수동 입력').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('플레이 캐릭터')).toHaveValue(alt.id)
  await dialog.getByLabel('시작 시각').fill('2023-02-10T20:00')
  await dialog.getByLabel('종료 시각').fill('2023-02-10T21:00')
  await dialog.getByLabel('PC방 이용').check()
  await dialog.getByLabel('PC방 결제 금액 (원, 선택)').fill('3000')
  await button(page, '시간 저장').click()
  await expect(metric(page, 'PC방 이용')).toHaveText('5시간 0분')
  await expect(metric(page, 'PC방 시간당 실지출')).toHaveText('2,200원')
  const period = page.getByRole('group', { name: '조회 기간' })
  await period.getByRole('button', { name: '최근 7일' }).click()
  await period.getByRole('button', { name: '전체', exact: true }).click()
  await expect(character).toHaveValue(alt.id)
  await page.getByRole('link', { name: '대시보드' }).click()
  await expect(metric(page, '누적 플레이 시간')).toHaveText('17시간 0분')
  await account.selectOption(other.accountId)
  await expect(metric(page, '누적 플레이 시간')).toHaveText('14시간 0분')
  await page.getByRole('link', { name: '수익성 분석' }).click()
  await expect(page.getByRole('row').filter({ hasText: alt.name })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: other.name }).first()).toBeVisible()
})

test('작동 중인 타이머는 다른 계정에서 종료해도 원래 캐릭터에 기록한다', async ({ page }) => {
  const { main, other } = await twoAccounts(page)
  const account = combo(page, '기준 계정')
  await account.selectOption(main.accountId)
  await combo(page, '기준 캐릭터').selectOption(main.id)
  await button(page, '타이머 시작').click()
  await expect(page.getByText('타이머 작동 중', { exact: true })).toBeVisible()
  await account.selectOption(other.accountId)
  await expect(page.getByText('다른 캐릭터의 타이머 작동 중')).toBeVisible()
  await expect(button(page, '타이머 시작')).toHaveCount(0)
  await button(page, '타이머 종료').click()
  const player = page.getByRole('dialog').getByLabel('플레이 캐릭터')
  await expect(player).toHaveValue(main.id)
  await expect(player.locator('option').filter({ hasText: other.name })).toHaveCount(0)
  await button(page, '종료하고 저장').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: main.name })).toHaveCount(0)
  await account.selectOption(main.accountId)
  await combo(page, '기준 캐릭터').selectOption(main.id)
  await expect(page.getByRole('row').filter({ hasText: main.name })).toHaveCount(9)
})
