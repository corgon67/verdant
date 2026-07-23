// In-memory reactive store over Dexie, with optional Supabase sync.
// The whole collection is loaded into memory (fine for thousands of docs).
import { db, TABLES, kvGet, kvSet } from './db.js'
import { uid, nowIso } from '../logic/util.js'
import * as sync from './sync.js'

const state = {
  ready: false,
  docs: {}, // table -> Map(id -> doc)
  settings: {},
}
for (const t of TABLES) state.docs[t] = new Map()

const listeners = new Set()
export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
let notifyQueued = false
function notify() {
  if (notifyQueued) return
  notifyQueued = true
  queueMicrotask(() => {
    notifyQueued = false
    for (const fn of listeners) fn()
  })
}

export function getState() {
  return state
}

export function all(table) {
  return [...state.docs[table].values()].filter((d) => !d.deleted)
}

export function get(table, id) {
  const d = state.docs[table].get(id)
  return d && !d.deleted ? d : null
}

export function getSetting(key, fallback = null) {
  return key in state.settings ? state.settings[key] : fallback
}

export async function setSetting(key, value) {
  state.settings[key] = value
  await kvSet('settings', { ...state.settings })
  notify()
}

export async function initStore() {
  state.settings = (await kvGet('settings')) || {}
  const rows = await db.docs.toArray()
  for (const row of rows) {
    if (state.docs[row.table]) state.docs[row.table].set(row.id, row)
  }
  state.ready = true
  notify()
  // Fire-and-forget background sync if configured.
  sync.startAutoSync()
}

export async function upsert(table, doc) {
  const existing = doc.id ? state.docs[table].get(doc.id) : null
  const merged = {
    ...(existing || {}),
    ...doc,
    id: doc.id || uid(),
    table,
    updated_at: nowIso(),
    deleted: doc.deleted === true,
  }
  state.docs[table].set(merged.id, merged)
  await db.docs.put(merged)
  await db.outbox.put({ id: merged.id })
  notify()
  sync.requestPush()
  return merged
}

export async function remove(table, id) {
  const existing = state.docs[table].get(id)
  if (!existing) return
  await upsert(table, { ...existing, deleted: true })
}

// Called by the sync layer when remote docs arrive. Does NOT re-enqueue to outbox.
export async function applyRemote(docs) {
  let changed = false
  for (const doc of docs) {
    if (!state.docs[doc.table]) continue
    const local = state.docs[doc.table].get(doc.id)
    if (local && local.updated_at >= doc.updated_at) continue
    state.docs[doc.table].set(doc.id, doc)
    await db.docs.put(doc)
    changed = true
  }
  if (changed) notify()
}

/* ---------------- photos ---------------- */

const urlCache = new Map() // photoId -> objectURL

export async function savePhoto(plantId, blob, caption = '') {
  const photo = await upsert('photos', {
    plant_id: plantId,
    ts: nowIso(),
    caption,
    mime: blob.type || 'image/jpeg',
  })
  await db.blobs.put({ id: photo.id, blob })
  await db.blob_outbox.put({ id: photo.id })
  sync.requestPush()
  return photo
}

export async function getPhotoUrl(photoId) {
  if (urlCache.has(photoId)) return urlCache.get(photoId)
  const row = await db.blobs.get(photoId)
  if (row) {
    const url = URL.createObjectURL(row.blob)
    urlCache.set(photoId, url)
    return url
  }
  // Not on this device — try Supabase storage.
  const blob = await sync.downloadPhoto(photoId)
  if (blob) {
    await db.blobs.put({ id: photoId, blob })
    const url = URL.createObjectURL(blob)
    urlCache.set(photoId, url)
    return url
  }
  return null
}

export async function getPhotoBlob(photoId) {
  const row = await db.blobs.get(photoId)
  if (row) return row.blob
  return sync.downloadPhoto(photoId)
}

/* ---------------- export / import ---------------- */

export async function exportJson() {
  const out = { exported_at: nowIso(), app: 'verdant', version: 1, tables: {} }
  for (const t of TABLES) {
    if (t === 'push_subs') continue
    out.tables[t] = [...state.docs[t].values()].filter((d) => !d.deleted)
  }
  return out
}

export async function importJson(data) {
  if (!data || !data.tables) throw new Error('Not a Verdant export file')
  let count = 0
  for (const [table, docs] of Object.entries(data.tables)) {
    if (!state.docs[table]) continue
    for (const doc of docs) {
      await upsert(table, { ...doc, table })
      count++
    }
  }
  return count
}
