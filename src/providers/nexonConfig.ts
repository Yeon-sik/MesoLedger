// This exact endpoint is also used to build connect-src for the static site.
export function relayConfig(url = '', siteKey = '') {
  const endpoint = url.trim()
  const turnstile = siteKey.trim()
  if (!endpoint && !turnstile) return null
  if (!/^https:\/\/[a-zA-Z0-9.-]+\/equipment$/.test(endpoint) || new URL(endpoint).href !== endpoint)
    throw Error('PUBLIC_NEXON_RELAY_URL은 https://호스트/equipment 형식이어야 합니다.')
  if (turnstile && !/^[\w-]{1,128}$/.test(turnstile))
    throw Error('PUBLIC_TURNSTILE_SITE_KEY 형식을 확인하세요.')
  return { endpoint, turnstile }
}

export const publicRelay = relayConfig(
  import.meta.env?.PUBLIC_NEXON_RELAY_URL,
  import.meta.env?.PUBLIC_TURNSTILE_SITE_KEY,
)
