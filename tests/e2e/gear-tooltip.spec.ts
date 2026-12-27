import { expect, test, type Page } from '@playwright/test'
import { connectForLookup, mockNexon, profile } from './nexon-mock'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const character = '봄단풍'
const staff = {
  name: '아케인셰이드 스태프',
  icon: 'https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF',
}
test.beforeEach(async ({ page }) => {
  await page.route('https://open.api.nexon.com/static/**', (route) => route.abort())
  await mockNexon(page, (path, url) => {
    if (path === 'id') expect(url.searchParams.get('character_name')).toBe(character)
    if (path === 'character/basic') return profile(character)
    if (path === 'character/item-equipment')
      return {
        preset_no: 1,
        item_equipment: [
          {
            item_equipment_slot: '무기',
            item_equipment_part: '스태프',
            item_name: staff.name,
            item_icon: staff.icon,
            item_base_option: { base_equipment_level: '200', magic_power: '347' },
            item_add_option: { magic_power: '170' },
            item_etc_option: { magic_power: '99' },
            item_starforce_option: { magic_power: '142' },
            item_total_option: { magic_power: '758' },
            starforce: '22',
            starforce_scroll_flag: '0',
            scroll_upgrade: '9',
            scroll_upgradable_count: '0',
            scroll_resilience_count: '0',
            golden_hammer_flag: '1',
            potential_option_grade: '레전드리',
            potential_option_flag: 'false',
            potential_option_1: '마력 : +12%',
            potential_option_2: '보스 몬스터 공격 시 데미지 : +35%',
            additional_potential_option_grade: '유니크',
            additional_potential_option_flag: 'false',
            additional_potential_option_1: 'INT : +6%',
          },
        ],
      }
  })
  await page.goto('app/items/')
  await page.getByLabel('미리 볼 닉네임').fill(character)
  await button(page, '장비 조회').click()
  await connectForLookup(page)
  await expect(page.locator('.equip-look')).toContainText(character)
})

