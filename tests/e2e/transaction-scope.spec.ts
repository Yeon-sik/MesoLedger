import { expect, test, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function choose(select: Locator, name: string) {
  const option = select.locator('option').filter({ hasText: name })
  const value = await option.getAttribute('value')
  expect(value).toBeTruthy()
  await select.selectOption(value!)
  return value!
}

test('기준 캐릭터를 거래 목록과 CSV 및 새 거래에 적용하고 받는 캐릭터도 선택할 수 있다', async ({
  page,
}) => {
  await page.goto('app/transactions/?demo=1')
  const account = page.getByLabel('기준 계정', { exact: true })
  const character = page.getByLabel('기준 캐릭터', { exact: true })
  await choose(account, '모험가')
  const sender = await choose(character, '달빛소다')
  await page.getByRole('button', { name: '필터 초기화' }).click()
  await expect(page.getByRole('table')).toContainText('달빛소다')
  await expect(page.getByRole('table')).not.toContainText(/별빛나래|단풍조각/)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '검색 결과 CSV' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('달빛소다')
  expect(csv).not.toMatch(/별빛나래|단풍조각/)

  await page.getByRole('button', { name: /^거래 추가/ }).click()
  const modal = page.getByRole('dialog')
  const owner = modal.getByRole('combobox', { name: '캐릭터', exact: true })
  await expect(owner).toHaveValue(sender)
  await expect(owner.locator('option')).toHaveCount(1)
  await modal.getByRole('combobox', { name: '거래 유형' }).selectOption('accountTransfer')
  await choose(modal.getByRole('combobox', { name: '받는 캐릭터' }), '별빛나래')
  await modal.getByLabel('금액', { exact: true }).fill('1억')
  await modal.getByRole('button', { name: '거래 저장' }).click()
  await expect(modal).toHaveCount(0)

  await choose(character, '별빛나래')
  const received = page.getByRole('row').filter({ hasText: '계정 내 재화 이전' })
  await expect(received).toContainText('달빛소다')
  await expect(received.getByRole('button', { name: '거래 복제' })).toHaveCount(0)
  await received.getByRole('button', { name: '거래 수정' }).click()
  await expect(owner).toHaveValue(sender)
})

test('캐릭터가 없는 계정에서 다른 계정의 캐릭터로 거래를 작성하지 않는다', async ({ page }) => {
  await page.goto('app/characters/?demo=1')
  await page.getByRole('button', { name: '계정 추가', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('계정 이름').fill('빈 계정')
  await modal.getByRole('button', { name: '계정 저장' }).click()
  await expect(modal).toHaveCount(0)
  await page.getByRole('link', { name: '거래 장부' }).click()
  await choose(page.getByLabel('기준 계정', { exact: true }), '빈 계정')
  await expect(page.getByRole('button', { name: '검색 결과 CSV' })).toBeDisabled()
  await page.getByRole('button', { name: /^거래 추가/ }).click()
  await expect(modal.getByRole('button', { name: '캐릭터 관리' })).toBeVisible()
  await expect(modal.getByRole('button', { name: '거래 저장' })).toHaveCount(0)
})
