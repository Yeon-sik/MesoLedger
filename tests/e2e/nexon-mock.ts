import { expect, type Page, type Route } from '@playwright/test'

export const personalKey = 'live_' + 'synthetic01'.repeat(6)
export const api = 'https://open.api.nexon.com/maplestory/v1/'
export type MockReply = (path: string, url: URL, route: Route) => unknown

export async function mockNexon(page: Page, reply?: MockReply) {
  const paths: string[] = []
  await page.route(api + '**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.slice('/maplestory/v1/'.length)
    expect(request.method()).toBe('GET')
    expect(request.headers()['x-nxopen-api-key']).toBe(personalKey)
    expect(request.headers().referer).toBeUndefined()
    expect(request.postData()).toBeNull()
    expect(url.href).not.toContain(personalKey)
    paths.push(path)
    if (path === 'notice') {
      expect(url.search).toBe('')
      return route.fulfill({ json: { notice: [] } })
    }
    const value = reply?.(path, url, route)
    if (value instanceof Promise) return value
    if (value !== undefined) return route.fulfill({ json: value })
    if (path === 'id')
      return route.fulfill({ json: { ocid: 'id-' + url.searchParams.get('character_name') } })
    const name = url.searchParams.get('ocid')?.slice(3)
    if (path === 'character/basic') return route.fulfill({ json: profile(name!) })
    if (path === 'character/item-equipment') return route.fulfill({ json: { item_equipment: [] } })
    if (path === 'character/cashitem-equipment')
      return route.fulfill({ json: { cash_item_equipment_base: [] } })
    if (path === 'character/android-equipment')
      return route.fulfill({ json: { android_name: null, android_icon: null } })
    throw Error('Unexpected path: ' + path)
  })
  return paths
}

export function profile(name: string, world = '루나') {
  return { character_name: name, world_name: world, character_class: '비숍', character_level: 275 }
}

export async function connectForLookup(page: Page) {
  const dialog = page.getByRole('dialog', { name: '넥슨 API 연결', exact: true })
  await expect(dialog).toContainText('츄츄지지')
  await dialog.getByLabel('개인 API 키', { exact: true }).fill(personalKey)
  await dialog.getByRole('button', { name: '연결 후 조회' }).click()
  await expect(dialog).toHaveCount(0)
}
