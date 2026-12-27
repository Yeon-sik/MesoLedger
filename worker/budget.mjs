const DAY_MS = 86_400_000
const KST_OFFSET_MS = 9 * 3_600_000

function checkCount(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError('Invalid Nexon call budget')
  }
}

function denied(waitMs) {
  return { allowed: false, retryAfter: Math.ceil(waitMs / 1000) }
}

// One instance per global Durable Object. Keep the read/check/write synchronous:
// no other request can interleave a reservation before the SQLite write.
export class Budget {
  constructor(storage, { perSecond, perDay }) {
    checkCount(perSecond, 20)
    checkCount(perDay, 50_000)
    this.perSecond = perSecond
    this.perDay = perDay
    this.sql = storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS nexon_budget (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        last_ms INTEGER NOT NULL,
        utc_count INTEGER NOT NULL,
        kst_count INTEGER NOT NULL,
        recent TEXT NOT NULL
      )
    `)
  }

  reserve(cost, nowMs = Date.now()) {
    checkCount(cost, Math.min(this.perSecond, this.perDay))
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new RangeError('Invalid time')
    const [row] = this.sql.exec('SELECT * FROM nexon_budget WHERE id = 1').toArray()
    if (row && row.last_ms > nowMs) return denied(row.last_ms - nowMs)

    // Respect both Cloudflare's UTC day and the Korean calendar day.
    const utcStart = nowMs - (nowMs % DAY_MS)
    const kstStart = nowMs - ((nowMs + KST_OFFSET_MS) % DAY_MS)
    const utcCount = row && row.last_ms >= utcStart ? row.utc_count : 0
    const kstCount = row && row.last_ms >= kstStart ? row.kst_count : 0
    const recent = row ? JSON.parse(row.recent).filter((ms) => ms > nowMs - 1000) : []
    const excess = recent.length + cost - this.perSecond
    const nextMs = Math.max(
      utcCount + cost > this.perDay ? utcStart + DAY_MS : 0,
      kstCount + cost > this.perDay ? kstStart + DAY_MS : 0,
      excess > 0 ? recent[excess - 1] + 1000 : 0,
    )
    if (nextMs > nowMs) return denied(nextMs - nowMs)

    // Store at most 20 timestamps and update one unindexed row per reservation.
    for (let i = 0; i < cost; i++) recent.push(nowMs)
    this.sql.exec(
      `INSERT INTO nexon_budget (id, last_ms, utc_count, kst_count, recent)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET last_ms = excluded.last_ms,
         utc_count = excluded.utc_count, kst_count = excluded.kst_count, recent = excluded.recent`,
      nowMs,
      utcCount + cost,
      kstCount + cost,
      JSON.stringify(recent),
    )
    return { allowed: true, retryAfter: 0 }
  }
}
