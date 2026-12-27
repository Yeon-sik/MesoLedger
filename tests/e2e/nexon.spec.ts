import { mockNexon, connectForLookup } from './nexon-mock'
import { test, expect } from '@playwright/test'
test('캐릭터 장비 검색과 날짜별 변동, 기록 분리', async ({ page }) => {
  const icon = 'https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF'
  const requests: string[] = []
  await page.route('https://open.api.nexon.com/**', (route) => {
    requests.push(route.request().url())
    expect(route.request().headers()['referer']).toBeUndefined()
    return route.abort()
  })
  let dates = 0
  const calls = await mockNexon(page, (path, url, route) => {
    if (path === 'id') expect(url.searchParams.get('character_name')).toBe('별빛나래')
    if (path !== 'character/item-equipment') return
    const historical = url.searchParams.has('date')
    if (historical && ++dates === 2)
      return route.fulfill({ status: 400, json: { error: { name: 'OPENAPI00004' } } })
    return {
      item_equipment: [
        {
          item_name: '테스트 무기',
          item_equipment_slot: '무기',
          item_icon: icon,
          starforce: historical ? '17' : '22',
        },
      ],
    }
  })
  await page.goto('app/characters/?demo=1')
  await page.getByRole('article').filter({ hasText: '별빛나래' }).getByText('장비 정보').click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('combobox', { name: '비교 기간' }).selectOption('week')
  expect(calls).toHaveLength(0)
  await modal.getByText('장비 조회', { exact: true }).click()
  await connectForLookup(page)
  await expect(modal).toContainText('17 → 22')
  await expect(modal.locator('.gear-fallback')).toHaveText('무기')
  expect(requests).toContain(icon)
  await expect(modal).toContainText('비교를 건너')
  expect(calls).toHaveLength(11)
  expect(dates).toBe(7)
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: '대시보드' }).click()
  await expect(page.locator('.ml-stat').filter({ hasText: '장비 취득·강화 원가' })).toContainText('156억')
})
