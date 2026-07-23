import { useEffect, useState, useSyncExternalStore, useCallback } from 'react'
import { subscribe, getState } from '../data/store.js'

let version = 0
subscribe(() => { version++ })

export function useStore() {
  return useSyncExternalStore(
    (cb) => subscribe(cb),
    () => version
  )
}

/* Tiny hash router: '#/plant/abc' -> ['plant','abc'] */
function parseHash() {
  const h = window.location.hash.replace(/^#\/?/, '')
  return h ? h.split('/') : ['today']
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash())
  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export function nav(path) {
  window.location.hash = path.startsWith('#') ? path : '#/' + path.replace(/^\//, '')
}

export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ loading: true, value: null, error: null })
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true }))
    Promise.resolve()
      .then(fn)
      .then(
        (value) => live && setState({ loading: false, value, error: null }),
        (error) => live && setState({ loading: false, value: null, error })
      )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

export function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn, onError) => {
    setBusy(true)
    try {
      return await fn()
    } catch (err) {
      if (onError) onError(err)
      else alert(err.message || String(err))
    } finally {
      setBusy(false)
    }
  }, [])
  return [busy, run]
}
