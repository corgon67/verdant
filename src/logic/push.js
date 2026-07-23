// Web-push subscription management. Requires Supabase mode (the scheduled
// Netlify function reads subscriptions + due tasks from Supabase).
import { getSetting, upsert, all } from '../data/store.js'
import { isAuthed } from '../data/sync.js'

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('Push is not supported in this browser. On iPhone, install the app to your home screen first.')
  if (!isAuthed()) throw new Error('Push requires Supabase sync (Settings → Sync) so the daily digest can read your schedule.')
  const vapid = getSetting('vapidPublicKey')
  if (!vapid) throw new Error('Add your VAPID public key in Settings first (see README — one command generates it).')

  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notification permission was not granted.')

  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapid.trim()),
  })
  const json = sub.toJSON()
  // One subscription doc per endpoint.
  const existing = all('push_subs').find((s) => s.endpoint === json.endpoint)
  await upsert('push_subs', {
    ...(existing || {}),
    endpoint: json.endpoint,
    keys: json.keys,
    ua: navigator.userAgent.slice(0, 120),
    tz_offset_minutes: new Date().getTimezoneOffset(),
  })
  return true
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (sub) {
    const json = sub.toJSON()
    const existing = all('push_subs').find((s) => s.endpoint === json.endpoint)
    if (existing) await upsert('push_subs', { ...existing, deleted: true })
    await sub.unsubscribe()
  }
}

export async function pushEnabled() {
  if (!pushSupported()) return false
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    return !!sub
  } catch {
    return false
  }
}
