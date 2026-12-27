const invalid = '정수 또는 1억 5000만처럼 입력하세요. 쉼표는 세 자리마다 사용합니다.'
export function parseAmount(input: string): string {
  const raw = input.trim()
  if (!raw || raw.length > 60) throw new Error(invalid)
  let value: bigint
  if (/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(raw)) value = BigInt(raw.replaceAll(',', ''))
  else {
    const parts = /^(?:(\d+)억\s*)?(?:(\d+)만\s*)?(\d{1,4})?$/.exec(raw)
    if (!parts || (!parts[1] && !parts[2]) || (parts[1] && parts[2]?.length > 4)) throw new Error(invalid)
    value = BigInt(parts[1] || 0) * 100000000n + BigInt(parts[2] || 0) * 10000n + BigInt(parts[3] || 0)
  }
  if (value.toString().length > 30) throw new Error('30자리 이내의 금액을 입력하세요.')
  return value.toString()
}
// Keep the purchase total exact even when a bundle has no integer unit price.
export function itemPrice(amount: string, quantity: string, perUnit: boolean) {
  const paid = BigInt(parseAmount(amount))
  const count = BigInt(parseAmount(quantity))
  if (!paid || !count) throw Error('금액과 수량은 0보다 커야 합니다.')
  const total = perUnit ? paid * count : paid
  return {
    total: parseAmount(String(total)),
    unitPrice: total % count === 0n ? String(total / count) : undefined,
  }
}

export function formatAmount(value: string | bigint, unit: 'full' | 'compact' = 'full'): string {
  const n = BigInt(value)
  if (unit === 'full' || (n < 10000n && n > -10000n)) return n.toLocaleString('ko-KR')
  const v = n < 0n ? -n : n
  const nums = [v / 100000000n, (v / 10000n) % 10000n, v % 10000n]
  return (
    (n < 0n ? '-' : '') +
    nums
      .map((x, i) => (x ? x.toLocaleString('ko-KR') + ['억', '만', ''][i] : ''))
      .filter(Boolean)
      .join(' ')
  )
}