test('장비 툴팁을 확인한 뒤 구매와 강화 비용을 한 번에 저장하고 원가를 복원한다', async ({ page }) => {
  const weapon = button(page, '무기')
  await expect(weapon).toHaveAttribute('data-equipped', 'true')
  await weapon.hover()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText(staff.name)
  await expect(tooltip).toContainText('22성')
  await expect(tooltip).toContainText(/마력[\s\S]*758[\s\S]*170/)
  await expect(tooltip).toContainText('잠재능력')
  await expect(tooltip).toContainText('마력 : +12%')
  await expect(tooltip).toContainText('보스 몬스터 공격 시 데미지 : +35%')
  await expect(tooltip).toContainText('에디셔널 잠재능력')
  await expect(tooltip).toContainText('INT : +6%')
  const stats = tooltip.locator('.tip-math span')
  await expect(stats).toHaveText(['347', '+142', '+99', '+170'])
  expect(await stats.evaluateAll((els) => els.map((el) => getComputedStyle(el).color))).toEqual([
    'rgb(255, 255, 255)',
    'rgb(255, 219, 16)',
    'rgb(194, 173, 255)',
    'rgb(43, 233, 174)',
  ])
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
  await button(page, '기계 심장').hover()
  await expect(tooltip).toBeHidden()
  await weapon.focus()
  await expect(tooltip).toBeVisible()
  await page.keyboard.press('Escape')

  await button(page, '이 캐릭터 등록').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('계정 이름').fill('주계정')
  await button(page, '캐릭터 저장').click()
  await expect(dialog).toBeHidden()
  await expect(button(page, '장비 등록')).toBeEnabled()
  await expect(page.locator('.equip-focus')).toContainText(staff.name)
  await button(page, '장비 등록').click()
  await expect(dialog.locator('.cost-preview')).toBeVisible()
  await expect(dialog.locator('.cost-preview')).toContainText('마력 : +12%')
  await expect(dialog.getByLabel('아이템명', { exact: true })).toHaveValue(staff.name)
  await dialog.getByLabel('금액', { exact: true }).fill('30억')
  await button(page, '잠재능력').click()
  const prices = dialog.getByLabel('단가', { exact: true })
  await prices.fill('4억')
  await button(page, '주문서').click()
  await button(page, '주문의 흔적').click()
  await expect(prices).toHaveCount(2)
  await prices.nth(1).fill('2000')
  await dialog.getByLabel('수량', { exact: true }).nth(1).fill('10000')
  await button(page, '거래 저장').click()
  await expect(dialog).toContainText('구매를 저장했습니다')
  await button(page, '나중에').click()
  await expect(dialog).toHaveCount(0)
  const card = page.locator('.gear-card').filter({ hasText: staff.name })
  await expect(card).toContainText('34억 2,000만 메소')
  await page.goto('app/transactions/')
  const transactions = page.locator('.tx-table tbody tr')
  await expect(transactions).toHaveCount(3)
  await expect(transactions.filter({ hasText: '아이템 구매' })).toContainText('30억 메소')
  await expect(transactions.filter({ hasText: '잠재능력' })).toContainText('4억 메소')
  await expect(transactions.filter({ hasText: '주문의 흔적' })).toContainText('2,000만 메소')
  await page.goto('app/items/')
  await expect(card).toContainText('34억 2,000만 메소')
  // A full navigation clears the key. Reconnect before matching live gear to this asset.
  await button(page, '장비 조회').click()
  await connectForLookup(page)
  await expect(page.locator('.equip-focus')).toContainText(staff.name)
  await expect(card.getByRole('button', { name: '비용 추가', exact: true })).toBeEnabled()
  await card.getByRole('button', { name: '전체 이력 3건' }).click()
  const history = card.getByRole('listitem')
  await expect(history.filter({ hasText: '잠재능력' })).toContainText('4억 메소')
  await expect(history.filter({ hasText: '주문의 흔적' })).toContainText('2,000만 메소')
  const trace = history.filter({ hasText: '주문의 흔적' })
  await trace.getByRole('button', { name: '거래 수정' }).click()
  await expect(dialog.getByLabel('단가', { exact: true })).toHaveValue('2000')
  await dialog.getByLabel('수량', { exact: true }).fill('2만')
  await button(page, '거래 저장').click()
  await expect(card).toContainText('34억 4,000만 메소')
  await expect(trace).toContainText('2,000 메소 × 20,000')
  await trace.getByRole('button', { name: '거래 복제' }).click()
  await dialog.getByLabel('통화', { exact: true }).selectOption('MP')
  await dialog.getByLabel('수량', { exact: true }).fill('1')
  await button(page, '거래 저장').click()
  await expect(card.locator('.gear-expenses')).toContainText('2,000 MP')
  await expect(card).toContainText('34억 4,000만 메소')
  page.once('dialog', (d) => d.accept())
  await history.filter({ hasText: '2,000 MP' }).getByRole('button', { name: '거래 삭제' }).click()
  await expect(card.locator('.gear-expenses')).not.toContainText('2,000 MP')
  await button(page, '비용 추가').click()
  await button(page, '기타 비용').click()
  await dialog.getByLabel('비용 항목').fill('재료비')
  await dialog.getByLabel('통화', { exact: true }).selectOption('KRW')
  await dialog.getByLabel('단가', { exact: true }).fill('600')
  await dialog.getByLabel('수량', { exact: true }).fill('2')
  await button(page, '거래 저장').click()
  await expect(card.locator('.gear-expenses')).toContainText('1,200 원')
  await expect(card).toContainText('34억 4,000만 메소')
  await button(page, '직접 입력').click()
  await dialog.getByLabel('아이템명').fill('눈장식 테스트')
  await dialog.getByLabel('장비 부위', { exact: true }).fill('눈장식')
  await dialog.getByLabel('금액', { exact: true }).fill('0')
  await button(page, '거래 저장').click()
  await expect(page.locator('.gear-card')).toContainText('눈장식 테스트')
  await page.getByLabel('장비 검색').fill('눈장식')
  await button(page, '장비 등록').click()
  await dialog.getByLabel('장비 메모 (선택)').fill('구매 메모')
  await dialog.getByLabel('동일 장비 기록').selectOption({ index: 1 })
  await expect(dialog.getByLabel('금액', { exact: true })).toHaveCount(0)
  await dialog.getByLabel('동일 장비 기록').selectOption({ index: 0 })
  await expect(dialog.getByLabel('장비 메모 (선택)')).toHaveValue('구매 메모')
  await dialog.getByLabel('동일 장비 기록').selectOption({ index: 1 })
  await button(page, '에디셔널 잠재능력').click()
  await dialog.getByLabel('단가', { exact: true }).fill('1억')
  await button(page, '거래 저장').click()
  await expect(card).toContainText('35억 4,000만 메소')
  await expect(page.locator('.gear-list button')).toHaveCount(2)
})

test.describe('터치 장비창', () => {
  test.use({ hasTouch: true, viewport: { width: 340, height: 720 }, reducedMotion: 'reduce' })
  test('아바타 위에 프로필을 표시하고 터치로 옵션을 연다', async ({ page }) => {
    const look = page.locator('.equip-look')
    await expect(look.locator('.equip-character > *')).toHaveText([character, 'Lv. 275 · 루나', '비숍'])
    await button(page, '무기').tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('에디셔널 잠재능력')
    await button(page, '닫기').tap()
    await button(page, '이 캐릭터 등록').tap()
    await dialog.getByLabel('계정 이름').fill('주계정')
    await button(page, '캐릭터 저장').tap()
    await expect(dialog).toBeHidden()
    await expect(button(page, '장비 등록')).toBeEnabled()
    await expect(page.locator('.equip-focus')).toContainText(staff.name)
    await button(page, '무기').tap()
    await dialog.getByRole('button', { name: '장비 등록' }).tap()
    await button(page, '장비 옵션 펼치기').tap()
    await expect(dialog.locator('.tip-potential').last()).toBeVisible()
    await button(page, '장비 옵션 접기').tap()
    await button(page, '주문서').tap()
    await button(page, '주문의 흔적').tap()
    expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
    await button(page, '취소').tap()
    await expect(page.locator('.gear-card')).toHaveCount(0)
  })
})
