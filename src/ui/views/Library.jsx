import React, { useState } from 'react'
import { all } from '../../data/store.js'
import { useStore, nav, useBusy } from '../hooks.js'
import { Empty, Spinner, Field, Modal } from '../components.jsx'
import { ensureSpeciesProfile, refreshProfile, editProfileSection } from '../../logic/actions.js'
import { hasKey } from '../../logic/gemini.js'
import { fmtDate } from '../../logic/util.js'

export function Library() {
  useStore()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const profiles = all('species_profiles').sort((a, b) => (a.trade_name || '').localeCompare(b.trade_name || ''))
  const plants = all('plants').filter((p) => !p.archived)
  const countByKey = {}
  for (const p of plants) if (p.species_key) countByKey[p.species_key] = (countByKey[p.species_key] || 0) + 1

  const filtered = q
    ? profiles.filter((p) =>
        (p.trade_name || '').toLowerCase().includes(q.toLowerCase()) ||
        (p.botanical_name || '').toLowerCase().includes(q.toLowerCase()))
    : profiles

  return (
    <div className="page">
      <header className="page-head">
        <h1>Species Library</h1>
        <div className="page-date">Your cached knowledge base — Gemini is only called for new taxa or manual refreshes.</div>
      </header>
      <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="btn-row">
        <button className="btn btn-small" onClick={() => setAdding(true)}>+ Add species manually</button>
      </div>
      {filtered.length === 0 ? (
        <Empty title="No species profiles yet">Profiles are created automatically when you add plants.</Empty>
      ) : (
        filtered.map((p) => (
          <div key={p.id} className="plant-row" onClick={() => nav(`species/${p.key}`)}>
            <div className="task-text">
              <div className="task-name">{p.trade_name}</div>
              <div className="task-sub">
                <em>{p.botanical_name}</em> · {countByKey[p.key] || 0} plant{(countByKey[p.key] || 0) !== 1 ? 's' : ''}
                {p.generation_error ? ' · ⚠ generation failed' : ''}
                {!p.generated_at && !p.generation_error ? ' · manual' : ''}
              </div>
            </div>
          </div>
        ))
      )}
      {adding && <AddSpeciesModal onClose={() => setAdding(false)} />}
    </div>
  )
}

function AddSpeciesModal({ onClose }) {
  const [trade, setTrade] = useState('')
  const [bot, setBot] = useState('')
  const [busy, run] = useBusy()
  return (
    <Modal title="Add species" onClose={onClose}>
      <Field label="Trade name"><input className="input" value={trade} onChange={(e) => setTrade(e.target.value)} autoFocus /></Field>
      <Field label="Botanical name"><input className="input" value={bot} onChange={(e) => setBot(e.target.value)} /></Field>
      {busy ? <Spinner label="Generating profile…" /> : (
        <button
          className="btn btn-primary"
          disabled={!trade.trim()}
          onClick={() => run(async () => { const p = await ensureSpeciesProfile(trade.trim(), bot.trim()); onClose(); if (p) nav(`species/${p.key}`) })}
        >
          {hasKey() ? 'Generate with Gemini' : 'Add empty profile'}
        </button>
      )}
    </Modal>
  )
}

/* ---------------- single profile ---------------- */

const SECTION_LABELS = {
  water: '💧 Watering',
  light: '☀️ Light',
  humidity: '💨 Humidity',
  temp: '🌡 Temperature',
  fertilizer: '🌿 Fertilizer',
  quirks: '⚠ Quirks & rare-trade notes',
  pole: '🪜 Climbing / pole',
  propagation: '✂️ Propagation',
}

function pretty(value, indent = 0) {
  if (value == null) return '—'
  if (Array.isArray(value)) return value.map((v) => `• ${pretty(v)}`).join('\n')
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? '\n' + pretty(v, indent + 1) : v}`)
      .join('\n')
  }
  return String(value)
}

export function SpeciesPage({ speciesKey }) {
  useStore()
  const [busy, run] = useBusy()
  const [editing, setEditing] = useState(null) // section key
  const profile = all('species_profiles').find((p) => p.key === speciesKey)
  if (!profile) return <div className="page"><p>Profile not found.</p></div>
  const care = profile.care || {}
  const plants = all('plants').filter((p) => !p.archived && p.species_key === speciesKey)

  return (
    <div className="page">
      <button className="icon-btn" onClick={() => history.back()}>←</button>
      <header className="page-head">
        <h1>{profile.trade_name}</h1>
        <div className="page-date"><em>{profile.botanical_name}</em></div>
        <div className="muted small">
          {profile.generated_at
            ? `Generated ${fmtDate(profile.generated_at.slice(0, 10))} by ${profile.model || 'Gemini'} — edited fields are yours and survive refreshes.`
            : 'Manual profile.'}
        </div>
      </header>

      {profile.summary && <section className="card"><p className="small">{profile.summary}</p></section>}
      {profile.generation_error && (
        <div className="banner banner-heat">Generation failed: {profile.generation_error}</div>
      )}

      {Object.entries(SECTION_LABELS).map(([key, label]) => (
        <section key={key} className="card">
          <div className="card-title-row">
            <h3>
              {label}{' '}
              {profile.provenance?.[key] === 'user'
                ? <span className="prov prov-user">user-verified</span>
                : care[key] ? <span className="prov prov-ai">AI</span> : null}
            </h3>
            <button className="btn btn-small btn-ghost" onClick={() => setEditing(key)}>edit</button>
          </div>
          <pre className="profile-pre">{pretty(care[key])}</pre>
        </section>
      ))}

      <div className="btn-row page-actions">
        {busy ? <Spinner label="Refreshing from Gemini…" /> : (
          <button
            className="btn"
            disabled={!hasKey()}
            onClick={() => confirm('Refresh AI sections from Gemini? Your user-verified sections are kept.') && run(() => refreshProfile(profile))}
          >
            ↻ Refresh from Gemini
          </button>
        )}
      </div>

      {plants.length > 0 && (
        <section className="card">
          <h3>Your plants of this species</h3>
          {plants.map((p) => (
            <div key={p.id} className="plant-row" onClick={() => nav(`plant/${p.id}`)}>
              <div className="task-text"><div className="task-name">{p.name}</div></div>
            </div>
          ))}
        </section>
      )}

      {editing && (
        <EditSectionModal
          profile={profile}
          section={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function EditSectionModal({ profile, section, onClose }) {
  const current = profile.care?.[section]
  const [text, setText] = useState(JSON.stringify(current ?? (section === 'quirks' ? [] : {}), null, 2))
  const [err, setErr] = useState(null)
  return (
    <Modal title={`Edit: ${SECTION_LABELS[section]}`} onClose={onClose} wide>
      <p className="muted small">Edit as JSON. Saving marks this section user-verified — Gemini refreshes will never overwrite it.</p>
      <textarea className="input mono" rows={14} value={text} onChange={(e) => setText(e.target.value)} />
      {err && <p className="quirk">{err}</p>}
      <button
        className="btn btn-primary"
        onClick={async () => {
          try {
            const value = JSON.parse(text)
            await editProfileSection(profile, section, value)
            onClose()
          } catch (e) {
            setErr('Invalid JSON: ' + e.message)
          }
        }}
      >
        Save (mark user-verified)
      </button>
    </Modal>
  )
}
