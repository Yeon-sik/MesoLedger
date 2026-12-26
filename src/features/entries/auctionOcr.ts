import { createWorker, PSM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import { href } from '../../site'
import { parseAmount, formatAmount } from '../../domain/money'
import { isValid, parseISO } from 'date-fns'

export type Receipt = {
  name: string
  slot: string
  memo: string
  amount: string
  day: string
  world: boolean
  preview: string
}

function slotFor(name: string) {
  const parts = [
    '펜던트',
    '벨트',
    '귀고리',
    '망토',
    '장갑',
    '신발',
    '엠블렘',
    '어깨장식',
    '포켓 아이템',
    '눈장식',
    '얼굴장식',
    '모자',
    '상의',
    '하의',
  ]
  if (/링$|반지$/.test(name)) return '반지'
  return parts.find((part) => name.endsWith(part)) ?? ''
}

// Normalize the complete auction row. The coin and name share a baseline even in a tilted photo.
function prepare(image: ImageBitmap) {
  const width = 1040
  const height = Math.round((image.height * width) / image.width)
  if (height < 52 || height > 155)
    throw Error('왼쪽 아이콘부터 오른쪽 날짜까지 구매 완료 한 줄을 잘라 주세요.')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, width, height)
  const pixels = ctx.getImageData(0, 0, width, height).data
  function sample(x: number, y: number) {
    return (Math.round(y) * width + x) * 4
  }
  let gold = 0,
    coinX = 0,
    coinY = 0
  for (let y = 8; y < Math.min(height, 110); y++) {
    for (let x = 440; x < 550; x++) {
      const i = sample(x, y)
      if (pixels[i] > 175 && pixels[i + 1] > 128 && pixels[i] - pixels[i + 2] > 63) {
        gold++
        coinX += x
        coinY += y
      }
    }
  }
  if (gold < 40) throw Error('메소 아이콘을 찾지 못했습니다. 구매 완료 한 줄 전체를 선택하세요.')
  const cx = Math.round(coinX / gold),
    cy = Math.round(coinY / gold)
  let ink = 0,
    sx = 0,
    sy = 0
  for (let x = 80; x < 230; x++)
    for (let y = Math.max(0, cy - 35); y < Math.min(height, cy + 35); y++) {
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
  return {
    world,
    preview: canvas.toDataURL('image/png'),
    name: crop(74, -20, (badge ? badge - 5 : cx - 15) - 74, 40),
    price: crop(cx + 10, -16, 290, 38),
    status: crop(867, -28, 165, 32),
    date: crop(855, 5, 175, 34),
    stars: badge ? crop(badge + 17, -7, end - badge - 17, 16, true) : null,
  }
}

export async function readAuction(file: File, signal: AbortSignal): Promise<Receipt> {
  if (file.size > 12 * 1024 * 1024) throw Error('12MB 이하의 구매 내역 이미지를 선택하세요.')
  const image = await createImageBitmap(file)
  const row = (() => {
    try {
      return prepare(image)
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
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE })
    async function read(c: HTMLCanvasElement) {
      signal.throwIfAborted()
      return (await worker.recognize(c)).data.text.trim()
    }
    const status = await read(row.status)
    if (!/구매완료/.test(status.replace(/\s/g, '')))
      throw Error('구매 완료 문구를 읽지 못했습니다. 구매 한 줄을 선명하게 잘라 주세요.')
    const rawName = await read(row.name)
    const name = rawName.replace(/\s*\(\+\d+\)\s*$/, '')
    const scroll = rawName.slice(name.length).trim()
    const price = (await read(row.price)).replace(/\s|,/g, '')
    const date = (await read(row.date)).replace(/\s/g, '').replace(/[./]/g, '-')
    const day = /^20\d\d-\d\d-\d\d$/.test(date) && isValid(parseISO(date)) ? date : ''
    let amount = ''
    try {
      amount = formatAmount(parseAmount(price))
    } catch {
      /* Leave uncertain amounts for review. */
    }
    let stars = ''
    if (row.stars) {
      await worker.setParameters({ tessedit_char_whitelist: '0123456789' })
      const n = await read(row.stars)
      if (/^([1-9]|[12]\d|30)$/.test(n)) stars = n + '성'
    }
    return {
      name,
      slot: slotFor(name),
      memo: [scroll, stars].filter(Boolean).join(' · '),
      amount,
      day,
      world: row.world,
      preview: row.preview,
    }
  } finally {
    await worker.terminate()
  }
}
