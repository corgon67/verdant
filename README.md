# Verdant 🌿

A personal rare-plant collection tracker. Phone-first PWA, no fluff: real per-plant
watering schedules derived from cached species knowledge, cultivar-level AI
identification via your own Gemini key, moss pole tracking, weather-aware outdoor
care, propagation lineage, pest quarantine cycles, and full data export.

Built to deploy on **Netlify**, with optional **Supabase** (free tier) for
multi-device sync, photo backup, and daily push notifications. Works 100%
locally (data in your browser's IndexedDB) before you configure anything.

---

## 1. Quick start — deploy to Netlify (5 minutes)

1. Push this folder to a GitHub repo (or drag-and-drop later).
2. In Netlify: **Add new site → Import an existing project** → pick the repo.
   Build settings are auto-read from `netlify.toml` (build `npm run build`, publish `dist`).
3. Open your new site URL **on your phone** and install it:
   - iPhone: Safari → Share → **Add to Home Screen** (required for push).
   - Android: Chrome → menu → **Install app**.
4. In the app: **Settings → Gemini → paste your API key** (get one free at
   [aistudio.google.com](https://aistudio.google.com/apikey)). The key never leaves your device.

That's already a fully working single-device app. Steps 2–4 below add sync + push.

## 2. Supabase (sync, photo backup — recommended)

1. Create a free project at [supabase.com](https://supabase.com).
2. Dashboard → **SQL Editor** → paste the contents of `supabase/schema.sql` → **Run**.
3. Dashboard → **Project Settings → API**: copy the **Project URL** and **anon public key**.
4. In the app: **Settings → Sync** → paste both → **Create account** (your email + a strong
   password) → **Sign in**. Do this on each device you use.
5. Recommended: Supabase Dashboard → **Authentication → Sign In / Up** → disable new signups
   after creating your account (it's a single-user app).

Sync is last-write-wins and automatic (on change + every 5 minutes + on reconnect).

## 3. Push notifications (daily digest)

The scheduled Netlify function (`netlify/functions/daily-digest.mjs`, cron in
`netlify.toml`, default 8:00 AM Central) sends one consolidated push: what's due,
plus cold-snap alerts for outdoor plants.

1. Generate a VAPID key pair (one time, anywhere):
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Netlify → **Site settings → Environment variables**, add:
   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | your project URL |
   | `SUPABASE_SERVICE_ROLE` | Supabase → Settings → API → `service_role` key |
   | `VAPID_PUBLIC_KEY` | from step 1 |
   | `VAPID_PRIVATE_KEY` | from step 1 |
   | `VAPID_SUBJECT` | `mailto:you@yourmail.com` |
3. Redeploy the site (so the function picks up the env).
4. In the app: **Settings → Notifications** → paste the **public** VAPID key →
   **Enable push on this device** (must be signed in to Supabase, and on iPhone
   the app must be installed to the home screen).

## 4. Weather for outdoor plants

**Settings → Locations & weather**: mark a location as *outdoor*, tap 📍 to fill
your coordinates, set your cold threshold. Uses Open-Meteo — free, no key.
Rain in the forecast defers outdoor watering reminders; forecast lows below your
threshold trigger a banner and push alert.

---

## How the "no repeat API calls" design works

- **Species Library**: the first time you add a plant of a taxon, one Gemini call
  builds a structured care profile (dry-back behavior, interval per growing medium,
  quirks, pole behavior, propagation). It's stored forever; every future plant of
  that species is free. Edited fields are marked *user-verified* and are never
  overwritten by refreshes.
- **Watering engine**: interval = species base for the plant's medium
  ± pot size/type ± light ± season ± what you observe. "Still moist" at check time
  stretches the interval; "bone dry early" tightens it. The derivation is always
  shown on the plant page and any schedule can be switched to a fixed manual interval.
- **Identification**: multi-photo differential ID (petiole/node/underside shots
  prompt included) with ranked candidates, confidence, and the physical checks
  that separate look-alike cultivars. You always have the last word.

## Local development

```bash
npm install
npm run dev       # dev server
npm run build     # production build to dist/
node smoke.mjs    # headless smoke test (needs `npx vite preview --port 4173` running)
```

## Data & backup

**Settings → Backup**: export everything (JSON + photos zip) or JSON alone; import
restores fully into any Verdant install. If you use Supabase, photos are also
backed up to its private storage bucket automatically.

## Stack

React + Vite PWA · Dexie (IndexedDB) local-first store · optional Supabase
(Postgres + Storage + Auth) sync, last-write-wins · Gemini API (your key,
client-side only) · Open-Meteo · Netlify scheduled function + Web Push (VAPID).
