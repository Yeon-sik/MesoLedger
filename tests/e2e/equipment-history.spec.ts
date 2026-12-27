import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { exportBackup } from '../../src/database/backup'
import type { Data } from '../../src/domain/model'
import { kstTime } from '../../src/providers/privateHistory'
import { fixture, item, record, register } from '../unit/ledger-fixtures'
import { connectForLookup, mockNexon, personalKey, profile } from './nexon-mock'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const today = kstTime(Date.now()).slice(0, 10)
const purchaseDay = kstTime(Date.now() - 9 * 86400000).slice(0, 10)
const time = (clock: string) => new Date(purchaseDay + 'T' + clock + '+09:00').toISOString()
const weapon = '제네시스 스태프'
function star(id: string, clock: string, target = weapon, name = '유월') {
  return {
    id,
    character_name: name,
    world_name: '별빛',
    target_item: target,
    date_create: time(clock),
    before_starforce_count: 17,
    after_starforce_count: 18,
    item_upgrade_result: '성공',
  }
}
async function restore(page: Page, data: Data | string) {
  await page.goto('app/settings/')
  await page.getByLabel('JSON 복원').setInputFiles({
    name: 'equipment.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : exportBackup(data)),
  })
  await button(page, '교체하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('app/items/')
}
async function readFileHistory(page: Page, events: unknown[]) {
  await button(page, 'JSON 파일').click()
  await page.getByLabel('넥슨 강화 이력 JSON').setInputFiles({
    name: 'history.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ starforce_history: events })),
  })
  await button(page, '강화 내역 불러오기').click()
}
async function checkWidth(page: Page) {
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
    1,
  )
}

