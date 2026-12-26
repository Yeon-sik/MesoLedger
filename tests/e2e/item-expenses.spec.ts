import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('캐릭터별 아이템 지출을 등록하고 수정·복제·검색·내보낸다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('app/characters/?demo=1')
  await page
    .locator('article.ml-character-card')
    .filter({ hasText: '달빛소다' })
    .getByRole('button', { name: '상세', exact: true })
    .click()
  await page.getByRole('button', { name: '아이템 지출 추가' }).click()
  const modal = page.getByRole('dialog')
  const save = async () => {
    await modal.getByRole('button', { name: '거래 저장' }).click()
    await expect(modal).toHaveCount(0)
  }
  await modal.getByLabel('아이템명').fill('골드리치 티켓')
  await modal.getByRole('button', { name: /금고 티켓 교환권/ }).click()
  await modal.getByLabel('단가', { exact: true }).fill('2만')
  await modal.getByLabel('수량', { exact: true }).fill('3')
  await expect(modal.locator('.tx-preview')).toContainText('6만')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
  await save()
  const ticket = page.getByRole('row').filter({ hasText: '금고 티켓 교환권' })
  await expect(ticket).toContainText('6만')
  await ticket.getByRole('button', { name: '거래 수정' }).click()
  await modal.getByLabel('수량', { exact: true }).fill('4')
  await save()
  await expect(ticket).toContainText('8만')
  await ticket.getByRole('button', { name: '거래 복제' }).click()
  await modal.getByLabel('거래 유형').selectOption('캐시 아이템')
  await modal.getByRole('button', { name: '챌린저스 패스 포인트' }).click()
  await modal.getByLabel('결제 수단').selectOption('MP')
  await modal.getByLabel('단가', { exact: true }).fill('1000')
  await save()
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.getByRole('link', { name: '거래 장부' }).click()
  await page.getByRole('searchbox').first().fill('챌린저스')
  const pass = page.getByRole('row').filter({ hasText: '챌린저스 패스 포인트' })
  await expect(pass).toContainText('달빛소다')
  await expect(pass).toContainText('MP')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '검색 결과 CSV' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('챌린저스 패스 포인트')
  expect(csv).not.toContain('금고 티켓 교환권')
})

test('기타 아이템 직접 입력과 원화 코디 결제를 구분한다', async ({ page }) => {
  await page.goto('app/transactions/?demo=1')
  const modal = page.getByRole('dialog')
  for (const [kind, name, price] of [
    ['기타 아이템', '새 이벤트 재료', '250'],
    ['캐시 아이템', '별빛 코디 세트', '9900'],
  ]) {
    await page.getByRole('button', { name: /^거래 추가/ }).click()
    await modal.getByLabel('거래 유형').selectOption(kind)
    await modal.getByLabel('아이템명').fill(name)
    await modal.getByLabel('단가', { exact: true }).fill(price)
    await modal.getByRole('button', { name: '거래 저장' }).click()
    await expect(modal).toHaveCount(0)
  }
  await page.getByRole('combobox', { name: '유형', exact: true }).selectOption('캐시 아이템')
  const table = page.getByRole('table')
  await expect(table).toContainText('별빛 코디 세트')
  await expect(table).toContainText('9,900 원')
  await expect(table).not.toContainText('새 이벤트 재료')
  await page.getByRole('combobox', { name: '유형', exact: true }).selectOption('기타 아이템')
  await expect(table).toContainText('새 이벤트 재료')
  await expect(table).toContainText('250 메소')
})
