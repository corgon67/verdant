import React, { useMemo, useState } from 'react'
import { all } from '../../data/store.js'
import { useStore, nav } from '../hooks.js'
import { PhotoImg, Empty, StatusDot, Chip } from '../components.jsx'
import { dueTasks } from '../../logic/care.js'

export default function Collection() {
  useStore()
  const [q, setQ] = useState('')
  const [view, setView] = useState(localStorage.getItem('verdant-view') || 'grid')
  const [filter, setFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState(null)

  const plants = all('plants').filter((p) => !p.archived)
  const archived = all('plants').filter((p) => p.archived)
  const locations = all('locations')
  const schedules = all('schedules')
  const reminders = all('reminders')
  const locById = new Map(locations.map((l) => [l.id, l]))
  const dueIds = new Set(dueTasks(plants, schedules, reminders).map((t) => t.plant?.id).filter(Boolean))

  const allTags = useMemo(() => {
    const s = new Set()
    for (const p of plants) for (const t of p.tags || []) s.add(t)
    return [...s].sort()
  }, [plants])

  const filtered = useMemo(() => {
    let list = plants
    if (q) {
      const needle = q.toLowerCase()
      list = list.filter(
        (p) =>
          (p.name || '').toLowerCase().includes(needle) ||
          (p.botanical_name || '').toLowerCase().includes(needle)
      )
    }
    if (filter === 'due') list = list.filter((p) => dueIds.has(p.id))
    if (filter === 'outdoor') list = list.filter((p) => locById.get(p.location_id)?.outdoor)
    if (filter === 'poles') list = list.filter((p) => (p.support?.type || '').startsWith('moss_pole'))
    if (filter === 'watch') list = list.filter((p) => ['watch', 'struggling', 'quarantine'].includes(p.status))
    if (filter === 'acclimating') list = list.filter((p) => p.acclimating)
    if (tagFilter) list = list.filter((p) => (p.tags || []).includes(tagFilter))
    return list.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [plants, q, filter, tagFilter, dueIds, locById])

  const setViewPersist = (v) => { setView(v); localStorage.setItem('verdant-view', v) }

  const totalValue = plants.reduce((s, p) => s + (Number(p.acquired?.price) || 0), 0)

  return (
    <div className="page">
      <header className="page-head">
        <h1>Plants</h1>
        <div className="page-date">
          {plants.length} plant{plants.length !== 1 ? 's' : ''}{totalValue > 0 ? ` · $${totalValue.toLocaleString()}` : ''}
        </div>
      </header>

      <input
        className="search"
        placeholder="Search trade or botanical name…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      <div className="chip-row">
        {[
          ['all', 'All'],
          ['due', 'Due'],
          ['poles', 'On poles'],
          ['outdoor', 'Outdoors'],
          ['watch', 'Needs attention'],
          ['acclimating', 'Acclimating'],
        ].map(([v, l]) => (
          <Chip key={v} on={filter === v} onClick={() => setFilter(v)}>{l}</Chip>
        ))}
        <span className="chip-spacer" />
        <Chip on={view === 'grid'} onClick={() => setViewPersist('grid')}>⊞</Chip>
        <Chip on={view === 'list'} onClick={() => setViewPersist('list')}>☰</Chip>
      </div>

      {allTags.length > 0 && (
        <div className="chip-row tags-row">
          {allTags.map((t) => (
            <Chip key={t} tone="tag" on={tagFilter === t} onClick={() => setTagFilter(tagFilter === t ? null : t)}>#{t}</Chip>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <Empty title={plants.length === 0 ? 'No plants yet' : 'No matches'}>
          {plants.length === 0 ? 'Tap + to add your first plant. Intake mode makes bulk-adding fast.' : 'Try clearing the search or filters.'}
        </Empty>
      ) : view === 'grid' ? (
        <div className="plant-grid">
          {filtered.map((p) => (
            <div key={p.id} className="plant-card" onClick={() => nav(`plant/${p.id}`)}>
              <PhotoImg photoId={p.cover_photo_id} className="plant-card-img" alt={p.name} />
              {dueIds.has(p.id) && <span className="due-dot" title="Care due" />}
              <div className="plant-card-body">
                <div className="plant-card-name"><StatusDot status={p.status} /> {p.name}</div>
                <div className="plant-card-sub">{locById.get(p.location_id)?.name || ''}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="plant-list">
          {filtered.map((p) => (
            <div key={p.id} className="plant-row" onClick={() => nav(`plant/${p.id}`)}>
              <PhotoImg photoId={p.cover_photo_id} className="task-thumb" alt={p.name} />
              <div className="task-text">
                <div className="task-name"><StatusDot status={p.status} /> {p.name}</div>
                <div className="task-sub">
                  {p.botanical_name || ''}{p.botanical_name ? ' · ' : ''}{locById.get(p.location_id)?.name || ''}
                </div>
              </div>
              {dueIds.has(p.id) && <span className="due-dot-inline">due</span>}
            </div>
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <details className="archive-details">
          <summary>Archive ({archived.length})</summary>
          {archived.map((p) => (
            <div key={p.id} className="plant-row" onClick={() => nav(`plant/${p.id}`)}>
              <PhotoImg photoId={p.cover_photo_id} className="task-thumb" alt={p.name} />
              <div className="task-text">
                <div className="task-name">{p.name}</div>
                <div className="task-sub">{p.archive_reason || 'archived'}</div>
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
