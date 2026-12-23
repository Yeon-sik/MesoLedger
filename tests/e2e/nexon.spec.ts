import { test, expect } from '@playwright/test'
test('캐릭터 장비 검색과 날짜별 변동, 기록 분리', async ({ page }) => {
  let calls = 0
  await page.route('http://127.0.0.1:4397/equipment', (route) => {
    calls++
    const { name, dates } = route.request().postDataJSON()
    expect(name).toBe('별빛나래')
    expect(dates.length).toBe(7)
    const item = { name: '새벽 지팡이', slot: '무기', fields: { 스타포스: '22' } }
    return route.fulfill({
      json: {
        profile: { name, world: '루나', job: '비숍', level: 275 },
        frames: [
          { day: '', items: [item] },
          { day: dates[0], items: [{ ...item, fields: { 스타포스: '17' } }] },
          { day: dates[1], items: null },
        ],
      },
    })
  })
  await page.goto('app/characters/?demo=1')
  await page.getByRole('article').filter({ hasText: '별빛나래' }).getByText('장비 정보').click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('combobox', { name: '비교 기간' }).selectOption('week')
  expect(calls).toBe(0)
  await modal.getByText('장비 조회', { exact: true }).click()
  await expect(modal).toContainText('17 → 22')
  await expect(modal).toContainText('비교를 건너')
  expect(calls).toBe(1)
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: '대시보드' }).click()
  await expect(page.locator('.ml-stat').filter({ hasText: '장비 취득·강화 원가' })).toContainText('156억')
})
