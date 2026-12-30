import { useEffect, useRef } from "react"
import { useLocation, useNavigationType } from "react-router-dom"
import { getRecentPathScroll, getScroll, saveScroll, setRestoring } from "../lib/scrollMemory"

// Pages a student scrolls through and keeps coming back to
const HUB_PAGES = ["/dashboard", "/careers"]
// Arriving from these means a fresh start, so the page should open at the top
const FRESH_START_PAGES = ["/", "/login", "/create-profile", "/reset-password"]

const WAIT_MS = 5000 // how long to wait for a page to load enough content to scroll back down
const HOLD_MS = 800 // after returning, keep the place for a moment in case the page shifts

// New pages open at the top. Going Back (or returning to the dashboard or career list from another page)
// puts the student exactly where they were. Links that point at a section (#...) are left to scroll to it.
function ScrollToTop() {
  const location = useLocation()
  const navType = useNavigationType()
  const keyRef = useRef("")
  const currentPath = useRef("")
  const previousPath = useRef("")

  // The browser's own restoring is unreliable with pages that load their content later, so this takes over
  useEffect(() => {
    try {
      if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"
    } catch (err) {
      // Not available in every browser.
    }
  }, [])

  // Remember how far down the student is on this page
  useEffect(() => {
    let frame = 0
    const remember = () => {
      frame = 0
      // If the address already points at another page, this scroll belongs to that page
      if (window.location.pathname !== location.pathname) return
      saveScroll(location.key, location.pathname, window.scrollY)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(remember)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [location.key, location.pathname])

  // Decide where the page should start
  useEffect(() => {
    const { key, pathname, hash } = location

    if (keyRef.current !== key) {
      previousPath.current = currentPath.current
      currentPath.current = pathname
      keyRef.current = key
    }
    const from = previousPath.current

    let wanted = 0
    if (navType === "POP") {
      wanted = getScroll(key, pathname)
    } else if (!hash && HUB_PAGES.includes(pathname) && from && from !== pathname && !FRESH_START_PAGES.includes(from)) {
      wanted = getRecentPathScroll(pathname)
    }

    if (!(wanted > 0)) {
      setRestoring(false)
      if (!hash) window.scrollTo(0, 0)
      return undefined
    }

    setRestoring(true)
    const started = Date.now()
    let landedAt = 0
    let timer = null
    let stopped = false

    const stop = () => {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      events.forEach((name) => window.removeEventListener(name, stop))
    }
    // If the student starts scrolling themselves, leave them alone
    const events = ["wheel", "touchstart", "mousedown", "keydown"]
    events.forEach((name) => window.addEventListener(name, stop, { passive: true }))

    const attempt = () => {
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      const goal = Math.min(wanted, maxY)
      if (landedAt === 0) {
        // Scroll once the page is tall enough (its content may still be loading), or give up waiting
        if (maxY >= wanted - 2 || Date.now() - started > WAIT_MS) {
          window.scrollTo(0, goal)
          landedAt = Date.now()
        }
      } else if (Date.now() - landedAt > HOLD_MS) {
        stop()
      } else if (Math.abs(window.scrollY - goal) > 40) {
        window.scrollTo(0, goal)
      }
    }

    attempt()
    if (!stopped) timer = setInterval(attempt, 100)

    return () => {
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  return null
}

export default ScrollToTop
