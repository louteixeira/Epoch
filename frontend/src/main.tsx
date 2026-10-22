import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './context/AuthContext'
import { applyAppearance, readAppearance } from './hooks/useAppearance'

// Before the first render, so a chosen theme doesn't flash the other one
applyAppearance(readAppearance())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)
