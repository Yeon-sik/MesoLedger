import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { connectForLookup, mockNexon, personalKey } from './nexon-mock'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const launch = (page: Page) => button(page, 'API로 캐릭터 등록')
const group = (page: Page, id: number) =>
  page.getByRole('dialog').getByRole('region', { name: '메이플 계정 ' + id, exact: true })
const entry = (name: string, level: number, world = '루나', job = '비숍') => ({
  character_name: name,
  character_level: level,
  world_name: world,
  character_class: job,
  ocid: 'hidden-ocid-' + name,
})
const accounts = {
  account_list: [
    {
      account_id: 'hidden-game-id-1',
      character_list: [
        entry('새벽별', 282),
        entry('바람송이', 253, '스카니아', '아델'),
        entry('새벽별', 282),
      ],
    },
    {
      account_id: 'hidden-game-id-2',
      character_list: [entry('저녁달', 279, '엘리시움', '팔라딘'), entry('작은불꽃', 231)],
    },
  ],
}
async function backup(page: Page) {
  await page.getByRole('link', { name: '데이터 관리', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, 'JSON 백업').click()
  return readFile(await (await download).path(), 'utf8')
}

test('기존 키로 계정별 캐릭터를 골라 저장하고 재조회와 백업에서 중복 및 개인 식별자를 제외한다', async ({
  page,
}) => {
  const calls = await mockNexon(page, (path, url) => {
    expect(path).toBe('character/list')
    expect(url.search).toBe('')
    return accounts
  })
  await page.goto('app/')
  await launch(page).click()
  await expect(page.getByRole('dialog')).toContainText('보유 캐릭터')
  expect(calls).toEqual([])
  await connectForLookup(page)
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('캐릭터 4명')
  expect(calls).toEqual(['notice', 'character/list'])
  await expect(modal).not.toContainText('hidden-')
  await expect(modal.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await group(page, 1).getByRole('button', { name: '전체 선택' }).click()
  await expect(group(page, 2).getByRole('checkbox', { checked: true })).toHaveCount(0)
  await modal.getByLabel('가져올 캐릭터 검색').fill('ㅍㄹㄷ')
  await expect(modal.getByRole('checkbox')).toHaveCount(1)
  await group(page, 2).getByRole('button', { name: '검색 결과 선택' }).click()
  await button(page, '3명 등록 설정').click()
  await group(page, 1).getByLabel('새 계정 이름').fill('모험가')
  await group(page, 2).getByLabel('새 계정 이름').fill('모험가')
  await modal.getByLabel('새벽별 분류').selectOption('본캐')
  await modal.getByLabel('저녁달 분류').selectOption('주보캐')
  await button(page, '3명 장부에 등록').click()
  await expect(modal.getByRole('alert')).toContainText('이미 등록한 계정')
  await group(page, 2).getByLabel('새 계정 이름').fill('보스용')
  await button(page, '선택 변경').click()
  await modal.getByLabel('가져올 캐릭터 검색').clear()
  await expect(modal.getByRole('checkbox', { checked: true })).toHaveCount(3)
  await button(page, '3명 등록 설정').click()
  await expect(group(page, 2).getByLabel('새 계정 이름')).toHaveValue('보스용')
  await expect(modal.getByLabel('새벽별 분류')).toHaveValue('본캐')
  await button(page, '3명 장부에 등록').click()
  await expect(modal).toHaveCount(0)
  await expect(page).toHaveURL(/app\/characters\/$/)
  await expect(page.getByRole('article')).toHaveCount(3)
  await button(page, '보스용').click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('저녁달')
  const text = await backup(page)
  expect(text).not.toContain(personalKey)
  expect(text).not.toMatch(/hidden-|ocid|account_id|작은불꽃/)
  const book = JSON.parse(text)
  expect(book.accounts).toHaveLength(2)
  expect(book.characters).toHaveLength(3)
  expect(book.wallets).toHaveLength(9)
  expect(book.characters[0]).toMatchObject({ name: '새벽별', role: '본캐', level: 282 })
  expect(book.characters[2]).toMatchObject({ name: '저녁달', role: '주보캐' })
  await launch(page).click()
  await expect(modal).toContainText('이미 등록 3명')
  await expect(modal.getByRole('checkbox', { disabled: true })).toHaveCount(3)
  await group(page, 2).getByRole('button', { name: '전체 선택' }).click()
  await button(page, '1명 등록 설정').click()
  await expect(group(page, 2).getByLabel('장부 계정').locator('option:checked')).toHaveText('보스용')
  await expect(group(page, 2)).toContainText('이미 등록한 캐릭터와 같은 계정')
  await button(page, '1명 장부에 등록').click()
  await expect(page.getByRole('article')).toContainText('작은불꽃')
  await button(page, '전체 계정 보기').click()
  await expect(page.getByRole('article')).toHaveCount(4)
  expect(calls).toEqual(['notice', 'character/list', 'character/list'])
  await page.reload()
  await expect(page.getByRole('article')).toHaveCount(4)
  await launch(page).click()
  await expect(modal.getByLabel('개인 API 키', { exact: true })).toHaveValue('')
  expect(calls).toHaveLength(3)
})

test('모바일에서 페이지를 넘겨도 계정별 선택이 유지되고 취소하면 새 계정을 만들지 않는다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const calls = await mockNexon(page, () => ({
    account_list: [
      {
        account_id: 'hidden-1',
        character_list: Array.from({ length: 34 }, (_, i) =>
          entry('단풍캐릭터' + i, 289 - i, '챌린저스 월드 시즌 3', '아크메이지(썬,콜)'),
        ),
      },
      accounts.account_list[1],
    ],
  }))
  await page.goto('app/characters/')
  await launch(page).click()
  await connectForLookup(page)
  const dialog = page.getByRole('dialog')
  const checkWidth = async () =>
    expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  await group(page, 1).getByRole('checkbox', { name: '단풍캐릭터0 · 챌린저스 월드 시즌 3' }).check()
  await checkWidth()
  await button(page, '다음 페이지').click()
  await group(page, 1).getByRole('checkbox', { name: '단풍캐릭터31 · 챌린저스 월드 시즌 3' }).check()
  await button(page, '이전 페이지').click()
  await expect(group(page, 1).getByRole('checkbox', { checked: true })).toHaveCount(1)
  await button(page, '2명 등록 설정').click()
  await expect(dialog).toContainText('단풍캐릭터31')
  await expect(group(page, 2)).toHaveCount(0)
  await checkWidth()
  await button(page, '취소').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/게임 계정 0/)).toBeVisible()
  expect(calls).toHaveLength(2)
})