test('조회한 장비의 구매부터 보유 기간 대조, 명시적 비용 적용과 중복 방지까지 이어진다', async ({
  page,
}) => {
  const calls = await mockNexon(page, (path, url) => {
    if (path === 'character/basic') return profile('유월', '별빛')
    if (path === 'character/item-equipment')
      return {
        item_equipment: [
          {
            item_equipment_slot: '무기',
            item_name: weapon,
            starforce: '18',
            item_base_option: { base_equipment_level: '200' },
          },
        ],
      }
    if (!path.startsWith('history/')) return
    expect(url.searchParams.get('date')).toBe(today)
    const after = {
      ...star('private-win', '12:00:01'),
      starforce_event_list: [
        { destroy_decrease_rate: '30', starforce_event_range: '15,16,17,18,19,20,21' },
        { cost_discount_rate: '30', starforce_event_range: '0~29' },
      ],
    }
    if (path === 'history/starforce')
      return {
        starforce_history: [
          after,
          after,
          star('private-before', '11:59:59'),
          star('private-other', '12:30:00', '다른 무기'),
          star('private-alt', '12:31:00', weapon, '다른 캐릭터'),
        ],
      }
    if (path === 'history/cube')
      return {
        cube_history: [
          {
            id: 'private-cube',
            character_name: '유월',
            target_item: weapon,
            item_equipment_part: '스태프',
            date_create: time('12:01:00'),
            cube_type: '블랙 큐브',
          },
        ],
      }
    return { [path.slice(8).replace('-', '_') + '_history']: [] }
  })
  await restore(page, fixture())
  await button(page, '장비 조회').click()
  await connectForLookup(page)
  await expect(page.getByRole('region', { name: '메이플스토리 장비창' })).toContainText(weapon)
  await button(page, '장비 등록').click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByLabel('아이템명')).toHaveValue(weapon)
  await expect(modal.getByLabel('장비 레벨')).toHaveValue('200')
  await modal.getByLabel('발생 일시').fill(purchaseDay + 'T12:00:00')
  await modal.getByLabel('금액', { exact: true }).fill('30억')
  await button(page, '거래 저장').click()
  await expect(modal).toContainText('구매를 저장했습니다')
  await expect(modal).toContainText(purchaseDay + ' 12:00:00')
  await expect(modal.getByLabel('시작일')).toHaveValue(purchaseDay)
  await expect(modal.getByLabel('종료일')).toHaveValue(today)
  const history = () => calls.filter((p) => p.startsWith('history/'))
  expect(history()).toHaveLength(0)
  await button(page, '강화 내역 불러오기').click()
  await expect(modal).toContainText('적용 후보 2건')
  expect(history()).toHaveLength(4)
  for (const reason of ['구매 전 1건', '다른 캐릭터 1건', '다른 장비 1건', '중복 응답 1건'])
    await expect(modal).toContainText(reason)
  await expect(modal).not.toContainText('11:59:59')
  await expect(modal).not.toContainText('private-')
  await expect(modal.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(button(page, '0건 이 장비에 적용')).toBeDisabled()
  const starSection = modal.getByRole('region', { name: weapon + ' 스타포스' })
  await expect(starSection).toContainText('이벤트 30% 할인')
  await expect(starSection.getByLabel('사용 메소')).toHaveValue('91482020')
  await expect(modal.getByLabel('장비 레벨')).toHaveValue('200')
  await expect(modal).toContainText('적용 후 원가 3,000,000,000 메소')
  await button(page, '겹치지 않는 후보 선택').click()
  await expect(modal).toContainText('적용 후 원가 3,091,482,020 메소')
  await modal.getByLabel('장비 레벨').fill('160')
  await expect(starSection.getByLabel('사용 메소')).toHaveValue('46839170')
  await modal
    .getByRole('region', { name: weapon + ' 스타포스' })
    .getByLabel('사용 메소')
    .fill('2500만')
  await modal.getByLabel('장비 레벨').fill('250')
  await expect(starSection.getByLabel('사용 메소')).toHaveValue('2500만')
  await expect(starSection).toContainText('예상 178,675,210 메소')
  await expect(modal).toContainText('적용 후 원가 3,025,000,000 메소')
  await expect(modal.getByRole('status')).toContainText('사용 기록만 1건')
  const apply = button(page, '2건 이 장비에 적용')
  await expect(apply).toBeDisabled()
  await modal.getByLabel(/월드 정보가 없는 기록/).check()
  await apply.click()
  await expect(modal).toHaveCount(0)
  const card = page.getByRole('article')
  await expect(card).toContainText('넥슨 강화 이력 2건 · 금액 입력 1건')
  await expect(card).toContainText('30억 2,500만 메소')
  await expect(card).toContainText('블랙 큐브 · 1건')
  await button(page, '이 장비 강화 내역 대조').click()
  await button(page, '강화 내역 불러오기').click()
  await expect(modal).toContainText('이미 등록 2건')
  await expect(modal).toContainText('새로 적용할 내역이 없습니다')
  await expect(button(page, '0건 이 장비에 적용')).toBeDisabled()
  await button(page, '취소').click()
  await page.reload()
  await expect(card).toContainText('30억 2,500만 메소')
  await page.getByRole('link', { name: '데이터 관리', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, 'JSON 백업').click()
  const text = await readFile(await (await download).path(), 'utf8')
  expect(text).not.toContain(personalKey)
  expect(text).not.toMatch(/private-|item_equipment_part|다른 무기/)
  const book = JSON.parse(text) as Data
  expect(book.items[0].equipmentLevel).toBe(200)
  expect(text).not.toMatch(/starforce_event_list|등록 시 예상|base_equipment_level|cost_discount_rate/)
  expect(book.transactions).toHaveLength(3)
  expect(book.transactions.every((t) => t.itemId === book.items[0].id)).toBe(true)
  expect(
    book.transactions
      .filter((t) => t.enhanceFingerprint)
      .map((t) => t.amount)
      .sort(),
  ).toEqual(['0', '25000000'])
})

test('동명 장비와 수기 비용이 겹치면 모바일에서도 개별 확인이 필요하고 취소해도 구매는 남는다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const data = fixture()
  const one = item(data)
  const two = item(data)
  record(data, 'purchase', '100000000', { ...one, occurredAt: time('09:00:00') })
  record(data, 'purchase', '200000000', { ...two, occurredAt: time('10:00:00') })
  record(data, 'enhance', '5000000', { ...two, category: '수기 강화', occurredAt: time('10:01:00') })
  const calls = await mockNexon(page)
  await restore(page, data)
  const card = page.getByRole('article')
  await expect(card).toContainText('2억 500만 메소')
  const modal = page.getByRole('dialog')
  const compare = async () => {
    await button(page, '이 장비 강화 내역 대조').click()
    await checkWidth(page)
    const gap = await modal.evaluate((el) => {
      const footer = el.querySelector('.history-import > .actions')!
      return el.getBoundingClientRect().bottom - footer.getBoundingClientRect().bottom
    })
    expect(Math.abs(gap)).toBeLessThanOrEqual(2)
    await readFileHistory(page, [star('both', '10:02:00', '가상 장비')])
    await expect(modal).toContainText('같은 이름의 장비 2개')
    await expect(modal).toContainText('다른 장비 · 반지')
    await expect(modal).toContainText('이 장비 · 반지')
    await expect(button(page, '겹치지 않는 후보 선택')).toBeDisabled()
    await modal.getByText('수기 비용 1건 비교').click()
    await expect(modal).toContainText('수기 강화 · 5,000,000 메소')
    await expect(modal.getByLabel('사용 메소')).toBeDisabled()
    await modal.getByRole('checkbox', { name: '가상 장비' }).check()
    await modal.getByLabel('사용 메소').fill('100만')
    await expect(modal).toContainText('적용 후 원가 206,000,000 메소')
    await checkWidth(page)
  }
  await compare()
  await button(page, '취소').click()
  await expect(card).toContainText('2억 500만 메소')
  await expect(card).not.toContainText('넥슨 강화 이력')
  await compare()
  await button(page, '1건 이 장비에 적용').click()
  await expect(card).toContainText('2억 600만 메소')
  await page.getByRole('group', { name: '장비 목록' }).getByRole('button').nth(1).click()
  await expect(card).not.toContainText('넥슨 강화 이력')
  await expect(card).toContainText('1억 메소')
  expect(calls).toHaveLength(0)
})

