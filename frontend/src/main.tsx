import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './store/queryClient';
import ErrorBoundary from './components/ErrorBoundary'

// Cada app tiene su nombre en la pestaña del navegador.
const APP_TITLES: Record<string, string> = {
  admin: 'Administración',
  music: 'Música',
  volunteers: 'Voluntarios',
}
document.title = APP_TITLES[import.meta.env.VITE_APP_VARIANT || 'admin'] ?? document.title

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
