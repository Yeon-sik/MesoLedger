import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

const origins = new Set(['https://yeon-sik.github.io', 'http://localhost:4321', 'http://127.0.0.1:4321'])
const input = z.strictObject({
  name: z.string().trim().min(1).max(40),
  dates: z.array(z.iso.date()).max(7),
  profileOnly: z.boolean().optional(),
  equipmentWindow: z.boolean().optional(),
})
const identity = z.object({ ocid: z.string().min(1) })
const profile = z.object({
  character_name: z.string(),
  world_name: z.string(),
  character_class: z.string(),
  character_level: z.number(),
  character_image: z.string().nullish(),
})
const optionValue = z.union([z.string(), z.number()])
const optionText = optionValue.transform(String).nullish()
const optionFlag = z.union([optionValue, z.boolean()]).transform(String).nullish()
const optionStats = z.record(z.string(), optionValue.nullable()).nullish()
const comparisonItem = z.object({
  item_equipment_slot: z.string().min(1),
  item_name: z.string().min(1),
  item_icon: z.string().nullish(),
  starforce: optionText,
  scroll_upgrade: optionText,
  potential_option_grade: optionText,
  additional_potential_option_grade: optionText,
  potential_option_1: optionText,
  potential_option_2: optionText,
  potential_option_3: optionText,
  additional_potential_option_1: optionText,
  additional_potential_option_2: optionText,
  additional_potential_option_3: optionText,
  item_total_option: optionStats,
  item_add_option: optionStats,
  soul_name: z.string().nullish(),
  soul_option: z.string().nullish(),
})
const windowItem = comparisonItem.extend({
  item_equipment_part: z.string().nullish(),
  cuttable_count: optionText,
  equipment_level_increase: optionText,
  item_base_option: optionStats,
  item_etc_option: optionStats,
  item_starforce_option: optionStats,
  item_exceptional_option: optionStats,
  starforce_scroll_flag: optionFlag,
  scroll_upgradable_count: optionText,
  scroll_resilience_count: optionText,
  golden_hammer_flag: optionFlag,
  potential_option_flag: optionFlag,
  additional_potential_option_flag: optionFlag,
})
const equipment = z.object({
  preset_no: z.number().int().nullish(),
  item_equipment: z.array(comparisonItem).max(100),
})
const windowEquipment = equipment.extend({ item_equipment: z.array(windowItem).max(100) })

function tooltipStats(stats) {
  return Object.fromEntries(
    Object.entries(stats ?? {})
      .filter(([, value]) => value != null && value !== '')
      .map(([key, value]) => [key, String(value)]),
  )
}

function gearDetail(item) {
  const { base_equipment_level: level, ...base } = tooltipStats(item.item_base_option)
  const lines = (prefix) => [1, 2, 3].map((n) => item[prefix + n]).filter(Boolean)
  return {
    part: item.item_equipment_part ?? '',
    ...(item.cuttable_count && /^\d+$/.test(item.cuttable_count) && Number(item.cuttable_count) < 255
      ? { cuttableCount: item.cuttable_count }
      : {}),
    level: level ?? '',
    levelIncrease: item.equipment_level_increase ?? '',
    base,
    add: tooltipStats(item.item_add_option),
    etc: tooltipStats(item.item_etc_option),
    starforceOption: tooltipStats(item.item_starforce_option),
    exceptional: tooltipStats(item.item_exceptional_option),
    total: tooltipStats(item.item_total_option),
    starforce: item.starforce ?? '',
    starforceScrollFlag: item.starforce_scroll_flag ?? '',
    scrollUpgrade: item.scroll_upgrade ?? '',
    scrollUpgradableCount: item.scroll_upgradable_count ?? '',
    scrollResilienceCount: item.scroll_resilience_count ?? '',
    goldenHammerFlag: item.golden_hammer_flag ?? '',
    potentialGrade: item.potential_option_grade ?? '',
    potentialFlag: item.potential_option_flag ?? '',
    potential: lines('potential_option_'),
    additionalPotentialGrade: item.additional_potential_option_grade ?? '',
    additionalPotentialFlag: item.additional_potential_option_flag ?? '',
    additionalPotential: lines('additional_potential_option_'),
  }
}
const cashItems = z
  .array(
    z.object({
      cash_item_equipment_slot: z.string().min(1),
      cash_item_equipment_part: z.string().nullish(),
      cash_item_name: z.string().min(1),
      cash_item_icon: z.string().nullish(),
    }),
  )
  .max(100)
const cashEquipment = z
  .object({
    character_look_mode: z.string().nullish(),
    cash_item_equipment_base: cashItems.nullish(),
    additional_cash_item_equipment_base: cashItems.nullish(),
  })
  .transform((data) => {
    // Beta and Dress-Up use the alternate base. Presets may contain unworn items.
    const items =
      data.character_look_mode === '1'
        ? data.additional_cash_item_equipment_base
        : data.cash_item_equipment_base
    return items?.map((item) => ({
      slot: item.cash_item_equipment_slot,
      name: item.cash_item_name,
      icon: item.cash_item_icon,
      fields: item.cash_item_equipment_part ? { 부위: item.cash_item_equipment_part } : {},
    }))
  })
