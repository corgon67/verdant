import React, { useMemo, useState } from 'react'
import { all } from '../../data/store.js'
import { dueTasks, upcomingTasks, SCHEDULE_TYPES, derivationText, effectiveInterval } from '../../logic/care.js'
import { completeSchedule, verdictSchedule, snoozeSchedule } from '../../logic/actions.js'
import { upsert } from '../../data/store.js'
import { useStore, nav, useAsync } from '../hooks.js'
import { PhotoImg, Empty, Chip } from '../components.jsx'
import { relDue, fmtDate, todayStr, addDays } from '../../logic/util.js'
import { assessOutdoor } from '../../logic/weather.js'

const TYPE_ICONS = { water: '💧', fertilize: '🌱', pole: '🧊', flush: '🚿', pest_check: '🔍', custom: '✓' }

function TaskRow({ task, weather }) {
  const [open, setOpen] = useState(false)
  const { plant, schedule, reminder } = task

  if (task.kind === 'reminder') {
    return (
      <div className="task-row">
        <div className="task-main" onClick={() => plant && nav(`plant/${plant.id}`)}>
          {plant ? <PhotoImg photoId={plant.cover_photo_id} className="task-thumb" /> : <div className="task-thumb photo-fallback">⏰</div>}
          <div className="task-text">
            <div className="task-name">{reminder.text}</div>
            <div className="task-sub">{plant ? plant.name + ' · ' : ''}{relDue(task.due)}</div>
          </div>
        </div>
        <div className="task-actions">
          <button
            className="btn btn-small"
            onClick={() =>
              reminder.recurrence_days
                ? upsert('reminders', { ...reminder, due: addDays(todayStr(), reminder.recurrence_days) })
                : upsert('reminders', { ...reminder, done: true })
            }
          >
            Done
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => upsert('reminders', { ...reminder, due: addDays(todayStr(), 1) })}>+1d</button>
        </div>
      </div>
    )
  }

  const isOutdoorWater = schedule.type === 'water' && weather?.rainSkip && task.outdoor
  const label = schedule.label || SCHEDULE_TYPES[schedule.type]?.label || schedule.type

  return (
    <div className="task-row">
      <div className="task-main" onClick={() => nav(`plant/${plant.id}`)}>
        <PhotoImg photoId={plant.cover_photo_id} className="task-thumb" />
        <div className="task-text">
          <div className="task-name">{plant.name}</div>
          <div className="task-sub">
            {TYPE_ICONS[schedule.type]} {label} · {relDue(task.due)}
            {schedule.check_first && schedule.type === 'water' && <span className="check-flag"> · check first</span>}
            {isOutdoorWater && <span className="rain-flag"> · {weather.rainNote} — skip?</span>}
          </div>
        </div>
      </div>
      <div className="task-actions">
        {schedule.type === 'water' && schedule.check_first ? (
          open ? (
            <div className="verdict-row">
              <button className="btn btn-small" onClick={() => verdictSchedule(schedule, 'bone_dry')}>Bone dry</button>
              <button className="btn btn-small" onClick={() => verdictSchedule(schedule, 'ready')}>Ready</button>
              <button className="btn btn-small btn-ghost" onClick={() => verdictSchedule(schedule, 'still_moist')}>Still moist</button>
            </div>
          ) : (
            <button className="btn btn-small" onClick={() => setOpen(true)}>Check</button>
          )
        ) : (
          <button className="btn btn-small" onClick={() => completeSchedule(schedule)}>Done</button>
        )}
        {!open && <button className="btn btn-small btn-ghost" onClick={() => snoozeSchedule(schedule, 1)}>+1d</button>}
      </div>
    </div>
  )
}

export default function Today() {
  useStore()
  const plants = all('plants').filter((p) => !p.archived)
  const schedules = all('schedules')
  const reminders = all('reminders')
  const locations = all('locations')
  const locById = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations])

  const weather = useAsync(() => assessOutdoor(), [])
  const due = dueTasks(plants, schedules, reminders)
  const upcoming = upcomingTasks(plants, schedules, reminders, 3)

  // mark outdoor tasks for rain-skip display
  for (const t of due) {
    if (t.plant) t.outdoor = !!locById.get(t.plant.location_id)?.outdoor
  }

  // group by location
  const groups = useMemo(() => {
    const g = new Map()
    for (const t of due) {
      const loc = t.plant ? locById.get(t.plant.location_id) : null
      const key = loc ? loc.name : 'General'
      if (!g.has(key)) g.set(key, [])
      g.get(key).push(t)
    }
    return [...g.entries()]
  }, [due, locById])

  const w = weather.value
  const outdoorCount = plants.filter((p) => locById.get(p.location_id)?.outdoor).length

  return (
    <div className="page">
      <header className="page-head">
        <h1>Today</h1>
        <div className="page-date">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      </header>

      {w?.coldAlert && outdoorCount > 0 && (
        <div className="banner banner-cold">
          ❄️ {w.coldAlert}. {outdoorCount} plant{outdoorCount > 1 ? 's are' : ' is'} outside.
          <button className="btn btn-small" onClick={() => nav('plants?filter=outdoor')}>See them</button>
        </div>
      )}
      {w?.heatAlert && outdoorCount > 0 && (
        <div className="banner banner-heat">☀️ {w.heatAlert} — outdoor plants may need extra water.</div>
      )}
      {w?.rainSkip && outdoorCount > 0 && (
        <div className="banner banner-rain">🌧 {w.rainNote} — outdoor watering can likely wait.</div>
      )}

      {due.length === 0 ? (
        <Empty icon="✨" title="Nothing due today">
          {upcoming.length ? 'Coming up below.' : 'All quiet. Go admire something.'}
        </Empty>
      ) : (
        groups.map(([locName, tasks]) => (
          <section key={locName} className="loc-group">
            <h2 className="loc-title">{locName}</h2>
            {tasks.map((t, i) => (
              <TaskRow key={t.kind === 'schedule' ? t.schedule.id : t.reminder.id} task={t} weather={w} />
            ))}
          </section>
        ))
      )}

      {upcoming.length > 0 && (
        <section className="loc-group upcoming">
          <h2 className="loc-title">Next 3 days</h2>
          {upcoming.map((t) => (
            <div key={(t.schedule?.id || t.reminder?.id) + t.due} className="upcoming-row" onClick={() => t.plant && nav(`plant/${t.plant.id}`)}>
              <span>{t.kind === 'reminder' ? '⏰ ' + t.reminder.text : `${TYPE_ICONS[t.schedule.type] || ''} ${t.plant?.name}`}</span>
              <span className="upcoming-when">{fmtDate(t.due)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
