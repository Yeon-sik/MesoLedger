import { slotFor, splitAuctionName } from './auctionItems'
import { createWorker, PSM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import { href } from '../../site'
import { parseAmount, formatAmount } from '../../domain/money'
import { isValid, parseISO } from 'date-fns'

export type Receipt = {
  name: string
  quantity?: string
  quantitySource?: '아이콘' | '별도 표기' | '이름'
  slot: string
  memo: string
  amount: string
  day: string
  world: boolean
  preview: string
  unverified?: boolean
  fingerprint?: string
}

const width = 1040
type Coin = { x: number; y: number }

function splitRows(image: ImageBitmap) {
  const height = Math.round((image.height * width) / image.width)
  if (height < 52 || height > 4096)
    throw Error('아이콘부터 날짜까지 포함해 구매 내역을 잘라 주세요. 긴 목록은 나눠서 올려 주세요.')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, width, height)
  // Find connected horizontal bands in the price column. Row pitch varies with the capture.
  const strip = ctx.getImageData(440, 0, 110, height).data
  const coins: Coin[] = []
  let count = 0,
    sumX = 0,
    sumY = 0,
    last = -1
  for (let y = 0; y < height + 4; y++) {
    for (let x = 0; x < 110 && y < height; x++) {
      const i = (y * 110 + x) * 4
      if (strip[i] > 175 && strip[i + 1] > 128 && strip[i] - strip[i + 2] > 63) {
        count++
        sumX += 440 + x
        sumY += y
        last = y
      }
    }
    if (count && y - last >= 4) {
      const cy = Math.round(sumY / count)
      if (count >= 40 && cy >= 8 && cy < height - 8 && cy - (coins.at(-1)?.y ?? -60) >= 45)
        coins.push({ x: Math.round(sumX / count), y: cy })
      count = sumX = sumY = 0
    }
  }
  if (!coins.length) throw Error('메소 아이콘을 찾지 못했습니다. 아이콘부터 날짜까지 포함해 주세요.')
  return coins.map(({ x, y }, i) => {
    const top = Math.max(0, y - 64, Math.floor(((coins[i - 1]?.y ?? y - 128) + y) / 2))
    const bottom = Math.min(height, y + 64, Math.ceil(((coins[i + 1]?.y ?? y + 128) + y) / 2))
    const row = document.createElement('canvas')
    row.width = width
    row.height = bottom - top
    row.getContext('2d', { willReadFrequently: true })!.drawImage(canvas, 0, -top)
    return { canvas: row, cx: x, cy: y - top }
  })
}

// The coin and name share a baseline even in a tilted photo.
function prepare({ canvas, cx, cy }: ReturnType<typeof splitRows>[number]) {
  const height = canvas.height
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.getImageData(0, 0, width, height).data
  function sample(x: number, y: number) {
    return (Math.round(y) * width + x) * 4
  }
  // A second line containing the stack size must not tilt the price/date crops.
  let centerInk = 0
  for (let x = 80; x < 230; x++)
    for (let y = cy - 4; y <= cy + 4; y++) if (pixels[sample(x, y) + 1] < 122) centerInk++
  const radius = centerInk > 55 ? 13 : 35
  let ink = 0,
    sx = 0,
    sy = 0
  for (let x = 80; x < 230; x++)
    for (let y = Math.max(0, cy - radius); y < Math.min(height, cy + radius); y++) {
      if (pixels[sample(x, y) + 1] < 122) {
        ink++
        sx += x
        sy += y
      }
    }
  const slope = ink ? Math.max(-0.08, Math.min(0.08, (cy - sy / ink) / (cx - sx / ink))) : 0
  const mid = (x: number) => cy + (x - cx) * slope
  // The W marker is an olive square above the item icon with a light letter inside.
  let world = false
  for (let y = Math.max(0, Math.round(mid(25)) - 53); y < mid(25) - 14; y += 2) {
    for (let x = 0; x < 49; x += 2) {
      let olive = 0,
        light = 0
      for (let dx = 0; dx < 21; dx++)
        for (let dy = 0; dy < 21; dy++) {
          const i = sample(x + dx, y + dy)
          const r = pixels[i],
            g = pixels[i + 1],
            b = pixels[i + 2]
          if (g - b > 35 && Math.abs(r - g) < 32 && g > 115) olive++
          if (r > 185 && g > 185 && b > 152) light++
        }
      if (olive > 265 && light > 15) world = true
    }
  }
  // The star count sits on a solid grey pill after the name.
  let badge = 0,
    end = 0,
    previous = 0,
    start = 0
  for (let x = 100; x < cx - 14; x++) {
    let grey = 0
    for (let y = -9; y <= 9; y++) {
      const i = sample(x, mid(x) + y)
      if (pixels[i + 2] - pixels[i] > 12 && pixels[i + 1] < 185 && pixels[i + 1] > 110) grey++
    }
    if (grey >= 10) {
      if (x - previous > 4) start = x
      previous = x
      if (x - start >= 25 && x - start < 65) {
        badge = start
        end = x
      }
    }
  }
  function crop(left: number, offset: number, w: number, h: number, invert = false) {
    const piece = document.createElement('canvas')
    const zoom = invert ? 5 : 3
    piece.width = w * zoom
    piece.height = h * zoom
    const out = piece.getContext('2d')!
    out.fillStyle = '#fff'
    out.fillRect(0, 0, piece.width, piece.height)
    out.scale(zoom, zoom)
    out.transform(1, -slope, 0, 1, -left, -mid(0) - offset)
    out.drawImage(canvas, 0, 0)
    const data = out.getImageData(0, 0, piece.width, piece.height)
    for (let i = 0; i < data.data.length; i += 4) {
      const gray = data.data[i + 1]
      const contrast = invert ? (196 - gray) * 6 : (gray - 153) * 4
      data.data[i] = data.data[i + 1] = data.data[i + 2] = contrast + 128
    }
    out.putImageData(data, 0, 0)
    return piece
  }
  function darkInk(left: number, right: number, top: number, bottom: number) {
    let n = 0
    for (let x = left; x < right; x++)
      for (let y = top; y < bottom; y++) {
        if (pixels[sample(x, mid(x) + y) + 1] < 110) n++
      }
    return n
  }
  // Only look for extra text in otherwise empty areas. Ignore the price and date columns.
  const details = darkInk(80, 420, 18, 35) > 28 ? crop(75, 13, 355, 26) : null
  const icon = darkInk(4, 70, 11, 33) > 45 ? crop(4, 10, 64, 26, true) : null
  return {
    details,
    icon,
    world,
    preview: canvas.toDataURL('image/png'),
    name: crop(74, -20, (badge ? badge - 5 : cx - 15) - 74, 40),
    price: crop(cx + 10, -16, 290, 38),
    status: crop(867, -28, 165, 32),
    date: crop(855, 5, 175, 34),
    stars: badge ? crop(badge + 17, -7, end - badge - 17, 16, true) : null,
  }
}

