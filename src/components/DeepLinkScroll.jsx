import { useEffect, useRef, useState } from "react"

const FIND_TRIES = 50 // about 5 seconds, because the sections of the page appear one after another
const PRACTICE_TRIES = 15 // about 1.5 seconds, then fall back to the step itself

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
  } catch (err) {
    return false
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

// Reads the link the student arrived with (the part after #) and scrolls to that exact place.
//   #next-step      the student's next unfinished step
//   #practice       the practice task of that step (Pro and Pro Max), or the step itself on the Free plan
//   #day-in-career  the "A Day in This Career" section
//   #step-<id>      one specific step
function DeepLinkScroll({ focusStepId, isPro, signedIn = true, onExpandStep }) {
  const [notice, setNotice] = useState("")
  const latest = useRef({ focusStepId, isPro, signedIn, onExpandStep })
  latest.current = { focusStepId, isPro, signedIn, onExpandStep }

  useEffect(() => {
    let timer = null
    let noticeTimer = null
    let cancelled = false

    const stop = () => {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }

    const reveal = (element) => {
      element.style.scrollMarginTop = "96px"
      element.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" })
      highlight(element.id.startsWith("practice-") ? element.nextElementSibling || element : element)
    }

    // Waits for the element to exist, then scrolls to it. Tries again every 100 ms for a few seconds.
    const goTo = (id, fallbackId, fallbackAfter) => {
      stop()
      let tries = 0
      const attempt = () => {
        if (cancelled) {
          stop()
          return
        }
        tries += 1
        let element = document.getElementById(id)
        if (!element && fallbackId && tries >= fallbackAfter) element = document.getElementById(fallbackId)
        if (element) {
          stop()
          reveal(element)
        } else if (tries >= FIND_TRIES) {
          stop()
        }
      }
      attempt()
      if (!cancelled && !document.getElementById(id)) timer = setInterval(attempt, 100)
    }

    const run = () => {
      const target = window.location.hash.replace(/^#/, "")
      if (!target) return
      const { focusStepId: stepId, isPro: pro, signedIn: loggedIn, onExpandStep: expand } = latest.current

      if (target === "next-step" || target === "practice") {
        // Progress links only make sense for a logged-in student
        if (!loggedIn) return
        if (!stepId) {
          setNotice("You have finished every step of this roadmap.")
          noticeTimer = setTimeout(() => setNotice(""), 6000)
          return
        }
        if (target === "practice" && pro) {
          expand(stepId)
          goTo(`practice-${stepId}`, `step-${stepId}`, PRACTICE_TRIES)
        } else {
          goTo(`step-${stepId}`)
        }
        return
      }

      if (target === "day-in-career") {
        goTo("day-in-career")
        return
      }

      if (target.startsWith("step-")) goTo(target)
    }

    run()
    window.addEventListener("hashchange", run)

    return () => {
      cancelled = true
      stop()
      if (noticeTimer) clearTimeout(noticeTimer)
      window.removeEventListener("hashchange", run)
    }
  }, [])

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
