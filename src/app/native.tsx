import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createNativeClient } from '../backend/native/client'
import { App } from './App'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root container #root not found.')
}

const client = createNativeClient()

createRoot(rootElement).render(
  <StrictMode>
    <App
      client={client}
      environment={{
        label: 'Desktop',
        allowSampleInteractions: false,
      }}
    />
  </StrictMode>,
)
