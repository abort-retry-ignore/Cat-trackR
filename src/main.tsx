import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const DEPLOY_VERSION_KEY = 'cat-trackr-deploy-version'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ('serviceWorker' in navigator && (window.isSecureContext || window.location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    let reloadingAfterUpdate = false

    const clearCachesAndReload = async () => {
      try {
        const cacheKeys = await caches.keys()
        await Promise.all(cacheKeys.map((key) => caches.delete(key)))
      } catch (error) {
        console.error('Failed to clear caches', error)
      }

      window.location.reload()
    }

    const syncDeployVersion = async () => {
      try {
        const response = await fetch('/api/version', { cache: 'no-store' })
        if (!response.ok) return

        const data = await response.json()
        const nextVersion = data.deployVersion
        if (!nextVersion) return

        const previousVersion = window.localStorage.getItem(DEPLOY_VERSION_KEY)
        window.localStorage.setItem(DEPLOY_VERSION_KEY, nextVersion)

        if (previousVersion && previousVersion !== nextVersion) {
          if (navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' })
            await new Promise((resolve) => setTimeout(resolve, 250))
          }

          await clearCachesAndReload()
        }
      } catch (error) {
        console.error('Deploy version check failed', error)
      }
    }

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'CACHE_CLEARED' && !reloadingAfterUpdate) {
        reloadingAfterUpdate = true
        window.location.reload()
      }
    })

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloadingAfterUpdate) {
        reloadingAfterUpdate = true
        window.location.reload()
      }
    })

    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' })
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing
          if (!installing) return

          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              installing.postMessage({ type: 'SKIP_WAITING' })
            }
          })
        })

        return registration.update()
      })
      .then(() => syncDeployVersion())
      .catch((error) => {
        console.error('Service worker registration failed', error)
      })
  })
}
