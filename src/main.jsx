import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { initStore } from './data/store.js'
import './styles.css'

initStore()

createRoot(document.getElementById('root')).render(<App />)

if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
