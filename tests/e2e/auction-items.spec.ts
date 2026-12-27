import { expect, test, type Page } from '@playwright/test'

// Render a purchase row locally so the real Korean OCR runs without player screenshots.
async function row(page: Page, ...names: string[]) {
  const png = await page.evaluate(async (names) => {
    const font = '"Pretendard Variable"'
    await document.fonts.load('700 20px ' + font, names.join('') + '구매 완료120,0002025-10-10')
    const canvas = document.createElement('canvas')
    canvas.width = 1040
    canvas.height = 96 * names.length
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#eff3fa'
    ctx.fillRect(0, 0, 1040, canvas.height)
    for (const raw of names) {
      const [name, icon, detail] = raw.split('|')
      ctx.fillStyle = 'gold'
      ctx.beginPath()
      ctx.arc(500, 48, 8, 0, 7)
      ctx.fill()
      ctx.fillStyle = '#222'
      ctx.font = 'bold 20px ' + font
      ctx.fillText(name, 86, 55)
      ctx.fillText('120,000', 520, 55)
      ctx.fillText(name === '판매' ? '판매 완료' : '구매 완료', 885, 44)
      ctx.font = '18px ' + font
      ctx.fillText('2025-10-10', 875, 73)
      if (detail) ctx.fillText(detail, 86, 80)
      if (icon) {
        ctx.fillStyle = '#161616'
        ctx.fillRect(2, 55, 70, 32)
        ctx.fillStyle = 'white'
        ctx.font = 'bold 20px ' + font
        ctx.fillText(icon, 21, 78)
      }
      ctx.translate(0, 96)
    }
    return canvas.toDataURL().split(',')[1]
  }, names)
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

test('여러 행을 한 번에 읽고 기존 장부, 캡처 안의 중복과 판매 행을 제외한다', async ({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('app/transactions/?demo=1')
  const dialog = page.getByRole('dialog')
  const upload = page.locator('.auction-input input[type=file]').first()
  const single = await row(page, '솔 에르다 조각')
  await upload.setInputFiles(single)
  await expect(dialog.getByRole('combobox', { name: '구매 분류' })).toHaveValue('기타 아이템', {
    timeout: 30000,
  })
  await dialog.getByRole('button', { name: '거래 저장' }).click()
  await expect(dialog).toHaveCount(0)
  const batch = await row(
    page,
    '재물 획득의 비약',
    '솔 에르다 조각',
    '메이플 로얄 스타일',
    '재물 획득의 비약',
    '판매',
  )
  await upload.setInputFiles(batch)
  await expect(dialog.locator('.auction-line')).toHaveCount(5, { timeout: 45000 })
  await expect(dialog.getByText('이미 등록됨', { exact: true })).toHaveCount(1)
  await expect(dialog.getByText('목록 내 중복', { exact: true })).toHaveCount(1)
  await expect(dialog).toContainText('구매 완료 미확인')
  await expect(dialog).toContainText('240,000 메소')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const third = dialog.locator('.auction-line').nth(2)
  await third.getByRole('button', { name: '수정' }).click()
  await third.getByLabel('수량').fill('3')
  await third.getByLabel('월드통합 구매').check()
  await third.getByLabel('관세 (MP)').fill('300')
  await dialog.getByRole('button', { name: '2건 일괄 등록' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('searchbox').first().fill('메이플 로얄 스타일')
  await expect(page.getByRole('table')).toContainText('300 MP')
  await expect(page.getByRole('table')).toContainText('4만 메소 × 3')
  await page.reload()
  await upload.setInputFiles(batch)
  await expect(dialog.getByRole('button', { name: '0건 일괄 등록' })).toBeDisabled({ timeout: 45000 })
  await expect(dialog.getByText('이미 등록됨', { exact: true })).toHaveCount(4)
  await dialog.getByRole('button', { name: '취소' }).click()
  await upload.setInputFiles(single)
  await expect(dialog.getByRole('button', { name: '거래 저장' })).toBeDisabled({ timeout: 30000 })
})

test('소비·기타 묶음의 수량과 단가·총액을 분리하고 편집 후에도 수량을 보존한다', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('app/transactions/?demo=1')
  const dialog = page.getByRole('dialog')
  const upload = page.locator('.auction-input input[type=file]').first()
  await upload.setInputFiles(
    await row(
      page,
      '재물 획득의 비약 (3개)',
      '솔 에르다 조각||수량 30개',
      '주문의 흔적|125',
      '재물 획득의 비약 12개',
    ),
  )
  const lines = dialog.locator('.auction-line')
  await expect(lines).toHaveCount(4, { timeout: 45000 })
  for (const [i, value] of ['3', '30', '125', '12'].entries())
    await expect(lines.nth(i).getByLabel('수량', { exact: true })).toHaveValue(value)
  await expect(dialog).toContainText('총 170개 · 480,000 메소')
  await lines.nth(0).getByLabel('금액 기준').selectOption('unit')
  await lines.nth(1).getByLabel('수량', { exact: true }).fill('7')
  await expect(dialog).toContainText('총 147개 · 720,000 메소')
  await expect(lines.nth(1)).toContainText('묶음 총액으로 기록')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: '4건 일괄 등록' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('searchbox').first().fill('솔 에르다 조각')
  const table = page.getByRole('table')
  await expect(table).toContainText('묶음 7개')
  await table.getByRole('button', { name: '거래 수정' }).click()
  await expect(dialog.getByLabel('수량', { exact: true })).toHaveValue('7')
  await expect(dialog.getByLabel('금액 기준')).toHaveValue('total')
  await dialog.getByLabel('수량', { exact: true }).fill('11')
  await dialog.getByRole('button', { name: '거래 저장' }).click()
  await expect(table).toContainText('묶음 11개')
  await expect(table).toContainText('12만 메소')
})
