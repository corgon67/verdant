import React, { useState } from 'react'
import { all, get, upsert, remove } from '../../data/store.js'
import { useStore, nav, useBusy } from '../hooks.js'
import { Modal, Field, Segmented, PhotoImg, PhotoInput, BlobThumb, Chip, StatusDot, Spinner } from '../components.jsx'
import {
  profileFor, updatePlant, archivePlant, logEvent, completeSchedule, verdictSchedule,
  snoozeSchedule, repot, startTreatment, endQuarantine, takeProp, graduateProp, rebuildSchedules,
} from '../../logic/actions.js'
import { SCHEDULE_TYPES, effectiveInterval, derivationText, PLANT_STATUSES, PEST_CYCLES, MEDIA } from '../../logic/care.js'
import { fmtDate, fmtDateTime, relDue, todayStr, addDays } from '../../logic/util.js'
import { diagnose } from '../../logic/gemini.js'
import { savePhoto } from '../../data/store.js'

const EVENT_LABELS = {
  added: '🌱 Added to collection', water: '💧 Watered', fertilize: '🌿 Fertilized', pole: '🧊 Pole topped up',
  flush: '🚿 Flushed', pest_check: '🔍 Pest check', moisture_check: '🖐 Checked — still moist', note: '📝 Note',
  repot: '🪴 Repotted', treatment_started: '🦠 Treatment started', quarantine_ended: '✅ Quarantine ended',
  prop_taken: '✂️ Cutting taken', pole_event: '🪜 Pole', moved: '📦 Moved', archived: '🪦 Archived',
  photo: '📷 Photo', diagnosis: '🩺 Diagnosis', custom: '✓ Done',
}

