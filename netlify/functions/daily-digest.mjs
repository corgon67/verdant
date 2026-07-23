// Scheduled Netlify function: sends one consolidated web-push digest each
// morning with everything due, plus weather alerts for outdoor plants.
//
// Required environment variables (Netlify → Site settings → Environment):
//   SUPABASE_URL              your Supabase project URL
//   SUPABASE_SERVICE_ROLE     the service_role key (Server-side only! Never in the client)
//   VAPID_PUBLIC_KEY          from `npx web-push generate-vapid-keys`
//   VAPID_PRIVATE_KEY         from the same command
//   VAPID_SUBJECT             mailto:you@example.com
import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'

function todayStr(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

async function fetchTable(sb, table) {
  const { data, error } = await sb.from(table).select('data, deleted')
  if (error) throw error
  return (data || []).filter((r) => !r.deleted && !r.data?.deleted).map((r) => r.data)
}

async function weatherAlerts(locations, settings) {
  const outdoor = locations.filter((l) => l.outdoor && l.lat != null && l.lon != null)
  const alerts = []
  const seen = new Set()
  for (const loc of outdoor) {
    const key = `${loc.lat},${loc.lon}`
    if (seen.has(key)) continue
    seen.add(key)
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
        `&daily=temperature_2m_min,precipitation_sum&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto&forecast_days=2`
      const res = await fetch(url)
      if (!res.ok) continue
      const fc = await res.json()
      const min = Math.min(...(fc.daily?.temperature_2m_min || [99]))
      const cold = settings.coldThresholdF ?? 55
      if (min <= cold) alerts.push(`Cold alert: low of ${Math.round(min)}°F at ${loc.name}`)
    } catch {
      /* weather is best-effort */
    }
  }
  return alerts
}

export default async () => {
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE)
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  )

  const [plants, schedules, reminders, locations, subs] = await Promise.all([
    fetchTable(sb, 'plants'),
    fetchTable(sb, 'schedules'),
    fetchTable(sb, 'reminders'),
    fetchTable(sb, 'locations'),
    fetchTable(sb, 'push_subs'),
  ])
  if (!subs.length) return new Response('no subscribers')

  const today = todayStr()
  const plantById = new Map(plants.map((p) => [p.id, p]))
  const active = (s) => {
    const p = plantById.get(s.plant_id)
    return p && !p.archived && !s.paused && s.next_due && s.next_due <= today
  }
  const due = schedules.filter(active)
  const dueReminders = reminders.filter((r) => !r.done && r.due && r.due <= today)

  const counts = {}
  for (const s of due) counts[s.type] = (counts[s.type] || 0) + 1
  const labels = { water: 'watering', fertilize: 'feed', pole: 'pole top-up', flush: 'flush', pest_check: 'pest check', custom: 'task' }
  const parts = Object.entries(counts).map(([t, n]) => `${n} ${labels[t] || t}${n > 1 && (labels[t] || t).slice(-1) !== 's' ? 's' : ''}`)
  if (dueReminders.length) parts.push(`${dueReminders.length} reminder${dueReminders.length > 1 ? 's' : ''}`)

  const alerts = await weatherAlerts(locations, {})
  const total = due.length + dueReminders.length

  if (!total && !alerts.length) return new Response('nothing due')

  let title, body
  if (alerts.length) {
    title = alerts[0]
    body = total ? `Plus ${total} task${total > 1 ? 's' : ''} due today.` : 'Check your outdoor plants.'
  } else {
    title = `${total} plant task${total > 1 ? 's' : ''} today`
    body = parts.join(', ')
    const first = due[0] && plantById.get(due[0].plant_id)
    if (total <= 3 && first) {
      body = due.map((s) => `${labels[s.type] || s.type}: ${plantById.get(s.plant_id)?.name || '?'}`).join(' · ')
    }
  }

  const payload = JSON.stringify({ title, body, url: '/', tag: 'verdant-digest' })
  let sent = 0
  for (const sub of subs) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload)
      sent++
    } catch (err) {
      // 404/410 = dead subscription; mark deleted so we stop trying.
      if (err.statusCode === 404 || err.statusCode === 410) {
        await sb.from('push_subs').update({ deleted: true }).eq('id', sub.id)
      }
    }
  }
  return new Response(`sent ${sent}/${subs.length}: ${title}`)
}
