import { expect, test, type Locator, type Page } from '@playwright/test'

import { connectForLookup, mockNexon } from './nexon-mock'
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })

async function openWithAccount(page: Page) {
  await page.goto('app/characters/')
  const modal = page.getByRole('dialog')
  await button(page, '계정 추가').click()
  await expect(modal.locator('input, select, textarea')).toHaveCount(1)
  await modal.getByLabel('계정 이름').fill('원래 계정')
  await button(modal, '계정 저장').click()
  await expect(button(page, '원래 계정')).toBeVisible()
  await button(page, '캐릭터 추가').click()
  return modal
}

test('캐릭터 추가 중 새 계정과 조회한 기본 정보를 함께 저장한다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const requests = await mockNexon(page, (path, url) => {
    if (path === 'id') expect(Object.fromEntries(url.searchParams)).toEqual({ character_name: '봄단풍' })
  })
  const modal = await openWithAccount(page)
  await button(modal, '계정 추가').click()
  await modal.getByLabel('계정 이름').fill('주간 보스 계정')
  await modal.getByLabel('분류').selectOption('주보캐')
  await modal.getByLabel('메모 (선택)').fill('목요일 정산')
  await modal.getByLabel('닉네임').fill('봄단풍')
  await button(modal, '넥슨 캐릭터 검색').click()
  await connectForLookup(page)
  await expect(button(modal, '정보 적용')).toBeVisible()
  expect(requests).toEqual(['notice', 'id', 'character/basic'])
  await expect(modal.getByLabel('월드')).toHaveValue('')
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await button(modal, '정보 적용').click()
  await expect(modal.getByLabel('닉네임')).toHaveValue('봄단풍')
  await expect(modal.getByLabel('월드')).toHaveValue('루나')
  await expect(modal.getByLabel('직업')).toHaveValue('비숍')
  await expect(modal.getByLabel('레벨')).toHaveValue('275')
  await expect(modal.getByLabel('분류')).toHaveValue('주보캐')
  await expect(modal.getByLabel('메모 (선택)')).toHaveValue('목요일 정산')
  await button(modal, '캐릭터 저장').click()
  const card = page.getByRole('article').filter({ hasText: '봄단풍' })
  await expect(card).toContainText('주간 보스 계정 · 루나 · 비숍')
  await page.reload()
  await expect(card).toContainText('주보캐')
  await expect(card).toContainText('275')
  await button(page, '원래 계정').click()
  await expect(card).toHaveCount(0)
  await button(page, '주간 보스 계정').click()
  await button(card, '수정').click()
  await expect(modal.getByLabel('메모 (선택)')).toHaveValue('목요일 정산')
})

test('중복 계정으로 저장을 거절하고 취소하면 계정이나 캐릭터를 남기지 않는다', async ({ page }) => {
  const modal = await openWithAccount(page)
  await button(modal, '계정 추가').click()
  await modal.getByLabel('계정 이름').fill('원래 계정')
  await modal.getByLabel('닉네임').fill('가을단풍')
  await modal.getByLabel('월드').fill('루나')
  await modal.getByLabel('직업').fill('비숍')
  await button(modal, '캐릭터 저장').click()
  await expect(modal.getByRole('alert')).toContainText('이미 등록한 계정')
  await modal.getByLabel('계정 이름').fill('저장하지 않을 계정')
  await button(modal, '취소').click()
  await page.reload()
  await expect(button(page, '원래 계정')).toBeVisible()
  await expect(button(page, '저장하지 않을 계정')).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(0)
})

test('조회 연결에 실패해도 닉네임을 유지하고 기존 계정에 직접 등록한다', async ({ page }) => {
  await mockNexon(page, (_path, _url, route) => route.abort())
  const modal = await openWithAccount(page)
  await modal.getByLabel('닉네임').fill('여름단풍')
  await button(modal, '넥슨 캐릭터 검색').click()
  await connectForLookup(page)
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(modal.getByLabel('닉네임')).toHaveValue('여름단풍')
  await modal.getByLabel('월드').fill('스카니아')
  await modal.getByLabel('직업').fill('아델')
  await button(modal, '캐릭터 저장').click()
  await expect(page.getByRole('article')).toContainText('원래 계정 · 스카니아 · 아델')
})

test('새 계정을 추가한 직후 닉네임으로 이동하면 포커스가 계정 이름으로 돌아가지 않는다', async ({
  page,
}) => {
  const modal = await openWithAccount(page)
  // Change focus before the next frame, even on machines where separate actions take longer.
  const focus = await button(modal, '계정 추가').evaluate(async (trigger: HTMLButtonElement) => {
    const form = trigger.form!
    trigger.click()
    await Promise.resolve()
    const account = form.querySelector<HTMLInputElement>('input[name="alias"]')!
    const nickname = form.querySelector<HTMLInputElement>('input[name="name"]')!
    const initial = document.activeElement === account
    nickname.focus()
    await new Promise(requestAnimationFrame)
    return { initial, stayed: document.activeElement === nickname }
  })
  expect(focus).toEqual({ initial: true, stayed: true })
})

test('닉네임 변경 시 이전 결과를 지우고 기존 계정으로 돌아갈 수 있다', async ({ page }) => {
  await mockNexon(page)
  const modal = await openWithAccount(page)
  await button(modal, '계정 추가').click()
  await modal.getByLabel('계정 이름').fill('임시 계정')
  const name = modal.getByLabel('닉네임')
  await name.fill('달빛단풍')
  await expect(modal.getByLabel('계정 이름')).toHaveValue('임시 계정')
  await expect(name).toHaveValue('달빛단풍')
  await name.press('Enter')
  await connectForLookup(page)
  await expect(button(modal, '정보 적용')).toBeVisible()
  await name.fill('햇빛단풍')
  await expect(button(modal, '정보 적용')).toHaveCount(0)
  await button(modal, '기존 계정').click()
  await modal.getByLabel('월드').fill('루나')
  await modal.getByLabel('직업').fill('아델')
  await button(modal, '캐릭터 저장').click()
  await expect(page.getByRole('article')).toContainText('원래 계정 · 루나 · 아델')
  await expect(button(page, '임시 계정')).toHaveCount(0)
})

test('장비 검색에서 기본 정보만 넘겨받아 첫 계정에 등록한다', async ({ page }) => {
  await mockNexon(page)
  await page.goto('app/characters/')
  await button(page, '넥슨 캐릭터 검색').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('검색할 닉네임').fill('별단풍')
  await modal.getByLabel('비교 기간').selectOption('current')
  await button(modal, '장비 조회').click()
  await connectForLookup(page)
  await button(modal, '이 캐릭터 추가').click()
  await expect(modal.getByLabel('닉네임')).toHaveValue('별단풍')
  await expect(modal.getByLabel('레벨')).toHaveValue('275')
  await modal.getByLabel('계정 이름').fill('첫 계정')
  await button(modal, '계정 추가').click()
  await expect(modal.getByLabel('닉네임')).toBeFocused()
  await button(modal, '이름 수정').click()
  await modal.getByLabel('계정 이름').fill('주계정')
  await button(modal, '캐릭터 저장').click()
  await expect(page.getByRole('article')).toContainText('주계정 · 루나 · 비숍')
})
