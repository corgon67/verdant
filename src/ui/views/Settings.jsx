import React, { useEffect, useState } from 'react'
import JSZip from 'jszip'
import { all, getSetting, setSetting, exportJson, importJson, getPhotoBlob, upsert, remove } from '../../data/store.js'
import * as sync from '../../data/sync.js'
import { useStore, useBusy } from '../hooks.js'
import { Field, Segmented, Spinner } from '../components.jsx'
import { listModels, hasKey } from '../../logic/gemini.js'
import { enablePush, disablePush, pushEnabled, pushSupported } from '../../logic/push.js'
import { download, todayStr } from '../../logic/util.js'

export default function Settings() {
  useStore()
  const [busy, run] = useBusy()
  const [models, setModels] = useState(null)
  const [syncStatus, setSyncStatus] = useState(sync.getSyncStatus())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pushOn, setPushOn] = useState(false)
  const [locName, setLocName] = useState('')
  const [locOutdoor, setLocOutdoor] = useState(false)

  useEffect(() => sync.onSyncStatus(setSyncStatus), [])
  useEffect(() => { pushEnabled().then(setPushOn) }, [])

  const locations = all('locations')

  const exportAll = () =>
    run(async () => {
      const data = await exportJson()
      const zip = new JSZip()
      zip.file('verdant-data.json', JSON.stringify(data, null, 2))
      const photosDir = zip.folder('photos')
      for (const p of data.tables.photos || []) {
        const blob = await getPhotoBlob(p.id)
        if (blob) photosDir.file(`${p.id}.jpg`, blob)
      }
      const out = await zip.generateAsync({ type: 'blob' })
      download(`verdant-backup-${todayStr()}.zip`, out, 'application/zip')
    })

  return (
    <div className="page">
      <header className="page-head"><h1>Settings</h1></header>

      <section className="card">
        <h3>🤖 Gemini</h3>
        <Field label="API key" hint="Stored only on this device. Get one at aistudio.google.com — free tier is plenty for this app's usage pattern.">
          <input
            className="input" type="password" placeholder="AIza…"
            value={getSetting('geminiKey') || ''}
            onChange={(e) => setSetting('geminiKey', e.target.value.trim())}
          />
        </Field>
        <Field label="Model (profiles & general)" hint="Default: gemini-3.6-flash">
          <input className="input" value={getSetting('geminiModel') || ''} placeholder="gemini-3.6-flash"
            onChange={(e) => setSetting('geminiModel', e.target.value.trim())} list="model-list" />
        </Field>
        <Field label="Model for hard IDs & diagnosis" hint="A pro-tier model helps on look-alike cultivars. Leave blank to use the model above.">
          <input className="input" value={getSetting('geminiModelPro') || ''} placeholder="(optional, e.g. a pro model)"
            onChange={(e) => setSetting('geminiModelPro', e.target.value.trim())} list="model-list" />
        </Field>
        {models && <datalist id="model-list">{models.map((m) => <option key={m} value={m} />)}</datalist>}
        <button className="btn btn-small" disabled={!hasKey() || busy}
          onClick={() => run(async () => setModels(await listModels()))}>
          {models ? `${models.length} models loaded` : 'Fetch available models'}
        </button>
      </section>

      <section className="card">
        <h3>☁️ Sync (Supabase)</h3>
        <p className="muted small">
          Optional. Without it the app is local-only (this device). With it: multi-device sync, photo backup, and push digests.
          Setup steps are in the README.
        </p>
        <Field label="Supabase URL">
          <input className="input" placeholder="https://xxxx.supabase.co" value={getSetting('supabaseUrl') || ''}
            onChange={(e) => { setSetting('supabaseUrl', e.target.value.trim()); sync.resetClient() }} />
        </Field>
        <Field label="Supabase anon key">
          <input className="input" type="password" value={getSetting('supabaseAnonKey') || ''}
            onChange={(e) => { setSetting('supabaseAnonKey', e.target.value.trim()); sync.resetClient() }} />
        </Field>
        {getSetting('supabaseUrl') && getSetting('supabaseAnonKey') && !sync.isAuthed() && (
          <>
            <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Password"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <div className="btn-row">
              <button className="btn btn-small" disabled={busy} onClick={() => run(() => sync.signIn(email, password))}>Sign in</button>
              <button className="btn btn-small btn-ghost" disabled={busy}
                onClick={() => run(async () => { await sync.signUp(email, password); alert('Account created. Check email for confirmation if required, then sign in.') })}>
                Create account
              </button>
            </div>
          </>
        )}
        {sync.isAuthed() && (
          <div className="btn-row">
            <button className="btn btn-small" disabled={busy} onClick={() => run(() => sync.syncNow())}>Sync now</button>
            <button className="btn btn-small btn-ghost" onClick={() => sync.signOut()}>Sign out</button>
          </div>
        )}
        <p className="muted small">
          Status: {syncStatus.mode}{syncStatus.state === 'syncing' ? ' · syncing…' : ''}
          {syncStatus.lastSync ? ` · last sync ${new Date(syncStatus.lastSync).toLocaleTimeString()}` : ''}
          {syncStatus.error ? ` · ⚠ ${syncStatus.error}` : ''}
        </p>
      </section>

      <section className="card">
        <h3>🔔 Notifications</h3>
        <p className="muted small">
          One consolidated push each morning with everything due, plus outdoor weather alerts.
          Requires Supabase sync + the scheduled function (README). On iPhone: install to home screen first.
        </p>
        <Field label="VAPID public key" hint="From `npx web-push generate-vapid-keys` — the same key pair goes into Netlify env vars.">
          <input className="input" value={getSetting('vapidPublicKey') || ''} onChange={(e) => setSetting('vapidPublicKey', e.target.value.trim())} />
        </Field>
        <div className="btn-row">
          {!pushOn ? (
            <button className="btn btn-small" disabled={busy || !pushSupported()}
              onClick={() => run(async () => { await enablePush(); setPushOn(true) })}>
              Enable push on this device
            </button>
          ) : (
            <button className="btn btn-small btn-ghost" disabled={busy}
              onClick={() => run(async () => { await disablePush(); setPushOn(false) })}>
              Disable push
            </button>
          )}
        </div>
        {!pushSupported() && <p className="muted small">Push not available in this browser context.</p>}
      </section>

      <section className="card">
        <h3>📍 Locations & weather</h3>
        {locations.map((l) => (
          <div key={l.id} className="loc-row">
            <span>{l.outdoor ? '🌤' : '🏠'} {l.name}</span>
            <span className="btn-row">
              <button className="btn btn-small btn-ghost" onClick={() => upsert('locations', { ...l, outdoor: !l.outdoor })}>
                {l.outdoor ? 'make indoor' : 'make outdoor'}
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => confirm(`Delete location "${l.name}"?`) && remove('locations', l.id)}>✕</button>
            </span>
          </div>
        ))}
        <div className="btn-row">
          <input className="input" style={{ flex: 1 }} placeholder="New location name" value={locName} onChange={(e) => setLocName(e.target.value)} />
          <label className="small" style={{ whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={locOutdoor} onChange={(e) => setLocOutdoor(e.target.checked)} /> outdoor
          </label>
          <button className="btn btn-small" disabled={!locName.trim()}
            onClick={() => { upsert('locations', { name: locName.trim(), outdoor: locOutdoor, sort: locations.length }); setLocName(''); setLocOutdoor(false) }}>
            Add
          </button>
        </div>
        <Field label="Your coordinates (for outdoor weather)" hint="Used with Open-Meteo (free, no key). Tap to auto-fill.">
          <div className="btn-row">
            <input className="input" placeholder="lat" value={getSetting('lat') ?? ''} onChange={(e) => setSetting('lat', e.target.value)} />
            <input className="input" placeholder="lon" value={getSetting('lon') ?? ''} onChange={(e) => setSetting('lon', e.target.value)} />
            <button className="btn btn-small" onClick={() =>
              navigator.geolocation?.getCurrentPosition((pos) => {
                setSetting('lat', pos.coords.latitude.toFixed(3))
                setSetting('lon', pos.coords.longitude.toFixed(3))
              })
            }>📍</button>
          </div>
        </Field>
        <Field label="Cold alert threshold (°F)" hint="You'll get an alert when the forecast low crosses this and plants are outside.">
          <input className="input" type="number" value={getSetting('coldThresholdF') ?? 55} onChange={(e) => setSetting('coldThresholdF', e.target.value)} />
        </Field>
      </section>

      <section className="card">
        <h3>💾 Backup & data</h3>
        <div className="btn-row">
          {busy ? <Spinner label="Working…" /> : (
            <>
              <button className="btn btn-small" onClick={exportAll}>Export all (zip)</button>
              <button className="btn btn-small btn-ghost" onClick={() => run(async () => {
                const data = await exportJson()
                download(`verdant-data-${todayStr()}.json`, JSON.stringify(data, null, 2))
              })}>JSON only</button>
              <label className="btn btn-small btn-ghost">
                Import
                <input type="file" accept=".json,.zip" hidden onChange={async (e) => {
                  const f = e.target.files[0]
                  e.target.value = ''
                  if (!f) return
                  run(async () => {
                    if (f.name.endsWith('.zip')) {
                      const zip = await JSZip.loadAsync(f)
                      const dataFile = zip.file('verdant-data.json')
                      if (!dataFile) throw new Error('Zip does not contain verdant-data.json')
                      const data = JSON.parse(await dataFile.async('string'))
                      const n = await importJson(data)
                      const { db } = await import('../../data/db.js')
                      const photoFiles = zip.folder('photos')?.file(/.*/) || []
                      for (const pf of photoFiles) {
                        const id = pf.name.split('/').pop().replace('.jpg', '')
                        const blob = await pf.async('blob')
                        await db.blobs.put({ id, blob })
                      }
                      alert(`Imported ${n} records and ${photoFiles.length} photos.`)
                    } else {
                      const data = JSON.parse(await f.text())
                      alert(`Imported ${await importJson(data)} records.`)
                    }
                  })
                }} />
              </label>
            </>
          )}
        </div>
        <p className="muted small">Your data is yours — the export restores fully into any Verdant install.</p>
      </section>

      <p className="muted small center">Verdant · no fluff, no streaks, no plant moods 🌿</p>
    </div>
  )
}
