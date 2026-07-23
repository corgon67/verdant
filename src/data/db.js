// Local IndexedDB layer (Dexie). This is the device's source of truth.
// Every logical table stores documents of shape { id, table, updated_at, deleted, ...fields }.
import Dexie from 'dexie'

export const TABLES = [
  'plants',
  'species_profiles',
  'schedules',
  'events',
  'props',
  'reminders',
  'locations',
  'photos',
  'push_subs',
]

export const db = new Dexie('verdant')

db.version(1).stores({
  docs: 'id, table, updated_at',
  blobs: 'id',
  outbox: 'id',        // doc ids pending push to Supabase
  blob_outbox: 'id',   // photo blob ids pending upload
  kv: 'key',           // device-local settings (never synced)
})

export async function kvGet(key, fallback = null) {
  const row = await db.kv.get(key)
  return row ? row.value : fallback
}

export async function kvSet(key, value) {
  await db.kv.put({ key, value })
}
