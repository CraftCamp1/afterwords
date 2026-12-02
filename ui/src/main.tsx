import { isTauri } from '@tauri-apps/api/core'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { Providers } from './app/Providers'
import { ShellGate } from './shell/ShellGate'
import './styles/tokens.css'
import './styles/global.css'

async function main() {
  if (import.meta.env.MODE === 'mock') {
    const { startMockService } = await import('./mocks/browser')
    await startMockService()
  }
  const root = document.getElementById('root')
  if (!root) throw new Error('missing #root')
  createRoot(root).render(
    <StrictMode>
      <Providers>
        {isTauri() ? (
          <ShellGate>
            <App />
          </ShellGate>
        ) : (
          <App />
        )}
      </Providers>
    </StrictMode>,
  )
}

void main()