export async function readAuction(
  file: File,
  signal: AbortSignal,
  progress: (current: number, total: number) => void,
): Promise<Receipt[]> {
  if (file.size > 12 * 1024 * 1024) throw Error('12MB 이하의 구매 내역 이미지를 선택하세요.')
  const image = await createImageBitmap(file)
  const rows = (() => {
    try {
      return splitRows(image)
    } finally {
      image.close()
    }
  })()
  signal.throwIfAborted()
  const worker = await createWorker('kor', 1, {
    langPath: href('ocr'),
    workerPath,
    corePath,
    workerBlobURL: false,
    cacheMethod: 'none',
  })
  try {
    const results: Receipt[] = []
    for (const [index, part] of rows.entries()) {
      signal.throwIfAborted()
      progress(index + 1, rows.length)
      const row = prepare(part)
      const receipt = await recognize(row)
      if (!receipt && rows.length === 1)
        throw Error('구매 완료 문구를 확인할 수 없습니다. 선명한 구매 내역을 선택하세요.')
      if (!receipt) {
        results.push({
          unverified: true,
          preview: row.preview,
          name: '',
          slot: '',
          memo: '',
          amount: '',
          day: '',
          world: false,
        })
        continue
      }
      // Persist only a digest, so rescanning an identical row still works after manual corrections.
      if (globalThis.crypto?.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.preview))
        receipt.fingerprint = Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join('')
      }
      results.push(receipt)
    }
    return results
  } finally {
    await worker.terminate()
  }

  async function recognize(row: ReturnType<typeof prepare>): Promise<Receipt | undefined> {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '' })
    async function read(c: HTMLCanvasElement) {
      signal.throwIfAborted()
      return (await worker.recognize(c)).data.text.trim()
    }
    const status = await read(row.status)
    if (!/구매완료/.test(status.replace(/\s/g, ''))) return
    const rawName = await read(row.name)
    const base = rawName.replace(/\s*\(\+\d+\)\s*$/, '')
    const scroll = rawName.slice(base.length).trim()
    const { name, quantity: inline } = splitAuctionName(base)
    let quantity = inline
    let quantitySource: Receipt['quantitySource'] = quantity ? '이름' : undefined
    const price = (await read(row.price)).replace(/\s|,/g, '')
    const date = (await read(row.date)).replace(/\s/g, '').replace(/[./]/g, '-')
    const day = /^20\d\d-\d\d-\d\d$/.test(date) && isValid(parseISO(date)) ? date : ''
    let amount = ''
    try {
      amount = formatAmount(parseAmount(price))
    } catch {
      /* Leave uncertain amounts for review. */
    }
    if (!quantity && row.details && !scroll && !row.stars) {
      const details = (await read(row.details)).normalize('NFKC').trim()
      const parsed = splitAuctionName('품목 ' + details)
      if (parsed.name === '품목' && parsed.quantity) {
        quantity = parsed.quantity
        quantitySource = '별도 표기'
      }
    }
    if (!quantity && row.icon && !scroll && !row.stars) {
      signal.throwIfAborted()
      await worker.setParameters({ tessedit_char_whitelist: '0123456789,' })
      const { data } = await worker.recognize(row.icon)
      const text = data.text.trim()
      if (data.confidence >= 75 && /^(?:[1-9]\d{0,5}|[1-9]\d{0,2},\d{3})$/.test(text)) {
        quantity = text.replace(',', '')
        quantitySource = '아이콘'
      }
    }
    let stars = ''
    if (row.stars) {
      await worker.setParameters({ tessedit_char_whitelist: '0123456789' })
      const n = await read(row.stars)
      if (/^([1-9]|[12]\d|30)$/.test(n)) stars = n + '성'
    }
    return {
      name,
      quantity,
      quantitySource,
      slot: slotFor(name),
      memo: [scroll, stars].filter(Boolean).join(' · '),
      amount,
      day,
      world: row.world,
      preview: row.preview,
    }
  }
}