test('이전·판매한 장비는 선택한 보유 구간만 대조하고 판매 이후의 비용은 저장하지 않는다', async ({
  page,
}) => {
  const data = fixture()
  const other = register(data, '이월')
  const gear = item(data)
  record(data, 'purchase', '100000000', { ...gear, occurredAt: time('08:00:00') })
  record(data, 'itemTransfer', '0', { ...gear, occurredAt: time('11:00:00'), toCharacterId: other.id })
  record(data, 'sale', '120000000', {
    ...gear,
    occurredAt: time('13:00:00'),
    characterId: other.id,
    accountId: other.accountId,
  })
  const calls = await mockNexon(page)
  await restore(page, data)
  await button(page, '이 장비 강화 내역 대조').click()
  const modal = page.getByRole('dialog')
  const period = modal.getByLabel('대조할 보유 기간')
  await expect(period.locator('option:checked')).toContainText('이월')
  await expect(modal.getByLabel('종료일')).toHaveValue(purchaseDay)
  await period.selectOption({ index: 1 })
  await expect(modal.getByRole('region', { name: '대조할 장비' })).toContainText('유월')
  await period.selectOption({ index: 0 })
  const event = (clock: string) => star(clock, clock, '가상 장비', '이월')
  await readFileHistory(page, ['10:59:59', '11:00:00', '13:00:00'].map(event))
  await expect(modal).toContainText('적용 후보 1건')
  await expect(modal).toContainText('보유 기간 밖 2건')
  await modal.getByLabel('사용 메소').fill('100만')
  await button(page, '1건 이 장비에 적용').click()
  await expect(page.getByRole('article')).toContainText('1,900만 메소')
  expect(calls).toHaveLength(0)
})

test('조회 기한이 지난 장비는 JSON으로만 대조하고 기록한 재화에 나중에 지출액을 붙여도 중복되지 않는다', async ({
  page,
}) => {
  const data = fixture()
  const gear = item(data)
  const old = '2021-02-10T12:00:00.000Z'
  record(data, 'purchase', '100000000', { ...gear, occurredAt: '2021-02-10T09:00:00.000Z' })
  record(data, 'discard', '0', { ...gear, occurredAt: '2021-03-10T09:00:00.000Z' })
  const calls = await mockNexon(page)
  await restore(page, data)
  const modal = page.getByRole('dialog')
  const entry = { ...star('old-star', '12:00:00', '가상 장비'), date_create: old }
  await button(page, '이 장비 강화 내역 대조').click()
  await expect(button(page, '넥슨 API')).toBeDisabled()
  await expect(modal).toContainText('조회 기한이 지났습니다')
  await readFileHistory(page, [entry])
  await button(page, '겹치지 않는 후보 선택').click()
  await button(page, '1건 이 장비에 적용').click()
  const card = page.getByRole('article')
  await expect(card).toContainText('사용 기록만 1건')
  await card.getByRole('button', { name: /전체 이력/ }).click()
  await card
    .getByRole('listitem')
    .filter({ hasText: '사용 기록만' })
    .getByRole('button', { name: '거래 수정' })
    .click()
  await modal.getByLabel('단가', { exact: true }).fill('10000000')
  await button(page, '거래 저장').click()
  await expect(card).toContainText('넥슨 강화 이력 1건 · 금액 입력 1건')
  await expect(card).toContainText('1억 1,000만 메소')
  await button(page, '이 장비 강화 내역 대조').click()
  await readFileHistory(page, [entry])
  await expect(modal).toContainText('이미 등록 1건')
  expect(calls).toHaveLength(0)
})

