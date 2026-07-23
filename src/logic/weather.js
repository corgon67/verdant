// Outdoor plant weather logic via Open-Meteo (free, keyless).
import { getSetting } from '../data/store.js'

let cache = null
let cacheAt = 0

export async function getForecast(lat, lon) {
  if (cache && Date.now() - cacheAt < 30 * 60 * 1000) return cache
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=temperature_2m_min,temperature_2m_max,precipitation_sum,precipitation_probability_max` +
    `&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto&forecast_days=4`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Weather fetch failed')
  cache = await res.json()
  cacheAt = Date.now()
  return cache
}

// Returns { rainSkip, rainNote, coldAlert, heatAlert, daily } or null if not configured.
export async function assessOutdoor() {
  const lat = getSetting('lat')
  const lon = getSetting('lon')
  if (lat == null || lon == null || lat === '' || lon === '') return null
  const coldF = Number(getSetting('coldThresholdF', 55))
  const heatF = Number(getSetting('heatThresholdF', 100))
  let fc
  try {
    fc = await getForecast(lat, lon)
  } catch {
    return null
  }
  const d = fc.daily
  if (!d) return null
  const out = { rainSkip: false, rainNote: null, coldAlert: null, heatAlert: null, daily: d }

  // Rain skip: meaningful rain today or tomorrow (>= 0.25in and >= 50% probability)
  for (let i = 0; i < Math.min(2, d.time.length); i++) {
    if ((d.precipitation_sum[i] ?? 0) >= 0.25 && (d.precipitation_probability_max?.[i] ?? 100) >= 50) {
      out.rainSkip = true
      out.rainNote = `${d.precipitation_sum[i].toFixed(1)}" rain expected ${i === 0 ? 'today' : 'tomorrow'}`
      break
    }
  }
  for (let i = 0; i < d.time.length; i++) {
    if (d.temperature_2m_min[i] <= coldF) {
      const day = i === 0 ? 'tonight' : new Date(d.time[i] + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' })
      out.coldAlert = `Low of ${Math.round(d.temperature_2m_min[i])}°F ${day} — below your ${coldF}°F threshold`
      break
    }
  }
  for (let i = 0; i < d.time.length; i++) {
    if (d.temperature_2m_max[i] >= heatF) {
      const day = i === 0 ? 'today' : new Date(d.time[i] + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' })
      out.heatAlert = `High of ${Math.round(d.temperature_2m_max[i])}°F ${day}`
      break
    }
  }
  return out
}
