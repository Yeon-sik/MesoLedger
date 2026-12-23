import { describe, it, expect } from 'vitest'
import { authorizedPublisher } from '../../src/providers/ads'
describe('광고 게이트', () => {
  const origin = 'https://ledger.example'
  const config = { enabled: true, publisher: 'pub-' + '1'.repeat(16), productionOrigin: origin }
  it('승인 설정과 루트 운영 출처가 모두 일치해야 한다', () => {
    expect(authorizedPublisher(config, origin, '/')).toBe(config.publisher)
    expect(authorizedPublisher({ ...config, enabled: false }, origin, '/')).toBeNull()
    expect(authorizedPublisher({ ...config, publisher: '' }, origin, '/')).toBeNull()
    expect(authorizedPublisher(config, origin, '/MesoLedger/')).toBeNull()
    for (const url of ['http://localhost', 'https://site.pages.dev', 'https://site.github.io'])
      expect(authorizedPublisher({ ...config, productionOrigin: url }, url, '/')).toBeNull()
  })
})
