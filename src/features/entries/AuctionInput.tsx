import { useEffect, useRef, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import type { Receipt } from './auctionOcr'
import { Help } from '../../components/Help'
import './auction-input.css'

export function AuctionInput({ onRead }: { onRead: (value: Receipt[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function scan(file: File) {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    setBusy('인식 중…')
    setError('')
    const timeout = window.setTimeout(() => {
      request.abort()
      setBusy('')
      setError('인식 시간이 초과됐습니다. 목록을 나눠서 다시 선택하세요.')
    }, 120000)
    request.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true })
    try {
      const { readAuction } = await import('./auctionOcr')
      const result = await readAuction(file, request.signal, (current, total) => {
        if (!request.signal.aborted) setBusy('인식 중 ' + current + ' / ' + total)
      })
      if (
        !request.signal.aborted &&
        input.current?.closest('dialog') === document.querySelector('dialog[open]')
      )
        onRead(result)
    } catch (err) {
      if (!request.signal.aborted)
        setError(
          err instanceof Error && /[가-힣]/.test(err.message)
            ? err.message
            : '이미지 인식 실패 · 구매 완료 목록을 다시 선택하세요.',
        )
    } finally {
      window.clearTimeout(timeout)
      if (!request.signal.aborted) setBusy('')
    }
  }
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    function paste(e: ClipboardEvent) {
      if (input.current?.closest('dialog') !== document.querySelector('dialog[open]')) return
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
      if (file) {
        e.preventDefault()
        void scan(file)
      }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  })
  return (
    <div className="auction-input wide">
      <input
        hidden
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void scan(file)
          e.target.value = ''
        }}
      />
      <button type="button" onClick={() => input.current?.click()} aria-busy={!!busy}>
        <ImagePlus />
        {busy || '스크린샷'}
        <kbd>Ctrl+V</kbd>
      </button>
      <Help label="스크린샷">
        메이플 옥션 구매 완료 목록을 한 줄 또는 여러 줄로 아이콘부터 날짜까지 잘라 붙여넣거나 파일을
        선택하세요. 이 기기에서 장비·소비·기타·캐시로 자동 분류합니다. 저장 전에 분류와 수량, 금액을
        확인하세요.
      </Help>
      {error && (
        <small className="negative" role="alert">
          {error}
        </small>
      )}
    </div>
  )
}