function ScheduleCard({ sched, plant }) {
  const [open, setOpen] = useState(false)
  const label = sched.label || SCHEDULE_TYPES[sched.type]?.label || sched.type
  const interval = effectiveInterval(sched)
  return (
    <div className={'sched' + (sched.paused ? ' sched-paused' : '')}>
      <div className="sched-head" onClick={() => setOpen(!open)}>
        <div>
          <strong>{label}</strong>
          <span className="muted"> · every {interval}d</span>
          {sched.check_first && sched.type === 'water' && <span className="check-flag"> · check first</span>}
        </div>
        <div className="sched-due">{sched.paused ? 'paused' : relDue(sched.next_due)}</div>
      </div>
      {open && (
        <div className="sched-body">
          <div className="muted small">{sched.mode === 'manual' ? `Manual interval: ${interval}d` : derivationText(sched)}</div>
          <div className="muted small">Last done: {fmtDate(sched.last_done)} · Next: {fmtDate(sched.next_due)}</div>
          <div className="btn-row">
            {!sched.paused && <button className="btn btn-small" onClick={() => completeSchedule(sched)}>Done now</button>}
            {!sched.paused && <button className="btn btn-small btn-ghost" onClick={() => snoozeSchedule(sched, 1)}>+1d</button>}
            <button className="btn btn-small btn-ghost" onClick={() => upsert('schedules', { ...sched, paused: !sched.paused })}>
              {sched.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              className="btn btn-small btn-ghost"
              onClick={() => {
                const v = prompt(`Set interval in days (current ${interval}). This switches to manual mode; leave blank to return to auto.`, interval)
                if (v === null) return
                if (v === '') upsert('schedules', { ...sched, mode: 'auto' }).then(() => rebuildSchedules(plant))
                else upsert('schedules', { ...sched, mode: 'manual', base: Math.max(1, Number(v) || interval), mods: [], user_adjust: 0 })
              }}
            >
              Set interval
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function PlantPage({ id }) {
  useStore()
  const [modal, setModal] = useState(null) // 'edit'|'repot'|'treat'|'prop'|'pole'|'note'|'reminder'|'diagnose'|'archive'
  const plant = get('plants', id)
  if (!plant) return <div className="page"><p>Plant not found.</p></div>

  const profile = profileFor(plant)
  const schedules = all('schedules').filter((s) => s.plant_id === id)
  const events = all('events').filter((e) => e.plant_id === id).sort((a, b) => (a.ts < b.ts ? 1 : -1))
  const photos = all('photos').filter((p) => p.plant_id === id).sort((a, b) => (a.ts < b.ts ? 1 : -1))
  const props = all('props').filter((p) => p.parent_plant_id === id)
  const locations = all('locations')
  const loc = locations.find((l) => l.id === plant.location_id)
  const care = profile?.care || {}
  const quarantineNeighbors = all('plants').filter(
    (p) => p.id !== id && !p.archived && p.location_id === plant.location_id && p.status === 'quarantine'
  )

  const quickLog = (type) => logEvent(id, type, {})

  return (
    <div className="page plant-page">
      <div className="plant-hero">
        <PhotoImg photoId={plant.cover_photo_id} className="plant-hero-img" alt={plant.name} />
        <button className="icon-btn back-btn" onClick={() => history.back()}>←</button>
      </div>

      <header className="page-head">
        <h1><StatusDot status={plant.status} /> {plant.name}</h1>
        <div className="page-date"><em>{plant.botanical_name || '—'}</em></div>
        <div className="chip-row">
          {loc && <Chip tone="tag">{loc.outdoor ? '🌤 ' : ''}{loc.name}</Chip>}
          {plant.acclimating && <Chip tone="warn">Acclimating</Chip>}
          {plant.status === 'quarantine' && <Chip tone="danger">Quarantine{plant.quarantine ? `: ${PEST_CYCLES[plant.quarantine.pest]?.label || plant.quarantine.pest}` : ''}</Chip>}
          {(plant.tags || []).map((t) => <Chip key={t} tone="tag">#{t}</Chip>)}
          {plant.acquired?.price ? <Chip tone="tag">${Number(plant.acquired.price).toLocaleString()}</Chip> : null}
        </div>
      </header>

      {quarantineNeighbors.length > 0 && plant.status !== 'quarantine' && (
        <div className="banner banner-heat">
          🦠 {quarantineNeighbors.map((p) => p.name).join(', ')} {quarantineNeighbors.length > 1 ? 'are' : 'is'} in quarantine at this location — inspect this plant too.
        </div>
      )}

      {plant.archived && (
        <div className="banner banner-cold">
          Archived{plant.archive_reason ? `: ${plant.archive_reason}` : ''}.
          <button className="btn btn-small" onClick={() => updatePlant(plant, { archived: false, archive_reason: null })}>Restore</button>
        </div>
      )}

      <section className="card">
        <div className="card-title-row">
          <h3>Care</h3>
          <button className="btn btn-small btn-ghost" onClick={() => setModal('reminder')}>+ reminder</button>
        </div>
        {schedules.length === 0 && <p className="muted small">No schedules — edit the plant to set medium/support.</p>}
        {schedules.map((s) => <ScheduleCard key={s.id} sched={s} plant={plant} />)}
        <div className="btn-row quick-row">
          <button className="btn btn-small" onClick={() => { const s = schedules.find((x) => x.type === 'water'); s ? completeSchedule(s) : quickLog('water') }}>💧 Water</button>
          <button className="btn btn-small" onClick={() => { const s = schedules.find((x) => x.type === 'fertilize'); s ? completeSchedule(s) : quickLog('fertilize') }}>🌿 Feed</button>
          <button className="btn btn-small btn-ghost" onClick={() => setModal('note')}>📝 Note</button>
          <PhotoInput label="" multiple={false} onPhotos={async ([b]) => {
            const photo = await savePhoto(id, b)
            if (!plant.cover_photo_id) await updatePlant(plant, { cover_photo_id: photo.id })
            await logEvent(id, 'photo', {})
          }} />
        </div>
      </section>

      <section className="card">
        <div className="card-title-row">
          <h3>Status</h3>
        </div>
        <Segmented
          value={plant.status || 'fine'}
          onChange={(v) => (v === 'quarantine' ? setModal('treat') : updatePlant(plant, { status: v }))}
          options={PLANT_STATUSES}
        />
        {plant.status === 'quarantine' && plant.quarantine && (
          <div className="quarantine-box">
            <div className="small">
              Treating <strong>{PEST_CYCLES[plant.quarantine.pest]?.label || plant.quarantine.pest}</strong>
              {plant.quarantine.product ? ` with ${plant.quarantine.product}` : ''} since {fmtDate(plant.quarantine.started)}.
              Repeat treatments break the lifecycle — don't stop after one round.
            </div>
            <button className="btn btn-small" onClick={() => endQuarantine(plant)}>End quarantine</button>
          </div>
        )}
        {plant.acclimating && (
          <div className="btn-row">
            <button className="btn btn-small" onClick={() => updatePlant(plant, { acclimating: false })}>Graduate off acclimation</button>
          </div>
        )}
      </section>

      {plant.support && (
        <section className="card">
          <div className="card-title-row">
            <h3>Support</h3>
            <button className="btn btn-small btn-ghost" onClick={() => setModal('pole')}>log pole event</button>
          </div>
          <p className="small">
            {{ moss_pole_sphagnum: 'Sphagnum moss pole', moss_pole_mesh: 'Mesh/coir pole', plank: 'Bark plank', trellis: 'Trellis', hanging: 'Hanging' }[plant.support.type] || plant.support.type}
            {plant.support.height_cm ? ` · ${plant.support.height_cm} cm` : ''}
          </p>
          {(plant.support.history || []).slice().reverse().map((h, i) => (
            <div key={i} className="muted small">· {fmtDate(h.date)} — {h.what}{h.height_cm ? ` (${h.height_cm} cm)` : ''}</div>
          ))}
          {care.pole?.needs_pole_to_mature && <p className="muted small">This species needs to climb to reach mature form.</p>}
        </section>
      )}

      <section className="card">
        <div className="card-title-row">
          <h3>Species knowledge</h3>
          {profile && <button className="btn btn-small btn-ghost" onClick={() => nav(`species/${profile.key}`)}>open profile</button>}
        </div>
        {!profile && <p className="muted small">No species profile linked.</p>}
        {profile && (
          <>
            {profile.summary && <p className="small">{profile.summary}</p>}
            {care.water && (
              <p className="small">
                💧 {care.water.dry_back === 'dry_fully' ? 'Let it dry fully' : care.water.dry_back === 'top_third' ? 'Let the top third dry' : 'Keep evenly moist'}
                {care.water.overwater_sensitivity === 'high' ? ' · rot-prone — when in doubt, wait' : ''}
              </p>
            )}
            {(care.quirks || []).slice(0, 4).map((q, i) => <p key={i} className="small quirk">⚠ {q}</p>)}
          </>
        )}
        <div className="btn-row">
          <button className="btn btn-small btn-ghost" onClick={() => setModal('diagnose')}>🩺 Diagnose a symptom</button>
        </div>
      </section>

      {props.length > 0 && (
        <section className="card">
          <h3>Propagations</h3>
          {props.map((p) => (
            <div key={p.id} className="prop-row">
              <div className="small">
                ✂️ {fmtDate(p.taken_at)} · {p.method} · {p.nodes} node{p.nodes > 1 ? 's' : ''} · <strong>{p.status}</strong>
                {p.note ? ` — ${p.note}` : ''}
              </div>
              {p.status === 'active' && (
                <div className="btn-row">
                  <button className="btn btn-small" onClick={() => graduateProp(p, plant).then((np) => nav(`plant/${np.id}`))}>Pot up → new plant</button>
                  <button className="btn btn-small btn-ghost" onClick={() => upsert('props', { ...p, status: 'traded' })}>Traded/sold</button>
                  <button className="btn btn-small btn-ghost" onClick={() => upsert('props', { ...p, status: 'failed' })}>Failed</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {photos.length > 0 && (
        <section className="card">
          <h3>Photos</h3>
          <div className="photo-strip">
            {photos.map((p) => (
              <div key={p.id} className="photo-cell" onClick={() => updatePlant(plant, { cover_photo_id: p.id })} title="Tap to set as cover">
                <PhotoImg photoId={p.id} className="photo-cell-img" />
                <div className="muted tiny">{fmtDate(p.ts?.slice(0, 10))}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h3>Timeline</h3>
        {events.length === 0 && <p className="muted small">No events yet.</p>}
        {events.slice(0, 50).map((e) => (
          <div key={e.id} className="event-row">
            <span className="event-label">{EVENT_LABELS[e.type] || e.type}</span>
            <span className="event-when">{fmtDateTime(e.ts)}</span>
            {e.note && <div className="small event-note">{e.note}</div>}
          </div>
        ))}
      </section>

      <div className="btn-row page-actions">
        <button className="btn" onClick={() => setModal('edit')}>Edit</button>
        <button className="btn" onClick={() => setModal('repot')}>Repot</button>
        <button className="btn" onClick={() => setModal('prop')}>Take cutting</button>
        {!plant.archived && <button className="btn btn-ghost" onClick={() => setModal('archive')}>Archive</button>}
      </div>

      {modal === 'edit' && <EditModal plant={plant} locations={locations} onClose={() => setModal(null)} />}
      {modal === 'repot' && <RepotModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'treat' && <TreatModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'prop' && <PropModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'pole' && <PoleModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'note' && <NoteModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'reminder' && <ReminderModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'diagnose' && <DiagnoseModal plant={plant} onClose={() => setModal(null)} />}
      {modal === 'archive' && <ArchiveModal plant={plant} onClose={() => setModal(null)} />}
    </div>
  )
}

/* ---------------- modals ---------------- */

function EditModal({ plant, locations, onClose }) {
  const [f, setF] = useState({
    name: plant.name || '', botanical_name: plant.botanical_name || '',
    location_id: plant.location_id || '', medium: plant.medium || 'aroid_mix',
    pot_size: plant.pot_size || 'medium', pot_type: plant.pot_type || 'plastic',
    light: plant.light || 'medium', support_type: plant.support?.type || 'none',
    height_cm: plant.support?.height_cm || '', tags: (plant.tags || []).join(', '),
    notes: plant.notes || '', price: plant.acquired?.price ?? '', source: plant.acquired?.source || '',
  })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const save = async () => {
    await updatePlant(plant, {
      name: f.name, botanical_name: f.botanical_name, location_id: f.location_id || plant.location_id,
      medium: f.medium, pot_size: f.pot_size, pot_type: f.pot_type, light: f.light,
      support: f.support_type === 'none' ? null : { ...(plant.support || { history: [] }), type: f.support_type, height_cm: f.height_cm ? Number(f.height_cm) : null },
      tags: f.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
      notes: f.notes,
      acquired: { ...(plant.acquired || {}), price: f.price === '' ? null : Number(f.price), source: f.source },
    })
    onClose()
  }
  return (
    <Modal title="Edit plant" onClose={onClose} wide>
      <Field label="Name"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Botanical name"><input className="input" value={f.botanical_name} onChange={(e) => set('botanical_name', e.target.value)} /></Field>
      <Field label="Location">
        <select className="input" value={f.location_id} onChange={(e) => set('location_id', e.target.value)}>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.outdoor ? ' (outdoor)' : ''}</option>)}
        </select>
      </Field>
      <Field label="Medium">
        <select className="input" value={f.medium} onChange={(e) => set('medium', e.target.value)}>
          {MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Pot size">
        <Segmented value={f.pot_size} onChange={(v) => set('pot_size', v)} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
      </Field>
      <Field label="Pot type">
        <Segmented value={f.pot_type} onChange={(v) => set('pot_type', v)} options={[{ value: 'plastic', label: 'Plastic' }, { value: 'terracotta', label: 'Terracotta' }, { value: 'ceramic', label: 'Ceramic' }, { value: 'self_watering', label: 'Self-water' }]} />
      </Field>
      <Field label="Light">
        <Segmented value={f.light} onChange={(v) => set('light', v)} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'Bright' }]} />
      </Field>
      <Field label="Support">
        <select className="input" value={f.support_type} onChange={(e) => set('support_type', e.target.value)}>
          <option value="none">None</option>
          <option value="moss_pole_sphagnum">Sphagnum moss pole</option>
          <option value="moss_pole_mesh">Mesh/coir pole</option>
          <option value="plank">Bark plank</option>
          <option value="trellis">Trellis</option>
          <option value="hanging">Hanging</option>
        </select>
      </Field>
      {f.support_type.startsWith('moss') && (
        <Field label="Pole height (cm)"><input className="input" type="number" value={f.height_cm} onChange={(e) => set('height_cm', e.target.value)} /></Field>
      )}
      <Field label="Tags"><input className="input" value={f.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
      <Field label="Source"><input className="input" value={f.source} onChange={(e) => set('source', e.target.value)} /></Field>
      <Field label="Price ($)"><input className="input" type="number" value={f.price} onChange={(e) => set('price', e.target.value)} /></Field>
      <Field label="Notes"><textarea className="input" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      <button className="btn btn-primary" onClick={save}>Save</button>
    </Modal>
  )
}

function RepotModal({ plant, onClose }) {
  const [f, setF] = useState({ medium: plant.medium, pot_size: plant.pot_size, pot_type: plant.pot_type, note: '' })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  return (
    <Modal title="Repot" onClose={onClose}>
      <Field label="New medium">
        <select className="input" value={f.medium} onChange={(e) => set('medium', e.target.value)}>
          {MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="New pot size">
        <Segmented value={f.pot_size} onChange={(v) => set('pot_size', v)} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
      </Field>
      <Field label="Pot type">
        <Segmented value={f.pot_type} onChange={(v) => set('pot_type', v)} options={[{ value: 'plastic', label: 'Plastic' }, { value: 'terracotta', label: 'Terracotta' }, { value: 'ceramic', label: 'Ceramic' }, { value: 'self_watering', label: 'Self-water' }]} />
      </Field>
      <Field label="Note"><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Root condition, mix recipe…" /></Field>
      <p className="muted small">Watering rederives for the new mix; fertilizer pauses ~30 days.</p>
      <button className="btn btn-primary" onClick={() => repot(plant, f).then(onClose)}>Log repot</button>
    </Modal>
  )
}

function TreatModal({ plant, onClose }) {
  const [pest, setPest] = useState('thrips')
  const [product, setProduct] = useState('')
  const cycle = PEST_CYCLES[pest]
  return (
    <Modal title="Start quarantine & treatment" onClose={onClose}>
      <Field label="Problem">
        <select className="input" value={pest} onChange={(e) => setPest(e.target.value)}>
          {Object.entries(PEST_CYCLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Field>
      <Field label="Treating with"><input className="input" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="e.g. spinosad drench" /></Field>
      <p className="muted small">Sets status to Quarantine and schedules repeat treatments every {cycle.interval} days (~{cycle.rounds} rounds) to break the lifecycle. Plants sharing this location get flagged.</p>
      <button className="btn btn-primary" onClick={() => startTreatment(plant, pest, product).then(onClose)}>Start</button>
    </Modal>
  )
}

function PropModal({ plant, onClose }) {
  const [f, setF] = useState({ method: 'sphagnum', nodes: 1, note: '' })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  return (
    <Modal title="Take a cutting" onClose={onClose}>
      <Field label="Method">
        <select className="input" value={f.method} onChange={(e) => set('method', e.target.value)}>
          <option value="sphagnum">Sphagnum</option>
          <option value="water">Water</option>
          <option value="perlite">Perlite</option>
          <option value="pon">Pon</option>
          <option value="soil">Direct to mix</option>
        </select>
      </Field>
      <Field label="Nodes"><input className="input" type="number" min="1" value={f.nodes} onChange={(e) => set('nodes', Number(e.target.value))} /></Field>
      <Field label="Note"><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      <p className="muted small">Creates a prop record with a root-check reminder in 3 weeks. Lineage is preserved when you pot it up.</p>
      <button className="btn btn-primary" onClick={() => takeProp(plant, f).then(onClose)}>Log cutting</button>
    </Modal>
  )
}

function PoleModal({ plant, onClose }) {
  const [what, setWhat] = useState('extended')
  const [height, setHeight] = useState(plant.support?.height_cm || '')
  const [note, setNote] = useState('')
  const save = async () => {
    const entry = { date: todayStr(), what: what + (note ? ` — ${note}` : ''), height_cm: height ? Number(height) : null }
    const support = { ...(plant.support || { type: 'moss_pole_sphagnum' }) }
    support.history = [...(support.history || []), entry]
    if (height) support.height_cm = Number(height)
    await updatePlant(plant, { support })
    await logEvent(plant.id, 'pole_event', { note: entry.what })
    onClose()
  }
  return (
    <Modal title="Pole event" onClose={onClose}>
      <Field label="What happened">
        <Segmented value={what} onChange={setWhat} options={[
          { value: 'extended', label: 'Extended' }, { value: 're-tied', label: 'Re-tied' },
          { value: 'replaced', label: 'Replaced' }, { value: 'refilled', label: 'Refilled' },
        ]} />
      </Field>
      <Field label="New height (cm)"><input className="input" type="number" value={height} onChange={(e) => setHeight(e.target.value)} /></Field>
      <Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn btn-primary" onClick={save}>Log</button>
    </Modal>
  )
}

function NoteModal({ plant, onClose }) {
  const [note, setNote] = useState('')
  return (
    <Modal title="Add note" onClose={onClose}>
      <textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
      <button className="btn btn-primary" onClick={() => logEvent(plant.id, 'note', { note }).then(onClose)}>Save note</button>
    </Modal>
  )
}

function ReminderModal({ plant, onClose }) {
  const [text, setText] = useState('')
  const [due, setDue] = useState(addDays(todayStr(), 7))
  const [recur, setRecur] = useState('')
  return (
    <Modal title="Custom reminder" onClose={onClose}>
      <Field label="Remind me to…"><input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. extend pole when growth passes the tie" autoFocus /></Field>
      <Field label="On"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <Field label="Repeat every (days, blank = once)"><input className="input" type="number" value={recur} onChange={(e) => setRecur(e.target.value)} /></Field>
      <button
        className="btn btn-primary"
        onClick={() => upsert('reminders', { plant_id: plant.id, text, due, recurrence_days: recur ? Number(recur) : null, done: false }).then(onClose)}
      >
        Set reminder
      </button>
    </Modal>
  )
}

function DiagnoseModal({ plant, onClose }) {
  const [photos, setPhotos] = useState([])
  const [desc, setDesc] = useState('')
  const [busy, run] = useBusy()
  const [result, setResult] = useState(null)
  const go = () =>
    run(async () => {
      const context = `Plant: ${plant.name} (${plant.botanical_name || 'unknown'}). Medium: ${plant.medium}. ${desc}`
      const res = await diagnose(photos, context)
      setResult(res)
      await logEvent(plant.id, 'diagnosis', { note: res.verdict, payload: res })
    })
  return (
    <Modal title="Diagnose a symptom" onClose={onClose} wide>
      {!result && (
        <>
          <div className="photo-strip">
            {photos.map((b, i) => <BlobThumb key={i} blob={b} onRemove={() => setPhotos(photos.filter((_, j) => j !== i))} />)}
            <PhotoInput label="Symptom photos" onPhotos={(bs) => setPhotos([...photos, ...bs])} />
          </div>
          <Field label="Describe what you're seeing">
            <textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Yellowing lower leaves over 2 weeks; soil stays wet longer than usual…" />
          </Field>
          {busy ? <Spinner label="Building differential…" /> : (
            <button className="btn btn-primary" disabled={!photos.length && !desc} onClick={go}>Ask Gemini</button>
          )}
        </>
      )}
      {result && (
        <>
          <p className="verdict">{result.verdict}</p>
          {result.urgent && <p className="quirk">⚠ Flagged as urgent.</p>}
          {result.differentials.map((d, i) => (
            <div key={i} className="candidate">
              <div className="candidate-head"><strong>{d.cause}</strong><Chip tone={d.likelihood === 'likely' ? 'danger' : 'tag'}>{d.likelihood}</Chip></div>
              {d.evidence && <div className="small">{d.evidence}</div>}
              {d.check && <div className="small check-hint">✔ Check: {d.check}</div>}
              {d.action && <div className="small">→ {d.action}</div>}
            </div>
          ))}
          <button className="btn" onClick={onClose}>Close (saved to timeline)</button>
        </>
      )}
    </Modal>
  )
}

function ArchiveModal({ plant, onClose }) {
  const [reason, setReason] = useState('')
  return (
    <Modal title="Archive plant" onClose={onClose}>
      <Field label="Reason (the graveyard is data, not shame)">
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="root rot after repot, sold, traded…" autoFocus />
      </Field>
      <button className="btn btn-primary" onClick={() => archivePlant(plant, reason).then(() => { onClose(); nav('plants') })}>Archive</button>
    </Modal>
  )
}
