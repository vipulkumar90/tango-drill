import { loadDict } from './lib/similar'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/zen-kaku-gothic-new/400.css'
import '@fontsource/zen-kaku-gothic-new/700.css'
import './ui/styles.css'
import { App } from './ui/App'

// ask the browser not to evict our data; a refusal is fine and shows nothing
void navigator.storage?.persist?.().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'))

void loadDict().catch(() => {}) // look-alike words; the old distractor rules cover until it arrives
