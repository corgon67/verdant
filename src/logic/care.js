// The care engine: derives per-plant schedules from species knowledge +
// plant-specific modifiers, and learns from observed reality.
// No black boxes — every derivation is stored and displayed.
import { todayStr, addDays, daysBetween } from './util.js'

export const MEDIA = [
  { value: 'aroid_mix', label: 'Chunky aroid mix' },
  { value: 'soil', label: 'Potting soil' },
  { value: 'sphagnum', label: 'Sphagnum moss' },
  { value: 'pon', label: 'Pon / lechuza' },
  { value: 'semi_hydro', label: 'Semi-hydro (LECA)' },
  { value: 'mounted', label: 'Mounted' },
]

export const DEFAULT_WATER_DAYS = {
  aroid_mix: 8,
  soil: 9,
  sphagnum: 5,
  pon: 12,
  semi_hydro: 12,
  mounted: 3,
}

export const SCHEDULE_TYPES = {
  water: { label: 'Water', verb: 'Watered' },
  fertilize: { label: 'Fertilize', verb: 'Fertilized' },
  pole: { label: 'Pole moisture', verb: 'Pole topped up' },
  flush: { label: 'Flush pot', verb: 'Flushed' },
  pest_check: { label: 'Pest check', verb: 'Checked for pests' },
  custom: { label: 'Custom', verb: 'Done' },
}

export function isWinter(date = new Date()) {
  const m = date.getMonth() + 1 // 1-12
  return m === 11 || m === 12 || m === 1 || m === 2
}

// ---- derivation ------------------------------------------------------------

export function deriveWater(plant, profile) {
  const care = profile?.care || {}
  const water = care.water || {}
  const medium = plant.medium || 'aroid_mix'
  let base =
    (water.days_by_medium && Number(water.days_by_medium[medium])) ||
    Number(water.days_default) ||
    DEFAULT_WATER_DAYS[medium] ||
    7

  const mods = []
  if (plant.pot_size === 'small') mods.push({ label: 'Small pot', days: -1 })
  if (plant.pot_size === 'large') mods.push({ label: 'Large pot', days: +1 })
  if (plant.pot_type === 'terracotta') mods.push({ label: 'Terracotta', days: -1 })
  if (plant.pot_type === 'self_watering') mods.push({ label: 'Self-watering', days: +3 })
  if (plant.light === 'high') mods.push({ label: 'Bright light', days: -1 })
  if (plant.light === 'low') mods.push({ label: 'Low light', days: +2 })
  if (water.seasonal !== false && isWinter()) {
    mods.push({ label: 'Winter', days: Math.max(1, Math.round(base * 0.3)) })
  }

  const checkFirst =
    plant.acclimating ||
    water.overwater_sensitivity === 'high' ||
    water.dry_back === 'dry_fully'

  return { base, mods, checkFirst }
}

export function effectiveInterval(schedule) {
  const modSum = (schedule.mods || []).reduce((s, m) => s + m.days, 0)
  const raw = (schedule.base || 7) + modSum + (schedule.user_adjust || 0)
  return Math.max(1, Math.round(raw))
}

export function derivationText(schedule) {
  const parts = [`Base ${schedule.base}d`]
  for (const m of schedule.mods || []) {
    parts.push(`${m.days > 0 ? '+' : '−'}${Math.abs(m.days)}d ${m.label.toLowerCase()}`)
  }
  const ua = schedule.user_adjust || 0
  if (ua) parts.push(`${ua > 0 ? '+' : '−'}${Math.abs(ua)}d learned`)
  return parts.join(' · ')
}

// Build (or rebuild) the automatic schedules for a plant.
// Returns an array of schedule docs (without ids for new ones).
export function buildSchedules(plant, profile, existing = []) {
  const out = []
  const byType = Object.fromEntries(existing.map((s) => [s.type, s]))
  const today = todayStr()

  // Water
  {
    const prev = byType.water
    const { base, mods, checkFirst } = deriveWater(plant, profile)
    const sched = {
      ...(prev || {}),
      plant_id: plant.id,
      type: 'water',
      mode: prev?.mode || 'auto',
      base,
      mods,
      check_first: checkFirst,
      user_adjust: prev?.user_adjust || 0,
      paused: prev?.paused || false,
      last_done: prev?.last_done || null,
    }
    if (sched.mode === 'manual' && prev) {
      sched.base = prev.base
      sched.mods = []
    }
    const interval = effectiveInterval(sched)
    sched.next_due = prev?.next_due || addDays(today, Math.ceil(interval / 2))
    out.push(sched)
  }

  // Fertilize
  {
    const prev = byType.fertilize
    const care = profile?.care || {}
    const base = Number(care.fertilizer?.interval_days) || 21
    const paused =
      plant.acclimating || plant.status === 'quarantine' || isWinter()
        ? true
        : prev?.paused || false
    out.push({
      ...(prev || {}),
      plant_id: plant.id,
      type: 'fertilize',
      mode: prev?.mode || 'auto',
      base,
      mods: [],
      user_adjust: prev?.user_adjust || 0,
      paused,
      last_done: prev?.last_done || null,
      next_due: prev?.next_due || addDays(today, base),
    })
  }

  // Sphagnum pole moisture
  if (plant.support?.type === 'moss_pole_sphagnum') {
    const prev = byType.pole
    out.push({
      ...(prev || {}),
      plant_id: plant.id,
      type: 'pole',
      mode: prev?.mode || 'auto',
      base: 3,
      mods: [],
      user_adjust: prev?.user_adjust || 0,
      paused: prev?.paused || false,
      last_done: prev?.last_done || null,
      next_due: prev?.next_due || addDays(today, 2),
    })
  }

  // Flush (salt buildup) — only for fertilized media that hold salts
  if (['aroid_mix', 'soil', 'sphagnum'].includes(plant.medium)) {
    const prev = byType.flush
    out.push({
      ...(prev || {}),
      plant_id: plant.id,
      type: 'flush',
      mode: prev?.mode || 'auto',
      base: 90,
      mods: [],
      user_adjust: prev?.user_adjust || 0,
      paused: prev?.paused ?? true, // off by default; enable per plant
      last_done: prev?.last_done || null,
      next_due: prev?.next_due || addDays(today, 90),
    })
  }

  return out
}

