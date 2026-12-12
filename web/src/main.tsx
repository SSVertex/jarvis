import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App.tsx'
import { registerSW } from 'virtual:pwa-register'

// ---- Yeni sürüm: dakikada bir kontrol. Yeni service worker sayfayı devraldığında, Jarvis boştayken (konuşmuyor,
// düşünmüyor, dinlemiyor, video yayını yok, yazı yazılmıyor) ya da sekme arka plandayken kendiliğinden yenile.
const busy = () =>
  document.visibilityState === 'visible' &&
  !!document.querySelector('.state-speaking, .state-thinking, .state-listening, .video-panel, input:focus, textarea:focus')
let pending = false
const hadController = !!navigator.serviceWorker?.controller
navigator.serviceWorker?.addEventListener('controllerchange', () => { if (hadController) pending = true })
registerSW({ immediate: true, onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => {}), 60_000) } })
setInterval(() => { if (pending && !busy()) { pending = false; location.reload() } }, 3000)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
