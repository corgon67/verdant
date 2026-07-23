// High-level operations that tie the store and the care engine together.
import { all, get, upsert, remove, savePhoto, getSetting } from '../data/store.js'
import { buildSchedules, markDone, applyVerdict, snooze as snoozeCalc, PEST_CYCLES } from './care.js'
import { generateSpeciesProfile } from './gemini.js'
import { slugify, todayStr, addDays, nowIso } from './util.js'

/* ---------------- species profiles ---------------- */

export function findProfile(key) {
  return all('species_profiles').find((p) => p.key === key) || null
}

export function profileFor(plant) {
  return plant?.species_key ? findProfile(plant.species_key) : null
}

// Get-or-create a species profile. Only calls Gemini for a new-to-you taxon.
export async function ensureSpeciesProfile(tradeName, botanicalName = '', { allowGemini = true } = {}) {
  const key = slugify(botanicalName || tradeName)
  if (!key) return null
  const existing = findProfile(key)
  if (existing) return existing

  let doc = {
    key,
    trade_name: tradeName,
    botanical_name: botanicalName,
    care: {},
    provenance: {},
    generated_at: null,
    model: null,
  }

  if (allowGemini && getSetting('geminiKey')) {
    try {
      const gen = await generateSpeciesProfile(tradeName, botanicalName)
      const { trade_name, botanical_name, summary, ...care } = gen
      doc = {
        ...doc,
        trade_name: tradeName || trade_name,
        botanical_name: botanicalName || botanical_name,
        summary: summary || '',
        care,
        provenance: {}, // all AI until the user edits
        generated_at: nowIso(),
        model: getSetting('geminiModel') || 'gemini-3.6-flash',
      }
    } catch (err) {
      doc.generation_error = err.message
    }
  }
  return upsert('species_profiles', doc)
}

// Refresh from Gemini, preserving user-verified sections.
export async function refreshProfile(profile) {
  const gen = await generateSpeciesProfile(profile.trade_name, profile.botanical_name)
  const { trade_name, botanical_name, summary, ...care } = gen
  const merged = { ...profile.care }
  for (const [section, value] of Object.entries(care)) {
    if (profile.provenance?.[section] !== 'user') merged[section] = value
  }
  const summaryKeep = profile.provenance?.summary === 'user' ? profile.summary : summary
  return upsert('species_profiles', {
    ...profile,
    summary: summaryKeep,
    care: merged,
    generated_at: nowIso(),
    model: getSetting('geminiModel') || 'gemini-3.6-flash',
    generation_error: null,
  })
}

export async function editProfileSection(profile, section, value) {
  const care = { ...profile.care, [section]: value }
  const provenance = { ...(profile.provenance || {}), [section]: 'user' }
  return upsert('species_profiles', { ...profile, care, provenance })
}

/* ---------------- plants ---------------- */

export async function createPlant(fields, photoBlobs = []) {
  const plant = await upsert('plants', {
    status: 'fine',
    tags: [],
    ...fields,
    archived: false,
  })
  for (const blob of photoBlobs) {
    const photo = await savePhoto(plant.id, blob)
    if (!plant.cover_photo_id) {
      await upsert('plants', { ...plant, cover_photo_id: photo.id })
      plant.cover_photo_id = photo.id
    }
  }
  await rebuildSchedules(get('plants', plant.id))
  await upsert('events', {
    plant_id: plant.id,
    type: 'added',
    ts: nowIso(),
    note: fields.acquired?.source ? `From ${fields.acquired.source}` : '',
  })
  return get('plants', plant.id)
}

export async function updatePlant(plant, patch) {
  const updated = await upsert('plants', { ...plant, ...patch })
  const scheduleAffecting = ['medium', 'pot_size', 'pot_type', 'light', 'acclimating', 'support', 'species_key', 'status']
  if (scheduleAffecting.some((k) => k in patch)) await rebuildSchedules(updated)
  return updated
}

export async function rebuildSchedules(plant) {
  const existing = all('schedules').filter((s) => s.plant_id === plant.id)
  const profile = profileFor(plant)
  const rebuilt = buildSchedules(plant, profile, existing)
  const keepTypes = new Set(rebuilt.map((s) => s.type))
  for (const s of rebuilt) await upsert('schedules', s)
  for (const s of existing) {
    if (!keepTypes.has(s.type) && s.type !== 'pest_check' && s.type !== 'custom') {
      await remove('schedules', s.id)
    }
  }
}

