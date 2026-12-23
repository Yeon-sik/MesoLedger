export const base = import.meta.env.BASE_URL.replace(/\/?$/, '/')
export const href = (path = '') => base + path.replace(/^\//, '')
export const appPages = {
  '': '대시보드',
  characters: '캐릭터 관리',
  transactions: '거래 장부',
  items: '장비 자산',
  time: '시간·PC방',
  analytics: '수익성 분석',
  scenarios: '투자 시뮬레이터',
  settings: '데이터 관리',
} as const
export type Page = keyof typeof appPages
export const appUrl = (page: string, demo = false) =>
  href('app/' + (page ? page + '/' : '') + (demo ? '?demo=1' : ''))