const androidEquipment = z.union([
  z.object({ android_name: z.null(), android_icon: z.null() }).transform(() => null),
  z
    .object({ android_name: z.string().min(1), android_icon: z.string().min(1) })
    .transform(({ android_name, android_icon }) => ({ name: android_name, icon: android_icon })),
])
class ApiError extends Error {}
export async function lookup(body, key, request = fetch, signal) {
  const { name, dates, profileOnly, equipmentWindow } = input.parse(body)
  if (equipmentWindow && (profileOnly || dates.length))
    throw new ApiError('현재 장비 창은 기본 정보 전용 조회나 날짜 비교와 함께 요청할 수 없습니다.')
  if (profileOnly && dates.length)
    throw new ApiError('캐릭터 기본 정보 조회에는 날짜를 지정할 수 없습니다.')
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
  if (new Set(dates).size !== dates.length || dates.some((d) => d >= today))
    throw new ApiError('한국 시간 기준 어제 이전의 날짜를 선택하세요.')
  if (!key) throw new ApiError('연결 프로그램에 NEXON_API_KEY가 설정되지 않았습니다.')
  async function get(path, params, schema) {
    const url = new URL('https://open.api.nexon.com/maplestory/v1/' + path)
    url.search = new URLSearchParams(params)
    const timeout = AbortSignal.timeout(8000)
    const r = await request(url, {
      headers: { 'x-nxopen-api-key': key },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    const json = await r.json()
    if (!r.ok) {
      const code = json?.error?.name
      if (r.status === 429 || code === 'OPENAPI00007')
        throw new ApiError('조회 한도를 초과했습니다. 잠시 후 다시 시도하세요.')
      if ([401, 403].includes(r.status) || ['OPENAPI00002', 'OPENAPI00003', 'OPENAPI00011'].includes(code))
        throw new ApiError('넥슨 키와 허용 IP, 이용 권한을 확인하세요.')
      if (params.date && r.status === 400 && ['OPENAPI00004', 'OPENAPI00009'].includes(code)) return null
      throw new ApiError('넥슨 조회 실패. 닉네임, 공개 여부와 키 설정을 확인하세요.')
    }
    return schema.parse(json)
  }
  const { ocid } = await get('id', { character_name: name }, identity)
  const basic = await get('character/basic', { ocid }, profile)
  const character = {
    name: basic.character_name,
    world: basic.world_name,
    job: basic.character_class,
    level: basic.character_level,
    ...(equipmentWindow && { image: basic.character_image }),
  }
  if (profileOnly) return { profile: character }
  const frames = []
  for (const day of ['', ...dates.sort().reverse()]) {
    const response = await get(
      'character/item-equipment',
      day ? { ocid, date: day } : { ocid },
      equipmentWindow ? windowEquipment : equipment,
    )
    frames.push({
      day,
      preset: response?.preset_no ?? null,
      items:
        response?.item_equipment.map((item) => {
          const stats = (o) =>
            Object.entries(o ?? {})
              .filter(([, v]) => v != null && v !== '0')
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => k + ' ' + v)
              .join(' · ')
          const potential = (prefix) =>
            ['grade', '1', '2', '3']
              .map((k) => item[prefix + k])
              .filter(Boolean)
              .join(' / ')
          return {
            slot: item.item_equipment_slot,
            name: item.item_name,
            icon: item.item_icon,
            ...(equipmentWindow && { grade: item.potential_option_grade, detail: gearDetail(item) }),
            fields: {
              스타포스: item.starforce ?? '',
              '주문서 강화': item.scroll_upgrade ?? '',
              잠재능력: potential('potential_option_'),
              에디셔널: potential('additional_potential_option_'),
              '추가 옵션': stats(item.item_add_option),
              '전체 옵션': stats(item.item_total_option),
              소울: [item.soul_name, item.soul_option].filter(Boolean).join(' '),
            },
          }
        }) ?? null,
    })
  }
  const result = { profile: character, frames }
  if (!equipmentWindow) return result
  // Missing means the optional endpoint was unavailable, [] / null means unequipped.
  const [cash, android] = await Promise.allSettled([
    get('character/cashitem-equipment', { ocid }, cashEquipment),
    get('character/android-equipment', { ocid }, androidEquipment),
  ])
  signal?.throwIfAborted()
  if (cash.status === 'fulfilled' && cash.value !== undefined) result.cash = cash.value
  if (android.status === 'fulfilled') result.android = android.value
  return result
}
export function createRelay(key, request = fetch) {
  let busy = false
  return createServer(async (req, res) => {
    const origin = req.headers.origin
    if (req.headers.host !== '127.0.0.1:4397' || !origins.has(origin) || req.url !== '/equipment') {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
      res.writeHead(400).end()
      return
    }
    if (busy) {
      res.writeHead(429).end(JSON.stringify({ error: '이미 조회 중입니다.' }))
      return
    }
    busy = true
    const stop = new AbortController()
    res.on('close', () => stop.abort())
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) throw Error()
      }
      res.end(JSON.stringify(await lookup(JSON.parse(body), key, request, stop.signal)))
    } catch (e) {
      res.writeHead(400).end(
        JSON.stringify({
          error: e instanceof ApiError ? e.message : '조회 실패. 연결 상태와 API 응답 형식을 확인하세요.',
        }),
      )
    } finally {
      busy = false
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync('.env.local')) process.loadEnvFile('.env.local')
  const key = process.env.NEXON_API_KEY?.trim()
  if (!key) {
    console.error('.env.local에 NEXON_API_KEY를 설정하세요.')
    process.exitCode = 1
  } else
    createRelay(key).listen(4397, '127.0.0.1', () =>
      console.log('넥슨 연결 준비 완료 · 캐릭터 관리에서 검색하세요. 종료는 Ctrl+C'),
    )
}
