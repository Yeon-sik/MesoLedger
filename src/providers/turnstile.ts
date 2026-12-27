type Turnstile = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      action: string
      size: 'compact'
      callback: (token: string) => void
      'error-callback': () => void
      'expired-callback': () => void
      'timeout-callback': () => void
    },
  ) => string
  remove: (widget: string) => void
}

let loading: Promise<Turnstile> | undefined
function loadWidget() {
  if (loading) return loading
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.referrerPolicy = 'no-referrer'
    const timeout = setTimeout(fail, 15000)
    function fail() {
      clearTimeout(timeout)
      script.remove()
      loading = undefined
      reject(Error('보안 확인을 불러올 수 없습니다.'))
    }
    script.onerror = fail
    script.onload = () => {
      clearTimeout(timeout)
      const widget = (window as Window & { turnstile?: Turnstile }).turnstile
      if (widget) resolve(widget)
      else fail()
    }
    document.head.append(script)
  })
  return loading
}

// A native dialog keeps the widget accessible above a character editor already in the top layer.
export async function challenge(sitekey: string, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(120000)])
  signal.throwIfAborted()
  const dialog = document.createElement('dialog')
  dialog.className = 'lookup-challenge'
  dialog.setAttribute('aria-label', '보안 확인')
  const text = document.createElement('p')
  text.textContent = '넥슨 조회를 계속하려면 보안 확인을 완료하세요.'
  const container = document.createElement('div')
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '조회 취소'
  dialog.append(text, container, close)
  document.body.append(dialog)
  let api: Turnstile | undefined
  let id: string | undefined
  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(Error('보안 확인에 실패했습니다. 다시 조회하세요.'))
    const stop = () => reject(Error('넥슨 조회를 취소했습니다.'))
    dialog.oncancel = stop
    close.onclick = stop
    signal.onabort = fail
    dialog.showModal()
    loadWidget()
      .then((loaded) => {
        if (signal.aborted || !dialog.open) return
        api = loaded
        id = api.render(container, {
          sitekey,
          action: 'nexon_lookup',
          size: 'compact',
          callback: resolve,
          'error-callback': fail,
          'expired-callback': fail,
          'timeout-callback': fail,
        })
      })
      .catch(fail)
  }).finally(() => {
    signal.onabort = null
    try {
      if (id) api?.remove(id)
    } finally {
      dialog.close()
      dialog.remove()
    }
  })
}
