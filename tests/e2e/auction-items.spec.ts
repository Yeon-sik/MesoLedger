import { expect, test, type Page } from '@playwright/test'

// Render a purchase row locally so the real Korean OCR runs without player screenshots.
async function row(page: Page, name: string) {
  const png = await page.evaluate(async (name) => {
    const font = '"Pretendard Variable"'
    await document.fonts.load('700 20px ' + font, name + '구매 완료120,0002025-10-10')
    const canvas = document.createElement('canvas')
    canvas.width = 1040
    canvas.height = 96
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#eff3fa'
    ctx.fillRect(0, 0, 1040, 96)
    ctx.fillStyle = 'gold'
    ctx.beginPath()
    ctx.arc(500, 48, 8, 0, 7)
    ctx.fill()
    ctx.fillStyle = '#222'
    ctx.font = 'bold 20px ' + font
    ctx.fillText(name, 86, 55)
    ctx.fillText('120,000', 520, 55)
    ctx.fillText('구매 완료', 885, 44)
    ctx.font = '18px ' + font
    ctx.fillText('2025-10-10', 875, 73)
    return canvas.toDataURL().split(',')[1]
  }, name)
  return { name: 'row.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }
}

test('구매 완료 한 줄을 OCR로 읽고 분류 확인 후 캐릭터의 메소 지출로 저장한다', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('app/transactions/?demo=1')
  const dialog = page.getByRole('dialog')
  for (const [name, kind] of [
    ['재물 획득의 비약', '소비 아이템'],
    ['솔 에르다 조각', '기타 아이템'],
    ['메이플 로얄 스타일', '캐시 아이템'],
  ]) {
    await page
      .locator('.auction-input input[type=file]')
      .first()
      .setInputFiles(await row(page, name))
    const select = dialog.getByRole('combobox', { name: '구매 분류' })
    await expect(select).toHaveValue(kind, { timeout: 30000 })
    await expect(dialog.getByLabel('장비 부위', { exact: true })).toHaveCount(0)
    await dialog.getByLabel('수량', { exact: true }).fill('3')
    await expect(dialog).toContainText('단가 40,000 메소')
    if (kind === '기타 아이템') {
      await dialog.getByRole('checkbox').check()
      await dialog.getByLabel('관세 (MP)').fill('400')
    }
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await dialog.getByRole('button', { name: '거래 저장' }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('searchbox').first().fill(name)
    const rows = page.getByRole('table')
    await expect(rows).toContainText(kind)
    await expect(rows).toContainText('12만 메소')
    if (kind === '기타 아이템') await expect(rows).toContainText('400 MP')
  }
})
