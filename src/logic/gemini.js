// Gemini integration. Your key stays on this device; calls go straight from
// the browser to the Gemini API. Knowledge is cached in the Species Library so
// the API is only called for new-to-you taxa, IDs, and manual refreshes.
import { getSetting } from '../data/store.js'
import { blobToBase64 } from './util.js'

const API = 'https://generativelanguage.googleapis.com/v1beta'

export function hasKey() {
  return !!getSetting('geminiKey')
}

function keyOrThrow() {
  const key = getSetting('geminiKey')
  if (!key) throw new Error('Add your Gemini API key in Settings first.')
  return key
}

export async function listModels() {
  const key = keyOrThrow()
  const res = await fetch(`${API}/models?pageSize=50&key=${encodeURIComponent(key)}`)
  if (!res.ok) throw new Error(`Gemini: ${res.status} ${await res.text()}`)
  const json = await res.json()
  return (json.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace('models/', ''))
}

async function generate({ model, parts, schema, temperature = 0.2 }) {
  const key = keyOrThrow()
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      responseMimeType: 'application/json',
      ...(schema ? { responseSchema: schema } : {}),
    },
  }
  const res = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Gemini error (${res.status}): ${text.slice(0, 300)}`)
  }
  const json = await res.json()
  const txt = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
  try {
    return JSON.parse(txt)
  } catch {
    throw new Error('Gemini returned an unparseable response. Try again or switch models in Settings.')
  }
}

async function imageParts(blobs) {
  const parts = []
  for (const b of blobs) {
    parts.push({ inlineData: { mimeType: b.type || 'image/jpeg', data: await blobToBase64(b) } })
  }
  return parts
}

/* ---------------- identification ---------------- */

const ID_SCHEMA = {
  type: 'OBJECT',
  properties: {
    candidates: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          trade_name: { type: 'STRING' },
          botanical_name: { type: 'STRING' },
          confidence: { type: 'NUMBER', description: '0-1' },
          supporting_features: { type: 'STRING' },
          distinguishing_check: { type: 'STRING', description: 'What to look at on the physical plant to confirm or rule out this candidate vs the others' },
        },
        required: ['trade_name', 'botanical_name', 'confidence'],
      },
    },
    verdict: { type: 'STRING', description: 'One or two sentences: overall read, including honest uncertainty' },
    photos_wanted: { type: 'STRING', description: 'If uncertain, which additional photo would most help (e.g. petiole close-up, leaf underside, node)' },
  },
  required: ['candidates', 'verdict'],
}

export async function identifyPlant(photoBlobs, hint = '') {
  const model = getSetting('geminiModelPro') || getSetting('geminiModel') || 'gemini-3.6-flash'
  const parts = await imageParts(photoBlobs)
  parts.push({
    text: `You are an expert in rare houseplants — aroids especially (Monstera, Philodendron, Anthurium, Scindapsus, Syngonium), hoyas, and other collector plants, including variegated cultivars and trade names.

Identify the plant in these photos at the CULTIVAR level where possible. This user is an experienced rare-plant collector: do not give generic answers. Look-alike discrimination matters more than a single confident guess — e.g. distinguishing variegated look-alike cultivars by petiole texture, node spacing, variegation type (sectoral / marbled / mint / half-moon), leaf texture and sheen, and growth habit.

