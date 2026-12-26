// Public item_icon URLs attributed in docs/NEXON.md. Do not build an ID from user input.
export const iconBase = 'https://open.api.nexon.com/static/maplestory/item/icon/'
type IconEntry = [slot: string, name: string, id: string]

const picker: IconEntry[] = [
  ['무기', '제네시스 투핸드소드', 'KELCJFIJ'],
  ['보조무기', '아스트라 아케인 실드', 'KEPLJGMJ'],
  ['모자', '에테르넬 나이트헬름', 'KEPCOOGB'],
  ['상의', '에테르넬 나이트아머', 'KEPGJDNC'],
  ['하의', '에테르넬 나이트팬츠', 'KEPEJFGE'],
  ['장갑', '아케인셰이드 나이트글러브', 'KEPKJBHE'],
  ['신발', '아케인셰이드 나이트슈즈', 'KEPFIGLJ'],
  ['망토', '아케인셰이드 나이트케이프', 'KEOCJOKB'],
  ['반지', '가디언 엔젤 링', 'KEODIEPC'],
  ['펜던트', '도미네이터 펜던트', 'KEOAJGLB'],
  ['벨트', '골든 클로버 벨트', 'KEOBJFJD'],
  ['귀고리', '데아 시두스 이어링', 'KEPBJFKA'],
]
const otherSlots: IconEntry[] = [
  ['한벌옷', '아케인셰이드 나이트슈트', 'KEPHIHIC'],
  ['엠블렘', '골드 메이플리프 엠블렘', 'KEOLLEOA'],
  ['어깨장식', '에테르넬 나이트숄더', 'KEOHJFPD'],
  ['얼굴장식', '루즈 컨트롤 머신 마크', 'KEPDJBND'],
  ['눈장식', '마력이 깃든 안대', 'KEPAJFJJ'],
  ['포켓 아이템', '저주받은 적의 마도서', 'KEOEJHGB'],
  ['뱃지', '창세의 뱃지', 'KEOKJFGE'],
  ['기계 심장', '페어리 하트', 'KEJFJHJI'],
  ['훈장', '칠요의 몬스터파커', 'KEOGJOMD'],
]
const variants: IconEntry[] = [
  ['무기', '제네시스 스태프', 'KEMKJFJF'],
  ['무기', '제네시스 가즈', 'KELFJFJE'],
  ['모자', '하이네스 던위치햇', 'KEPCIAHJ'],
  ['모자', '하이네스 워리어헬름', 'KEPCIAHG'],
  ['상의', '이글아이 워리어아머', 'KEPGJFLF'],
  ['하의', '트릭스터 워리어팬츠', 'KEPEJGIE'],
  ['망토', '앱솔랩스 메이지케이프', 'KEOCJAHF'],
  ['반지', '실버블라썸 링', 'KEODIGKI'],
  ['반지', '여명의 가디언 엔젤 링', 'KEODIEPH'],
  ['반지', '마이스터링', 'KEODIHLE'],
  ['반지', '거대한 공포', 'KEODIEOH'],
  ['반지', '리스트레인트 링', 'KEODIHHJ'],
  ['펜던트', '고통의 근원', 'KEOAJDNB'],
  ['펜던트', '데이브레이크 펜던트', 'KEOAJDKC'],
  ['벨트', '몽환의 벨트', 'KEOBJEOJ'],
  ['벨트', '분노한 자쿰의 벨트', 'KEOBJFHH'],
  ['귀고리', '커맨더 포스 이어링', 'KEPBJEPH'],
  ['귀고리', '에스텔라 이어링', 'KEPBJENB'],
]

export const pickerSlots = picker.map(([slot]) => slot)
export const equipmentSlots = [...pickerSlots, ...otherSlots.map(([slot]) => slot)]
const normalize = (s: string) => s.replace(/\s/g, '').toLowerCase()
const aliases = new Map([
  ['투구', '모자'],
  ['방패', '보조무기'],
  ['귀걸이', '귀고리'],
  ['목걸이', '펜던트'],
  ['보조', '보조무기'],
  ['숄더', '어깨장식'],
  ['배지', '뱃지'],
  ['포켓', '포켓아이템'],
  ['하트', '기계심장'],
])
const defaults = new Map([...picker, ...otherSlots].map((entry) => [normalize(entry[0]), entry]))
const items = new Map([...picker, ...otherSlots, ...variants].map((entry) => [normalize(entry[1]), entry]))

export function liveIcon(icon?: string | null) {
  if (icon?.startsWith(iconBase) && /^[A-Z]{8,16}$/.test(icon.slice(iconBase.length))) return icon
}

export function itemIcon(slot: string, name = '', fromApi?: string | null) {
  const src = liveIcon(fromApi)
  if (src) return { src, label: name }
  const key = normalize(slot).replace(/\d+$/, '')
  const canonical = aliases.get(key) ?? key
  const exact = items.get(normalize(name))
  if (exact) return { src: iconBase + exact[2], label: exact[1] }
  const representative =
    canonical === '무기' && /지팡이|스태프/.test(name)
      ? items.get(normalize('제네시스 스태프'))
      : defaults.get(canonical)
  if (!representative) return undefined
  return {
    src: iconBase + representative[2],
    label: representative[0] + ' 대표 아이콘 · ' + representative[1],
  }
}
