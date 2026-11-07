import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Widget from './widget/Widget.tsx'
import { AuthProvider } from './context/AuthContext'
import { applyAppearance, readAppearance } from './hooks/useAppearance'

// Before the first render, so a chosen theme doesn't flash the other one
applyAppearance(readAppearance())

// The installed app's tray widget opens /widget; it also works as a page in a browser.
// The server answers every path with this same page.
const isWidget = window.location.pathname === '/widget'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      {isWidget ? <Widget /> : <App />}
    </AuthProvider>
  </StrictMode>,
)
