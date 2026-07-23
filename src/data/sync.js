// Optional Supabase sync: last-write-wins by updated_at.
// The app is fully functional without this (local-only mode).
import { createClient } from '@supabase/supabase-js'
import { db, TABLES, kvGet, kvSet } from './db.js'

let client = null
let session = null
let pushTimer = null
let autoTimer = null
let syncing = false

const statusListeners = new Set()
let status = { mode: 'local', state: 'idle', error: null, lastSync: null }

export function onSyncStatus(fn) {
  statusListeners.add(fn)
  fn(status)
  return () => statusListeners.delete(fn)
}
function setStatus(patch) {
  status = { ...status, ...patch }
  for (const fn of statusListeners) fn(status)
}

export function getSyncStatus() {
  return status
}

async function getConfig() {
  const settings = (await kvGet('settings')) || {}
  return { url: settings.supabaseUrl, key: settings.supabaseAnonKey }
}

export async function getClient() {
  if (client) return client
  const { url, key } = await getConfig()
  if (!url || !key) return null
  client = createClient(url, key, { auth: { persistSession: true, storageKey: 'verdant-auth' } })
  const { data } = await client.auth.getSession()
  session = data.session
  client.auth.onAuthStateChange((_e, s) => {
    session = s
    setStatus({ mode: s ? 'synced' : 'needs-auth' })
  })
  setStatus({ mode: session ? 'synced' : 'needs-auth' })
  return client
}

export function resetClient() {
  client = null
  session = null
}

export async function signIn(email, password) {
  const c = await getClient()
  if (!c) throw new Error('Supabase is not configured')
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw error
  await syncNow()
}

export async function signUp(email, password) {
  const c = await getClient()
  if (!c) throw new Error('Supabase is not configured')
  const { error } = await c.auth.signUp({ email, password })
  if (error) throw error
}

export async function signOut() {
  const c = await getClient()
  if (c) await c.auth.signOut()
}

export function isAuthed() {
  return !!session
}

export function requestPush() {
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => syncNow().catch(() => {}), 1500)
}

export function startAutoSync() {
  clearInterval(autoTimer)
  autoTimer = setInterval(() => syncNow().catch(() => {}), 5 * 60 * 1000)
  syncNow().catch(() => {})
  window.addEventListener('online', () => syncNow().catch(() => {}))
}

export async function syncNow() {
  if (syncing) return
  const c = await getClient()
  if (!c || !session) return
  syncing = true
  setStatus({ state: 'syncing', error: null })
  try {
    await pushOutbox(c)
    await pushBlobs(c)
    await pullAll(c)
    const t = new Date().toISOString()
    await kvSet('last_sync_at', t)
    setStatus({ state: 'idle', lastSync: t, mode: 'synced' })
  } catch (err) {
    setStatus({ state: 'idle', error: err.message || String(err) })
    throw err
  } finally {
    syncing = false
  }
}

async function pushOutbox(c) {
  const pending = await db.outbox.toArray()
  if (!pending.length) return
  const docs = (await db.docs.bulkGet(pending.map((p) => p.id))).filter(Boolean)
  const byTable = {}
  for (const d of docs) (byTable[d.table] ||= []).push(d)
  for (const [table, rows] of Object.entries(byTable)) {
    const payload = rows.map((d) => ({
      id: d.id,
      owner: session.user.id,
      data: d,
      updated_at: d.updated_at,
      deleted: !!d.deleted,
    }))
    const { error } = await c.from(table).upsert(payload)
    if (error) throw error
  }
  await db.outbox.bulkDelete(pending.map((p) => p.id))
}

async function pushBlobs(c) {
  const pending = await db.blob_outbox.toArray()
  for (const p of pending) {
    const row = await db.blobs.get(p.id)
    if (!row) { await db.blob_outbox.delete(p.id); continue }
    const path = `${session.user.id}/${p.id}`
    const { error } = await c.storage.from('photos').upload(path, row.blob, { upsert: true, contentType: row.blob.type || 'image/jpeg' })
    if (error && !String(error.message || '').includes('already exists')) throw error
    await db.blob_outbox.delete(p.id)
  }
}

async function pullAll(c) {
  const last = (await kvGet('last_sync_at')) || '1970-01-01T00:00:00Z'
  const incoming = []
  for (const table of TABLES) {
    const { data, error } = await c.from(table).select('data, updated_at, deleted').gt('updated_at', last)
    if (error) throw error
    for (const row of data || []) {
      incoming.push({ ...row.data, table, deleted: row.deleted || row.data.deleted || false })
    }
  }
  if (incoming.length) {
    const { applyRemote } = await import('./store.js')
    await applyRemote(incoming)
  }
}

export async function downloadPhoto(photoId) {
  const c = await getClient()
  if (!c || !session) return null
  const path = `${session.user.id}/${photoId}`
  const { data, error } = await c.storage.from('photos').download(path)
  if (error) return null
  return data
}
