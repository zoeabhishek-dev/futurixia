import { useEffect, useRef, useState } from "react"
import { isRestoringScroll } from "../lib/scrollMemory"

export const DEEP_LINK_KEY = "fx_deeplink"

const FIND_TRIES = 50 // about 5 seconds, because the sections of the page appear one after another
const PRACTICE_TRIES = 15 // about 1.5 seconds, then fall back to the step itself
const ARMED_MS = 4000 // while the page settles, a changed answer (such as the loaded progress) re-aims the scroll
const KEEP_MS = 2000 // after landing, keep the target in view if the page shifts or jumps
const NOTICE_DELAY_MS = 1500 // wait for progress to load before saying the roadmap is finished
const SAVED_MS = 60000

function log(...args) {
  try {
    console.info("[Futurixia deep link]", ...args)
  } catch (err) {
    // Logging must never get in the way.
  }
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
  } catch (err) {
    return false
  }
}

// The link the student arrived with: the part after # in the address, or the note the daily feed saved when the card
// was clicked (in case the address lost its # part on the way).
function readTarget() {
  const fromHash = window.location.hash.replace(/^#/, "")
  if (fromHash) return fromHash
  try {
    const raw = window.sessionStorage.getItem(DEEP_LINK_KEY)
    if (!raw) return ""
    const saved = JSON.parse(raw)
    if (saved && saved.path === window.location.pathname && Date.now() - saved.time < SAVED_MS) return saved.target
  } catch (err) {
    // Storage can be blocked.
  }
  return ""
}

// Called when a link to a place on a career page is clicked, as a backup in case the address loses its # part.
export function rememberDeepLink(path, target) {
  try {
    window.sessionStorage.setItem(DEEP_LINK_KEY, JSON.stringify({ target, path, time: Date.now() }))
  } catch (err) {
    // Storage can be blocked; the # part of the address still works.
  }
}

function clearSaved() {
  try {
    window.sessionStorage.removeItem(DEEP_LINK_KEY)
  } catch (err) {
    // Storage can be blocked.
  }
}

// A short outline so the student can see exactly where they landed.
function highlight(element) {
  if (!element) return
  const before = {
    outline: element.style.outline,
    offset: element.style.outlineOffset,
    radius: element.style.borderRadius,
  }
  element.style.outline = "2px solid var(--fx-glow-2)"
  element.style.outlineOffset = "4px"
  if (!before.radius) element.style.borderRadius = "16px"
  setTimeout(() => {
    element.style.outline = before.outline
    element.style.outlineOffset = before.offset
    element.style.borderRadius = before.radius
  }, 2400)
}

// Scrolls the career page to exactly the place a link points at.
//   next-step       the student's next unfinished step
//   practice        the practice task of that step (Pro and Pro Max), or the step itself on the Free plan
//   hands-on        the next unfinished skill, project or experience step
//   day-in-career   the "A Day in This Career" section
//   step-<id>       one specific step
function DeepLinkScroll({ focusStepId, handsOnStepId = null, isPro, signedIn = true, onExpandStep }) {
  const [notice, setNotice] = useState("")
  const latest = useRef({ focusStepId, handsOnStepId, isPro, signedIn, onExpandStep })
  latest.current = { focusStepId, handsOnStepId, isPro, signedIn, onExpandStep }

  const state = useRef({
    target: "",
    armedUntil: 0,
    moved: false,
    findTimer: null,
    keepTimer: null,
    noticeTimer: null,
    hideTimer: null,
    firstRun: true,
  })

  const stopFinding = () => {
    const s = state.current
    if (s.findTimer) clearInterval(s.findTimer)
    s.findTimer = null
  }
  const stopKeeping = () => {
    const s = state.current
    if (s.keepTimer) clearInterval(s.keepTimer)
    s.keepTimer = null
  }
  const stopNotice = () => {
    const s = state.current
    if (s.noticeTimer) clearTimeout(s.noticeTimer)
    s.noticeTimer = null
  }

  const scrollNow = (element, smooth) => {
    element.style.scrollMarginTop = "96px"
    element.scrollIntoView({ behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto", block: "start" })
  }

  const reveal = (element) => {
    const s = state.current
    log("landed on", element.id)
    scrollNow(element, true)
    highlight(element.id.startsWith("practice-") ? element.nextElementSibling || element : element)
    clearSaved()

    // For a moment after landing, bring the target back if the page shifts under it, unless the student has started scrolling.
    stopKeeping()
    const until = Date.now() + KEEP_MS
    s.keepTimer = setInterval(() => {
      if (s.moved || Date.now() > until) {
        stopKeeping()
        return
      }
      const top = element.getBoundingClientRect().top
      if (top < -20 || top > window.innerHeight * 0.6) scrollNow(element, false)
    }, 250)
  }

  // Waits for the element to exist, then scrolls to it. Tries again every 100 ms for a few seconds.
  const goTo = (id, fallbackId, fallbackAfter) => {
    const s = state.current
    stopFinding()
    stopKeeping()
    let tries = 0
    // Returns true once there is nothing left to wait for
    const attempt = () => {
      tries += 1
      let element = document.getElementById(id)
      if (!element && fallbackId && tries >= fallbackAfter) element = document.getElementById(fallbackId)
      if (element) {
        stopFinding()
        reveal(element)
        return true
      }
      if (tries >= FIND_TRIES) {
        stopFinding()
        log("could not find", id, "on the page")
        return true
      }
      return false
    }
    if (!attempt()) s.findTimer = setInterval(attempt, 100)
  }

  // Aims at the target using the newest information about the page.
  const apply = () => {
    const s = state.current
    const { focusStepId: stepId, handsOnStepId: handsOn, isPro: pro, signedIn: loggedIn, onExpandStep: expand } = latest.current
    const target = s.target
    if (!target) return

    stopFinding()
    stopNotice()
    log("target:", target, "| next step:", stepId || "none yet")

    if (target === "next-step" || target === "practice" || target === "hands-on") {
      // The hands-on mission lands on the next skill, project or experience step, or on the next step if none is left
      const aim = target === "hands-on" ? handsOn || stepId : stepId
      if (!aim) {
        // Progress may still be loading. Only say the roadmap is finished if it is still the case a moment later.
        if (loggedIn) {
          s.noticeTimer = setTimeout(() => {
            setNotice("You have finished every step of this roadmap.")
            s.hideTimer = setTimeout(() => setNotice(""), 6000)
          }, NOTICE_DELAY_MS)
        }
        return
      }
      setNotice("")
      if (target === "practice" && pro) {
        expand(aim)
        goTo(`practice-${aim}`, `step-${aim}`, PRACTICE_TRIES)
      } else {
        goTo(`step-${aim}`)
      }
      return
    }

    if (target === "day-in-career") {
      goTo("day-in-career")
      return
    }

    if (target.startsWith("step-")) goTo(target)
  }

  // When the page opens
  useEffect(() => {
    const s = state.current
    const restoring = isRestoringScroll()
    s.target = restoring ? "" : readTarget() || s.target
    if (restoring) {
      clearSaved()
      log("skipped: putting the student back where they were")
    }
    s.moved = false
    s.armedUntil = Date.now() + ARMED_MS

    const markMoved = () => {
      s.moved = true
      stopKeeping()
    }
    const events = ["wheel", "touchstart", "mousedown", "keydown"]
    events.forEach((name) => window.addEventListener(name, markMoved, { passive: true }))

    const onHashChange = () => {
      s.target = readTarget() || s.target
      s.moved = false
      s.armedUntil = Date.now() + ARMED_MS
      apply()
    }
    window.addEventListener("hashchange", onHashChange)

    if (s.target) apply()

    return () => {
      events.forEach((name) => window.removeEventListener(name, markMoved))
      window.removeEventListener("hashchange", onHashChange)
      stopFinding()
      stopKeeping()
      stopNotice()
      if (s.hideTimer) clearTimeout(s.hideTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // While the page settles, a changed answer (for example the student's saved progress arriving late) re-aims the scroll
  useEffect(() => {
    const s = state.current
    if (s.firstRun) {
      s.firstRun = false
      return
    }
    if (!s.target || s.moved || Date.now() > s.armedUntil) return
    apply()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusStepId, handsOnStepId, isPro, signedIn])

  if (!notice) return null

  return (
    <div role="status" style={styles.notice}>
      {notice}
    </div>
  )
}

const styles = {
  notice: {
    position: "fixed",
    left: "50%",
    bottom: "24px",
    transform: "translateX(-50%)",
    zIndex: 150,
    maxWidth: "92vw",
    textAlign: "center",
    background: "var(--fx-surface)",
    color: "#ffffff",
    padding: "12px 22px",
    borderRadius: "30px",
    fontSize: "0.88rem",
    fontWeight: 700,
    fontFamily: "Inter, system-ui, sans-serif",
    boxShadow: "0 10px 30px rgba(0,0,0,0.5), 0 0 0 1px rgba(74,222,128,0.5)",
  },
}

export default DeepLinkScroll