export async function archivePlant(plant, reason = '') {
  await upsert('plants', { ...plant, archived: true, archive_reason: reason })
  for (const s of all('schedules').filter((s) => s.plant_id === plant.id)) {
    await upsert('schedules', { ...s, paused: true })
  }
  await upsert('events', { plant_id: plant.id, type: 'archived', ts: nowIso(), note: reason })
}

/* ---------------- care logging ---------------- */

export async function logEvent(plantId, type, { note = '', payload = null, photoBlobs = [] } = {}) {
  const photoIds = []
  for (const blob of photoBlobs) {
    const photo = await savePhoto(plantId, blob)
    photoIds.push(photo.id)
  }
  return upsert('events', { plant_id: plantId, type, ts: nowIso(), note, payload, photo_ids: photoIds })
}

export async function completeSchedule(schedule, { note = '' } = {}) {
  const done = markDone(schedule)
  await upsert('schedules', done)
  await logEvent(schedule.plant_id, schedule.type, { note })
  return done
}

export async function verdictSchedule(schedule, verdict) {
  const updated = applyVerdict(schedule, verdict)
  await upsert('schedules', updated)
  if (verdict === 'still_moist') {
    await logEvent(schedule.plant_id, 'moisture_check', { payload: { verdict } })
  } else {
    await logEvent(schedule.plant_id, schedule.type, { payload: { verdict } })
  }
  return updated
}

export async function snoozeSchedule(schedule, days = 1) {
  return upsert('schedules', snoozeCalc(schedule, days))
}

export async function repot(plant, { medium, pot_size, pot_type, note = '' }) {
  await updatePlant(plant, { medium, pot_size, pot_type })
  // fresh mix: push watering out slightly, pause fertilizer 30 days
  const scheds = all('schedules').filter((s) => s.plant_id === plant.id)
  const fert = scheds.find((s) => s.type === 'fertilize')
  if (fert) await upsert('schedules', { ...fert, next_due: addDays(todayStr(), 30) })
  await logEvent(plant.id, 'repot', { note, payload: { medium, pot_size, pot_type } })
}

export async function startTreatment(plant, pestKey, product = '') {
  const cycle = PEST_CYCLES[pestKey] || PEST_CYCLES.other
  await updatePlant(plant, { status: 'quarantine', quarantine: { pest: pestKey, product, started: todayStr(), round: 1, rounds: cycle.rounds } })
  await upsert('schedules', {
    plant_id: plant.id,
    type: 'pest_check',
    mode: 'manual',
    base: cycle.interval,
    mods: [],
    user_adjust: 0,
    paused: false,
    last_done: todayStr(),
    next_due: addDays(todayStr(), cycle.interval),
    label: `Treat: ${cycle.label}`,
  })
  await logEvent(plant.id, 'treatment_started', { note: product, payload: { pest: pestKey } })
}

export async function endQuarantine(plant) {
  await updatePlant(plant, { status: 'fine', quarantine: null })
  const s = all('schedules').find((s) => s.plant_id === plant.id && s.type === 'pest_check')
  if (s) await remove('schedules', s.id)
  await logEvent(plant.id, 'quarantine_ended', {})
}

/* ---------------- props ---------------- */

export async function takeProp(plant, { method, nodes = 1, note = '' }) {
  const prop = await upsert('props', {
    parent_plant_id: plant.id,
    method,
    nodes,
    note,
    taken_at: todayStr(),
    status: 'active',
  })
  await logEvent(plant.id, 'prop_taken', { note: `${nodes} node${nodes > 1 ? 's' : ''}, ${method}`, payload: { prop_id: prop.id } })
  await upsert('reminders', {
    plant_id: plant.id,
    text: `Check prop roots (${plant.name})`,
    due: addDays(todayStr(), 21),
    done: false,
  })
  return prop
}

export async function graduateProp(prop, parentPlant) {
  const plant = await createPlant({
    name: `${parentPlant.name} (prop)`,
    botanical_name: parentPlant.botanical_name,
    species_key: parentPlant.species_key,
    location_id: parentPlant.location_id,
    medium: 'sphagnum',
    pot_size: 'small',
    pot_type: 'plastic',
    light: parentPlant.light,
    lineage: { parent_id: parentPlant.id, taken_at: prop.taken_at },
    acquired: { date: todayStr(), source: 'propagation', price: 0 },
  })
  await upsert('props', { ...prop, status: 'graduated', plant_id: plant.id })
  return plant
}

/* ---------------- locations ---------------- */

export async function ensureDefaultLocation() {
  const locs = all('locations')
  if (locs.length) return locs[0]
  return upsert('locations', { name: 'Home', outdoor: false, sort: 0 })
}