test('목록 실패, 빈 계정과 재시도를 구분하며 키를 연결하는 것만으로는 목록을 조회하지 않는다', async ({
  page,
}) => {
  let attempt = 0
  const calls = await mockNexon(page, (path, _url, route) => {
    expect(path).toBe('character/list')
    attempt++
    if (attempt === 1) return route.fulfill({ status: 403, json: { error: { message: personalKey } } })
    return attempt === 2 ? { account_list: [] } : accounts
  })
  await page.goto('app/settings/')
  await button(page, '개인 키 연결').click()
  await page.getByLabel('개인 API 키', { exact: true }).fill(personalKey)
  await button(page, '연결 확인').click()
  await expect(page.getByText('이 탭에서 연결됨')).toBeVisible()
  expect(calls).toEqual(['notice'])
  await launch(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('권한')
  await expect(dialog).not.toContainText(personalKey)
  await button(page, '다시 조회').click()
  await expect(dialog).toContainText('캐릭터가 없습니다')
  await button(page, '다시 조회').click()
  await expect(dialog.getByRole('checkbox')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await button(page, '연결 해제').click()
  await launch(page).click()
  await expect(dialog).toContainText('츄츄지지')
  expect(calls).toHaveLength(4)
})

test('장비 화면에서 닫은 조회 결과를 무시하고 데모 장부에는 등록 경로를 제공하지 않는다', async ({
  page,
}) => {
  const gate = Promise.withResolvers<void>()
  const start = Promise.withResolvers<void>()
  const calls = await mockNexon(page, async (_path, _url, route) => {
    start.resolve()
    await gate.promise
    await route.fulfill({ json: accounts }).catch(() => undefined)
  })
  await page.goto('app/items/')
  await launch(page).click()
  await connectForLookup(page)
  await start.promise
  await button(page, '취소').click()
  gate.resolve()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('app/characters/?demo=1')
  await expect(button(page, '캐릭터 추가')).toBeVisible()
  await expect(launch(page)).toHaveCount(0)
  expect(calls).toHaveLength(2)
})
