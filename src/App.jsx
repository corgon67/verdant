import React from 'react'
import { useRoute, nav, useStore } from './ui/hooks.js'
import { getState } from './data/store.js'
import Today from './ui/views/Today.jsx'
import Collection from './ui/views/Collection.jsx'
import AddPlant from './ui/views/AddPlant.jsx'
import PlantPage from './ui/views/PlantPage.jsx'
import { Library, SpeciesPage } from './ui/views/Library.jsx'
import Settings from './ui/views/Settings.jsx'
import { Spinner } from './ui/components.jsx'

const TABS = [
  { path: 'today', label: 'Today', icon: '☀️' },
  { path: 'plants', label: 'Plants', icon: '🪴' },
  { path: 'library', label: 'Library', icon: '📖' },
  { path: 'settings', label: 'Settings', icon: '⚙️' },
]

export default function App() {
  useStore()
  const route = useRoute()
  const state = getState()

  if (!state.ready) {
    return <div className="boot"><Spinner label="Opening the greenhouse…" /></div>
  }

  let view
  const [page, arg] = route
  const pageBase = (page || 'today').split('?')[0]
  switch (pageBase) {
    case 'plants': view = <Collection />; break
    case 'add': view = <AddPlant />; break
    case 'plant': view = <PlantPage id={arg} key={arg} />; break
    case 'library': view = <Library />; break
    case 'species': view = <SpeciesPage speciesKey={arg} key={arg} />; break
    case 'settings': view = <Settings />; break
    default: view = <Today />
  }

  const showFab = ['today', 'plants', 'library'].includes(pageBase)

  return (
    <div className="app">
      <main className="main">{view}</main>
      {showFab && (
        <button className="fab" onClick={() => nav('add')} aria-label="Add plant">＋</button>
      )}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.path}
            className={pageBase === t.path || (t.path === 'plants' && ['plant', 'add'].includes(pageBase)) || (t.path === 'library' && pageBase === 'species') ? 'tab on' : 'tab'}
            onClick={() => nav(t.path)}
          >
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
