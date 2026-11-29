import { useEffect, useRef } from 'react'
import { usePostHog } from 'posthog-js/react'
import api from '../configs/api'

// How long a wait counts as "slow": the same moment the
// "Lots of people are using Flower Resume right now" message appears.
export const SLOW_AFTER_MS = 3000

// Tracks waits on the server while `active` is true, in PostHog:
//   slow_load_shown      the wait passed 3 seconds (the busy message appeared)
//   slow_load_finished   the wait ended and the person got in (with seconds waited)
//   slow_load_abandoned  the person closed the tab, refreshed or went back while still waiting
//   slow_load_tab_hidden the person switched to another tab while waiting (they may come back)
// `where` names the screen: 'app_start', 'login', 'signup', 'guest_login', 'shared_resume'.
// Also report each slow wait to our own server, so the admin panel can show it.
// Leaving the page uses sendBeacon (sent as text/plain so the browser doesn't
// need a CORS preflight), which still goes out while the page is closing.
const reportToServer = (report, leaving) => {
  try {
    const url = (api.defaults.baseURL || '').replace(/\/$/, '') + '/api/metrics/slow-load'
    if (leaving && navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([JSON.stringify(report)], { type: 'text/plain' }))
    } else {
      api.post('/api/metrics/slow-load', report).catch(() => {})
    }
  } catch { /* never let tracking break the app */ }
}

const useSlowLoadTracking = (where, active) => {
  const posthog = usePostHog()
  const wait = useRef(null)

  useEffect(() => {
    if (!active) return

    const startedAt = Date.now()
    const state = { slow: false, hidden: false, ended: false }
    wait.current = state
    const seconds = () => Math.round((Date.now() - startedAt) / 100) / 10

    const slowTimer = setTimeout(() => {
      state.slow = true
      posthog?.capture('slow_load_shown', { where })
    }, SLOW_AFTER_MS)

    // pagehide fires when the tab is closed, refreshed or navigated away;
    // sendBeacon lets the event get out even as the page is unloading
    const onPageHide = () => {
      if (state.ended) return
      state.ended = true
      posthog?.capture('slow_load_abandoned', {
        where, seconds_waited: seconds(), saw_busy_message: state.slow, switched_tabs_first: state.hidden,
      }, { transport: 'sendBeacon' })
      if (state.slow) reportToServer({ where, outcome: 'abandoned', secondsWaited: seconds(), switchedTabs: state.hidden }, true)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !state.hidden && !state.ended) {
        state.hidden = true
        posthog?.capture('slow_load_tab_hidden', { where, seconds_waited: seconds(), saw_busy_message: state.slow }, { transport: 'sendBeacon' })
      }
    }
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearTimeout(slowTimer)
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibility)
      // The wait ended normally (the server answered). Only slow waits are worth recording.
      if (!state.ended) {
        state.ended = true
        if (state.slow) {
          posthog?.capture('slow_load_finished', { where, seconds_waited: seconds(), switched_tabs: state.hidden })
          reportToServer({ where, outcome: 'finished', secondsWaited: seconds(), switchedTabs: state.hidden }, false)
        }
      }
    }
  }, [active, where, posthog])
}

export default useSlowLoadTracking