Return a ranked list of up to 4 candidates with honest confidence values (they need not sum to 1). For each candidate, say which visible features support it and what physical check would confirm or rule it out versus the other candidates. If the plant is juvenile or the photos cannot discriminate, say so plainly in the verdict and lower your confidence — never bluff certainty.
${hint ? `\nUser hint: ${hint}` : ''}`,
  })
  return generate({ model, parts, schema: ID_SCHEMA })
}

/* ---------------- species profile ---------------- */

const PROFILE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    trade_name: { type: 'STRING' },
    botanical_name: { type: 'STRING' },
    summary: { type: 'STRING', description: 'Max 2 sentences, purely practical, no marketing fluff' },
    water: {
      type: 'OBJECT',
      properties: {
        dry_back: { type: 'STRING', enum: ['dry_fully', 'top_third', 'evenly_moist'] },
        days_by_medium: {
          type: 'OBJECT',
          description: 'Typical days between waterings for a mid-size pot in bright indirect light, by growing medium',
          properties: {
            aroid_mix: { type: 'NUMBER' },
            soil: { type: 'NUMBER' },
            sphagnum: { type: 'NUMBER' },
            pon: { type: 'NUMBER' },
            semi_hydro: { type: 'NUMBER' },
            mounted: { type: 'NUMBER' },
          },
        },
        overwater_sensitivity: { type: 'STRING', enum: ['low', 'medium', 'high'] },
        seasonal: { type: 'BOOLEAN', description: 'Whether winter should meaningfully stretch the interval indoors' },
        notes: { type: 'STRING' },
      },
      required: ['dry_back', 'days_by_medium', 'overwater_sensitivity'],
    },
    light: {
      type: 'OBJECT',
      properties: { ideal: { type: 'STRING' }, tolerates: { type: 'STRING' } },
    },
    humidity: {
      type: 'OBJECT',
      properties: {
        ideal_pct: { type: 'NUMBER' },
        min_pct: { type: 'NUMBER' },
        notes: { type: 'STRING', description: 'e.g. crispy-edge threshold, cabinet vs room' },
      },
    },
    temp: {
      type: 'OBJECT',
      properties: { ideal_f: { type: 'STRING' }, min_f: { type: 'NUMBER', description: 'Cold damage threshold in Fahrenheit' } },
    },
    fertilizer: {
      type: 'OBJECT',
      properties: {
        approach: { type: 'STRING' },
        interval_days: { type: 'NUMBER' },
        salt_sensitivity: { type: 'STRING', enum: ['low', 'medium', 'high'] },
      },
    },
    quirks: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Known rare-trade quirks: reversion risk and triggers, root rot propensity, shipping stress patterns, pest magnets, cold shock, etc. Practical only.',
    },
    pole: {
      type: 'OBJECT',
      properties: {
        climber: { type: 'BOOLEAN' },
        needs_pole_to_mature: { type: 'BOOLEAN' },
        aerial_roots: { type: 'STRING' },
        notes: { type: 'STRING' },
      },
    },
    propagation: {
      type: 'OBJECT',
      properties: {
        method: { type: 'STRING' },
        timeline: { type: 'STRING' },
        notes: { type: 'STRING' },
      },
    },
  },
  required: ['trade_name', 'botanical_name', 'water', 'quirks'],
}

export async function generateSpeciesProfile(tradeName, botanicalName = '') {
  const model = getSetting('geminiModel') || 'gemini-3.6-flash'
  const parts = [
    {
      text: `You are compiling a care profile for an experienced rare houseplant collector's private database. Plant: "${tradeName}"${botanicalName ? ` (botanical: ${botanicalName})` : ''}.

Be precise and practical. No fluff, no marketing language, no "this beauty". Numbers should reflect real collector experience with this specific taxon — NOT generic "water weekly" defaults. If this is a rare or unstable-taxonomy plant known mostly by a trade name, use trade knowledge and say so in the summary. Include the quirks that actually matter for keeping a high-value specimen alive: reversion triggers for variegates, rot propensity, humidity crispiness thresholds, import/acclimation behavior, pest magnetism.`,
    },
  ]
  return generate({ model, parts, schema: PROFILE_SCHEMA, temperature: 0.15 })
}

/* ---------------- diagnosis ---------------- */

const DIAGNOSIS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    differentials: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          cause: { type: 'STRING' },
          likelihood: { type: 'STRING', enum: ['likely', 'possible', 'unlikely'] },
          evidence: { type: 'STRING' },
          check: { type: 'STRING', description: 'What to physically inspect to confirm' },
          action: { type: 'STRING' },
        },
        required: ['cause', 'likelihood'],
      },
    },
    verdict: { type: 'STRING' },
    urgent: { type: 'BOOLEAN' },
  },
  required: ['differentials', 'verdict'],
}

export async function diagnose(photoBlobs, context) {
  const model = getSetting('geminiModelPro') || getSetting('geminiModel') || 'gemini-3.6-flash'
  const parts = await imageParts(photoBlobs)
  parts.push({
    text: `An experienced rare houseplant collector needs a differential diagnosis for a symptom. Context: ${context}

Consider pests (thrips, spider mites, mealybugs, scale, fungus gnats), watering issues (over/under, root rot), nutrient/salt issues, humidity/light stress, mechanical/shipping damage, and normal aging. Rank differentials honestly; say what physical check confirms each. Practical only, no reassuring filler.`,
  })
  return generate({ model, parts, schema: DIAGNOSIS_SCHEMA })
}