test('기존 장비의 레벨과 할인을 보완하고 재확인한 예상액만 기록해 백업 복원 후에도 중복을 막는다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const data = fixture()
  const gear = item(data)
  record(data, 'purchase', '100000000', { ...gear, occurredAt: time('09:00:00') })
  const calls = await mockNexon(page)
  await restore(page, data)
  const attempt = {
    ...star('private-estimate', '12:00:00', '가상 장비'),
    before_starforce_count: 16,
    after_starforce_count: 16,
    item_upgrade_result: '실패(유지)',
    destroy_defence: '파괴 방지 적용',
    starforce_event_list: [
      { cost_discount_rate: '30', starforce_event_range: '0~29' },
      { recovery_cost_discount_rate: '20' },
    ],
  }
  const modal = page.getByRole('dialog')
  await button(page, '이 장비 강화 내역 대조').click()
  await readFileHistory(page, [attempt])
  const price = modal.getByLabel('사용 메소')
  const level = modal.getByLabel(/장비 레벨/)
  const consent = modal.getByLabel(/자동 계산한 1건의 예상 비용/)
  await expect(price).toHaveValue('')
  await expect(modal).toContainText('장비 레벨을 입력하면')
  await button(page, '겹치지 않는 후보 선택').click()
  const apply = button(page, '1건 이 장비에 적용')
  await level.fill('999')
  await expect(apply).toBeDisabled()
  await level.fill('200')
  await expect(price).toHaveValue('226798920')
  await expect(apply).toBeDisabled()
  await consent.check()
  await expect(apply).toBeEnabled()
  await modal.getByLabel('MVP 할인').selectOption('10')
  await expect(consent).not.toBeChecked()
  await expect(apply).toBeDisabled()
  await button(page, '금액 비우기').click()
  await modal.getByLabel('PC방 할인').selectOption('5')
  await expect(price).toHaveValue('')
  await expect(modal).toContainText('사용 기록만 1건')
  await button(page, '예상액 복원').click()
  await expect(price).toHaveValue('217978962')
  await expect(modal).toContainText('적용 후 원가 317,978,962 메소')
  await checkWidth(page)
  await consent.check()
  await apply.click()
  await expect(modal).toHaveCount(0)
  await button(page, '구매 정보 수정').click()
  await expect(level).toHaveValue('')
  await level.fill('250')
  await button(page, '거래 저장').click()
  await expect(modal).toHaveCount(0)
  await button(page, '메뉴 열기').click()
  await page.getByRole('link', { name: '데이터 관리', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, 'JSON 백업').click()
  const json = await readFile(await (await download).path(), 'utf8')
  const saved = JSON.parse(json) as Data
  expect(saved.items[0].equipmentLevel).toBe(250)
  expect(saved.transactions.find((tx) => tx.type === 'enhance')).toMatchObject({
    amount: '217978962',
    description: expect.stringMatching(/등록 시 예상 217,978,962 메소.*Lv. 200.*이벤트 30% 할인/),
  })
  expect(json).not.toMatch(/private-estimate|starforce_event_list|eventDiscount/)
  await restore(page, json)
  await button(page, '이 장비 강화 내역 대조').click()
  await readFileHistory(page, [attempt, star('new-id', '13:30:00', '가상 장비')])
  await expect(modal).toContainText('이미 등록 1건')
  await expect(level).toHaveValue('250')
  await expect(price).toHaveValue('255250300')
  await expect(modal).toContainText('적용 후 원가 317,978,962 메소')
  await button(page, '취소').click()
  expect(calls).toHaveLength(0)
})
