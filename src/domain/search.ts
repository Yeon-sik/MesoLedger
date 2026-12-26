const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'

function normalize(text: string) {
  return text.normalize().toLowerCase().replace(/\s/g, '')
}

export function matchesSearch(query: string, ...parts: string[]) {
  const needle = normalize(query)
  if (!needle) return true
  const text = normalize(parts.join(' '))
  if (text.includes(needle)) return true
  if (!/[ㄱ-ㅎ]/.test(needle)) return false
  return text
    .replace(/[가-힣]/g, (c) => initials[Math.floor((c.charCodeAt(0) - 0xac00) / 588)])
    .includes(needle)
}