// ---- events & learning -----------------------------------------------------

export function markDone(schedule, dateStr = todayStr()) {
  const interval = effectiveInterval(schedule)
  return { ...schedule, last_done: dateStr, next_due: addDays(dateStr, interval) }
}

// Moisture verdict feedback: nudge the learned adjustment, damped, bounded.
export function applyVerdict(schedule, verdict, dateStr = todayStr()) {
  let adj = schedule.user_adjust || 0
  if (verdict === 'still_moist') {
    adj = Math.min(adj + 1, 14)
    // push the due date out 2 days without logging a watering
    return { ...schedule, user_adjust: adj, next_due: addDays(dateStr, 2) }
  }
  if (verdict === 'bone_dry') {
    // it dried out before we expected — tighten
    const due = schedule.next_due
    const early = due ? Math.max(0, daysBetween(dateStr, due)) : 0
    adj = Math.max(adj - Math.max(1, Math.min(early, 2)), -Math.max(1, (schedule.base || 7) - 2))
    return markDone({ ...schedule, user_adjust: adj }, dateStr)
  }
  // 'ready' — watered on time, schedule holds
  return markDone(schedule, dateStr)
}

export function snooze(schedule, days = 1, dateStr = todayStr()) {
  return { ...schedule, next_due: addDays(dateStr, days) }
}

// ---- due computation -------------------------------------------------------

export function dueTasks(plants, schedules, reminders, dateStr = todayStr()) {
  const plantById = new Map(plants.map((p) => [p.id, p]))
  const tasks = []
  for (const s of schedules) {
    if (s.paused || !s.next_due) continue
    const plant = plantById.get(s.plant_id)
    if (!plant || plant.archived) continue
    if (s.next_due <= dateStr) {
      tasks.push({ kind: 'schedule', schedule: s, plant, due: s.next_due })
    }
  }
  for (const r of reminders) {
    if (r.done || !r.due) continue
    if (r.due <= dateStr) {
      tasks.push({ kind: 'reminder', reminder: r, plant: r.plant_id ? plantById.get(r.plant_id) : null, due: r.due })
    }
  }
  tasks.sort((a, b) => (a.due < b.due ? -1 : 1))
  return tasks
}

export function upcomingTasks(plants, schedules, reminders, days = 3) {
  const start = todayStr()
  const end = addDays(start, days)
  const plantById = new Map(plants.map((p) => [p.id, p]))
  const tasks = []
  for (const s of schedules) {
    if (s.paused || !s.next_due) continue
    const plant = plantById.get(s.plant_id)
    if (!plant || plant.archived) continue
    if (s.next_due > start && s.next_due <= end) tasks.push({ kind: 'schedule', schedule: s, plant, due: s.next_due })
  }
  for (const r of reminders) {
    if (r.done || !r.due) continue
    if (r.due > start && r.due <= end) tasks.push({ kind: 'reminder', reminder: r, plant: r.plant_id ? plantById.get(r.plant_id) : null, due: r.due })
  }
  tasks.sort((a, b) => (a.due < b.due ? -1 : 1))
  return tasks
}

export const PLANT_STATUSES = [
  { value: 'thriving', label: 'Thriving' },
  { value: 'fine', label: 'Fine' },
  { value: 'watch', label: 'Watch' },
  { value: 'struggling', label: 'Struggling' },
  { value: 'quarantine', label: 'Quarantine' },
]

export const PEST_CYCLES = {
  thrips: { label: 'Thrips', interval: 7, rounds: 4 },
  spider_mites: { label: 'Spider mites', interval: 5, rounds: 4 },
  mealybugs: { label: 'Mealybugs', interval: 7, rounds: 3 },
  scale: { label: 'Scale', interval: 10, rounds: 3 },
  fungus_gnats: { label: 'Fungus gnats', interval: 7, rounds: 3 },
  root_rot: { label: 'Root rot', interval: 14, rounds: 2 },
  other: { label: 'Other', interval: 7, rounds: 3 },
}
