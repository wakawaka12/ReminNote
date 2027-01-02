import React from 'react'
import { createRoot } from 'react-dom/client'
import { initMobileEndpoints } from './lib/endpoints'
import { App } from './App'
import './styles.css'

initMobileEndpoints()

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
