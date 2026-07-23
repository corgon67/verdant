import React, { useState } from 'react'
import { all } from '../../data/store.js'
import { useStore, nav, useBusy } from '../hooks.js'
import { PhotoInput, BlobThumb, Field, Segmented, Spinner, ConfidenceBar } from '../components.jsx'
import { identifyPlant, hasKey } from '../../logic/gemini.js'
import { createPlant, ensureSpeciesProfile, ensureDefaultLocation } from '../../logic/actions.js'
import { MEDIA } from '../../logic/care.js'
import { todayStr } from '../../logic/util.js'
import { upsert } from '../../data/store.js'

export default function AddPlant() {
  useStore()
  const [photos, setPhotos] = useState([])
  const [idResult, setIdResult] = useState(null)
  const [busy, run] = useBusy()
  const [saving, setSaving] = useState(false)
  const [hint, setHint] = useState('')

  const [form, setForm] = useState({
    name: '',
    botanical_name: '',
    location_id: '',
    medium: 'aroid_mix',
    pot_size: 'medium',
    pot_type: 'plastic',
    light: 'medium',
    support_type: 'none',
    acclimating: false,
    source: '',
    price: '',
    date: todayStr(),
    tags: '',
    notes: '',
  })
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const locations = all('locations')

  const identify = () =>
    run(async () => {
      const res = await identifyPlant(photos, hint)
      setIdResult(res)
      const top = res.candidates?.[0]
      if (top && !form.name) {
        set('name', top.trade_name)
        setForm((f) => ({ ...f, name: top.trade_name, botanical_name: top.botanical_name }))
      }
    })

  const pickCandidate = (c) => {
    setForm((f) => ({ ...f, name: c.trade_name, botanical_name: c.botanical_name }))
  }

  const save = async (addAnother) => {
    if (!form.name.trim()) { alert('Give the plant a name (or run identification).'); return }
    setSaving(true)
    try {
      let locId = form.location_id
      if (!locId) locId = (await ensureDefaultLocation()).id

      // Species profile: cached if known, one Gemini call if new.
      const profile = await ensureSpeciesProfile(form.name.trim(), form.botanical_name.trim())

      await createPlant(
        {
          name: form.name.trim(),
          botanical_name: form.botanical_name.trim(),
          species_key: profile?.key || null,
          location_id: locId,
          medium: form.medium,
          pot_size: form.pot_size,
          pot_type: form.pot_type,
          light: form.light,
          support: form.support_type === 'none' ? null : { type: form.support_type, height_cm: null, history: [] },
          acclimating: form.acclimating,
          acquired: { date: form.date, source: form.source, price: form.price ? Number(form.price) : null },
          tags: form.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
          notes: form.notes,
          id_result: idResult || null,
        },
        photos
      )
      if (form.acclimating) {
        await upsert('reminders', {
          text: `Graduate ${form.name.trim()} off acclimation?`,
          due: todayStr(new Date(Date.now() + 30 * 86400000)),
          done: false,
        })
      }
      if (addAnother) {
        setPhotos([]); setIdResult(null); setHint('')
        setForm((f) => ({ ...f, name: '', botanical_name: '', source: f.source, price: '', notes: '', tags: f.tags }))
        window.scrollTo(0, 0)
      } else {
        nav('plants')
      }
    } catch (err) {
      alert(err.message || String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Add plant</h1>
        <div className="page-date">Photos → identify → details. Skip anything; backfill later.</div>
      </header>

      <section className="card">
        <div className="photo-strip">
          {photos.map((b, i) => (
            <BlobThumb key={i} blob={b} onRemove={() => setPhotos(photos.filter((_, j) => j !== i))} />
          ))}
          <PhotoInput label={photos.length ? 'More' : 'Photos'} onPhotos={(bs) => setPhotos([...photos, ...bs])} />
        </div>
        {photos.length > 0 && (
          <>
            <p className="muted small">
              For hard IDs, include: whole plant, leaf top + underside, petiole close-up, a node. That's what separates look-alike cultivars.
            </p>
            <input
              className="input"
              placeholder="Optional hint (e.g. 'sold as Vitaflorinum', 'import from Thailand')"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
            />
            <div style={{ height: 8 }} />
            {busy ? (
              <Spinner label="Asking Gemini — differential ID…" />
            ) : (
              <button className="btn" onClick={identify} disabled={!hasKey()}>
                🔎 Identify with Gemini
              </button>
            )}
            {!hasKey() && <p className="muted small">Add your Gemini key in Settings to enable identification.</p>}
          </>
        )}
      </section>

      {idResult && (
        <section className="card">
          <h3>Identification</h3>
          <p className="verdict">{idResult.verdict}</p>
          {idResult.photos_wanted && <p className="muted small">📷 Would help: {idResult.photos_wanted}</p>}
          {(idResult.candidates || []).map((c, i) => (
            <div
              key={i}
              className={'candidate' + (form.name === c.trade_name ? ' candidate-on' : '')}
              onClick={() => pickCandidate(c)}
            >
              <div className="candidate-head">
                <strong>{c.trade_name}</strong>
                <ConfidenceBar value={c.confidence} />
              </div>
              <div className="muted small"><em>{c.botanical_name}</em></div>
              {c.supporting_features && <div className="small">{c.supporting_features}</div>}
              {c.distinguishing_check && <div className="small check-hint">✔ To confirm: {c.distinguishing_check}</div>}
            </div>
          ))}
          <p className="muted small">Tap a candidate to use it — or type your own below. You always have the last word.</p>
        </section>
      )}

      <section className="card">
        <Field label="Name (trade name)">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Monstera Albo" />
        </Field>
        <Field label="Botanical name">
          <input className="input" value={form.botanical_name} onChange={(e) => set('botanical_name', e.target.value)} placeholder="e.g. Monstera deliciosa 'Albo-Variegata'" />
        </Field>
        <Field label="Location">
          <select className="input" value={form.location_id} onChange={(e) => set('location_id', e.target.value)}>
            <option value="">{locations.length ? 'Choose…' : 'Home (created automatically)'}</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}{l.outdoor ? ' (outdoor)' : ''}</option>
            ))}
          </select>
        </Field>
        <Field label="Growing medium">
          <select className="input" value={form.medium} onChange={(e) => set('medium', e.target.value)}>
            {MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>
        <Field label="Pot size">
          <Segmented value={form.pot_size} onChange={(v) => set('pot_size', v)} options={[
            { value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' },
          ]} />
        </Field>
        <Field label="Pot type">
          <Segmented value={form.pot_type} onChange={(v) => set('pot_type', v)} options={[
            { value: 'plastic', label: 'Plastic' }, { value: 'terracotta', label: 'Terracotta' },
            { value: 'ceramic', label: 'Ceramic' }, { value: 'self_watering', label: 'Self-water' },
          ]} />
        </Field>
        <Field label="Light">
          <Segmented value={form.light} onChange={(v) => set('light', v)} options={[
            { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'Bright' },
          ]} />
        </Field>
        <Field label="Support">
          <select className="input" value={form.support_type} onChange={(e) => set('support_type', e.target.value)}>
            <option value="none">None</option>
            <option value="moss_pole_sphagnum">Sphagnum moss pole</option>
            <option value="moss_pole_mesh">Mesh/coir pole</option>
            <option value="plank">Bark plank</option>
            <option value="trellis">Trellis</option>
            <option value="hanging">Hanging</option>
          </select>
        </Field>
        <Field label="Acclimating?" hint="Fresh import or new arrival: gentler regimen, fertilizer paused, check-first watering, 30-day graduation reminder.">
          <Segmented value={form.acclimating ? 'yes' : 'no'} onChange={(v) => set('acclimating', v === 'yes')} options={[
            { value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' },
          ]} />
        </Field>
      </section>

      <section className="card">
        <h3>Acquisition</h3>
        <Field label="Source"><input className="input" value={form.source} onChange={(e) => set('source', e.target.value)} placeholder="Seller, show, trade…" /></Field>
        <Field label="Price ($)"><input className="input" type="number" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} /></Field>
        <Field label="Date"><input className="input" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} /></Field>
        <Field label="Tags" hint="Comma-separated: grail, import, for-trade, cabinet…">
          <input className="input" value={form.tags} onChange={(e) => set('tags', e.target.value)} />
        </Field>
        <Field label="Notes"><textarea className="input" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </section>

      <div className="save-row">
        <button className="btn btn-primary" disabled={saving} onClick={() => save(false)}>
          {saving ? 'Saving…' : 'Save plant'}
        </button>
        <button className="btn" disabled={saving} onClick={() => save(true)}>
          Save + add another
        </button>
      </div>
      {saving && <Spinner label="Saving — building care plan (one-time Gemini call for new species)…" />}
    </div>
  )
}
