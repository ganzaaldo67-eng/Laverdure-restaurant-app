const isProduction = import.meta.env.PROD

if (isProduction && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('Laverdure service worker registration failed:', error)
    })
  })
}

let installPrompt = null

function createNotice(text, actionLabel, onAction) {
  const notice = document.createElement('div')
  notice.setAttribute('role', 'status')
  notice.style.cssText = [
    'position:fixed',
    'z-index:99999',
    'left:16px',
    'right:16px',
    'bottom:calc(16px + env(safe-area-inset-bottom))',
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:12px',
    'padding:12px 14px',
    'border-radius:14px',
    'background:#173d2b',
    'color:#fff',
    'box-shadow:0 8px 28px rgba(0,0,0,.22)',
    'font:500 14px/1.4 system-ui,sans-serif'
  ].join(';')

  const message = document.createElement('span')
  message.textContent = text
  notice.append(message)

  if (actionLabel && onAction) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = actionLabel
    button.style.cssText = 'border:0;border-radius:9px;padding:9px 12px;background:#f4f1df;color:#173d2b;font-weight:700;white-space:nowrap'
    button.addEventListener('click', onAction)
    notice.append(button)
  }

  document.body.append(notice)
  return notice
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installPrompt = event

  if (document.getElementById('laverdure-install-notice')) return
  const notice = createNotice('Install Laverdure on this device for quick access.', 'Install', async () => {
    if (!installPrompt) return
    installPrompt.prompt()
    await installPrompt.userChoice
    installPrompt = null
    notice.remove()
  })
  notice.id = 'laverdure-install-notice'
})

window.addEventListener('appinstalled', () => {
  installPrompt = null
  document.getElementById('laverdure-install-notice')?.remove()
})

function showOfflineState() {
  if (!navigator.onLine && !document.getElementById('laverdure-offline-notice')) {
    const notice = createNotice('You are offline. Orders, payments and live data are unavailable.')
    notice.id = 'laverdure-offline-notice'
  }
}

window.addEventListener('offline', showOfflineState)
window.addEventListener('online', () => {
  document.getElementById('laverdure-offline-notice')?.remove()
})

if (typeof navigator !== 'undefined' && !navigator.onLine) {
  window.addEventListener('load', showOfflineState, { once: true })
}