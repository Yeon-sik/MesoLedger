// Build-only. A separate reviewed, consent-aware provider is required to serve ads.
export type AdConfig = { enabled: boolean; publisher: string; productionOrigin: string }
export type AdSlot = { placement: 'guide-footer'; element: HTMLElement }
export interface AdProvider {
  mount(slot: AdSlot, config: AdConfig, consented: boolean): void
}
export const disabledAds: AdProvider = { mount() {} }
export function authorizedPublisher(config: AdConfig, origin: string, base: string) {
  const { publisher } = config
  if (
    !config.enabled ||
    !/^pub-\d{16}$/.test(publisher) ||
    origin !== config.productionOrigin ||
    base !== '/'
  )
    return null
  const url = new URL(origin)
  if (url.protocol !== 'https:' || /(^|\.)(github\.io|pages\.dev|localhost|local)$/.test(url.hostname))
    return null
  return publisher
}
