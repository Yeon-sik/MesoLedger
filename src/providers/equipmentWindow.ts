import type { Gear } from './equipment'

// Column, row in the EQUIPMENT window, starting at the top left.
export const boardSlots = [
  ['반지1', 'RING 1', 1, 1],
  ['얼굴장식', 'FACE', 2, 1],
  ['모자', 'HAT', 6, 1],
  ['망토', 'CAPE', 7, 1],
  ['반지2', 'RING 2', 1, 2],
  ['눈장식', 'EYE', 2, 2],
  ['상의', 'TOP', 6, 2],
  ['장갑', 'GLOVE', 7, 2],
  ['반지3', 'RING 3', 1, 3],
  ['펜던트', 'PENDANT', 2, 3],
  ['하의', 'BOTTOM', 6, 3],
  ['신발', 'SHOES', 7, 3],
  ['반지4', 'RING 4', 1, 4],
  ['펜던트2', 'PENDANT 2', 2, 4],
  ['어깨장식', 'SHOULDER', 6, 4],
  ['뱃지', 'BADGE', 7, 4],
  ['벨트', 'BELT', 1, 5],
  ['귀고리', 'EARRING', 2, 5],
  ['무기', 'WEAPON', 3, 5],
  ['보조무기', 'SUB', 4, 5],
  ['엠블렘', 'EMBLEM', 5, 5],
  ['안드로이드', 'ANDROID', 6, 5],
  ['기계 심장', 'HEART', 7, 5],
  ['포켓 아이템', 'POCKET', 1, 6],
  ['훈장', 'MEDAL', 7, 6],
] as const

const normalize = (slot: string) => slot.replace(/\s+/g, '')
const slots = new Map<string, string>(boardSlots.map(([slot]) => [normalize(slot), slot]))
const aliases = new Map([
  ['반지', '반지1'],
  ['펜던트1', '펜던트'],
  ['귀걸이', '귀고리'],
  ['배지', '뱃지'],
  ['한벌옷', '상의'],
  ['방패', '보조무기'],
  ['보조', '보조무기'],
  ['하트', '기계 심장'],
  ['포켓', '포켓 아이템'],
  ['숄더', '어깨장식'],
])
export function groupEquipment(items: Gear[]) {
  const board = new Map<string, Gear>()
  const extra: Gear[] = []
  for (const item of items) {
    const key = normalize(item.slot)
    const slot = slots.get(key) ?? aliases.get(key)
    if (slot && !board.has(slot)) board.set(slot, item)
    else extra.push(item)
  }
  return { board, extra }
}

const lookBase = 'https://open.api.nexon.com/static/maplestory/character/look/'
export function avatarSource(url?: string | null) {
  if (
    url?.startsWith(lookBase) &&
    /^[A-Za-z0-9_-]{1,2048}(?:\?[a-zA-Z0-9_=&-]{1,160})?$/.test(url.slice(lookBase.length))
  )
    return url
}
