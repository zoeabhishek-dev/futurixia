// Remembers how far down the student was on each page, so coming back puts them in the same place.
// Positions live in the browser tab only (sessionStorage) and are never sent anywhere.

const STORE_KEY = "fx_scroll_positions"
const MAX_ENTRIES = 80
const RETURN_WINDOW_MS = 30 * 60 * 1000 // a page left less than 30 minutes ago counts as "coming back"

let loaded = false
let entries = {} // "<path>|<history key>" -> { y, t }
let lastByPath = {} // "<path>" -> { y, t }
let persistTimer = null
let restoring = false

function load() {
  if (loaded) return
  loaded = true
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY)
    if (raw) {
      const data = JSON.parse(raw)
      entries = data.entries || {}
      lastByPath = data.lastByPath || {}
    }
  } catch (err) {
    // Storage can be blocked; positions are then kept only until the page is reloaded.
  }
}

function persist() {
  if (persistTimer) return
  persistTimer = setTimeout(() => {
    persistTimer = null
    try {
      const keys = Object.keys(entries)
      if (keys.length > MAX_ENTRIES) {
        keys
          .sort((a, b) => entries[a].t - entries[b].t)
          .slice(0, keys.length - MAX_ENTRIES)
          .forEach((k) => delete entries[k])
      }
      window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ entries, lastByPath }))
    } catch (err) {
      // Storage can be blocked.
    }
  }, 300)
}

export function saveScroll(key, pathname, y) {
  load()
  const value = Math.max(0, Math.round(y))
  const t = Date.now()
  entries[`${pathname}|${key}`] = { y: value, t }
  lastByPath[pathname] = { y: value, t }
  persist()
}

// The position saved for one exact history entry (used by the Back and Forward buttons)
export function getScroll(key, pathname) {
  load()
  const entry = entries[`${pathname}|${key}`]
  return entry ? entry.y : 0
}

// The last position on a page that was left recently (used when a Back-style link returns to it)
export function getRecentPathScroll(pathname) {
  load()
  const entry = lastByPath[pathname]
  if (!entry || Date.now() - entry.t > RETURN_WINDOW_MS) return 0
  return entry.y
}

// True while this page visit is putting the student back where they were, so that link targets do not override it
export function setRestoring(value) {
  restoring = Boolean(value)
}

export function isRestoringScroll() {
  return restoring
}

export function forgetScrollMemory() {
  entries = {}
  lastByPath = {}
  loaded = true
  try {
    window.sessionStorage.removeItem(STORE_KEY)
  } catch (err) {
    // Storage can be blocked.
  }
}
