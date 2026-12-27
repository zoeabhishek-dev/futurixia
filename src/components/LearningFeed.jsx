import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, BarChart3, BookOpen, Compass, ExternalLink, Lightbulb, ListChecks, Rocket, Trophy, TrendingUp, X } from "lucide-react"
import { fetchFeed } from "../lib/learning"
import { DEEP_LINK_KEY } from "./DeepLinkScroll"

const ICONS = {
  continue: Rocket,
  practice: ListChecks,
  career: Compass,
  day: BookOpen,
  skill: TrendingUp,
  tip: Lightbulb,
  resource: ExternalLink,
  complete: Trophy,
}

// Where on the career page each kind of card must land. The app adds this itself, so it works
// even if the link coming from the database has no # part.
const LANDING = { continue: "next-step", practice: "practice", day: "day-in-career" }

function linkFor(card) {
  if (!card.link) return null
  const landing = LANDING[card.kind]
  if (!landing || !card.link.startsWith("/career/")) return card.link
  return `${card.link.split("#")[0]}#${landing}`
}

// A note for the career page, in case the address loses its # part on the way.
function rememberLanding(card, href) {
  const landing = LANDING[card.kind]
  if (!landing || !href || !href.startsWith("/career/")) return
  try {
    window.sessionStorage.setItem(
      DEEP_LINK_KEY,
      JSON.stringify({ target: landing, path: href.split("#")[0], time: Date.now() })
    )
  } catch (err) {
    // Storage can be blocked; the # part of the address still works.
  }
}

const ACCENTS = ["var(--fx-glow-1)", "var(--fx-glow-2)", "var(--fx-glow-3)"]

function CardBody({ card, accent, clamp }) {
  const Icon = ICONS[card.kind] || Lightbulb
  return (
    <>
      <div style={styles.cardTop}>
        <span style={{ ...styles.iconTile, color: accent, boxShadow: `inset 0 0 0 1px ${accent}` }} aria-hidden="true">
          <Icon size={18} />
        </span>
        <span style={styles.kicker}>{card.label}</span>
      </div>
      <h3 style={styles.title}>{card.title}</h3>
      {card.body && <p style={clamp ? { ...styles.body, ...styles.clamp } : styles.body}>{card.body}</p>}
      {Array.isArray(card.meta) && card.meta.length > 0 && (
        <div style={styles.metaRow}>
          {card.meta.map((m) => (
            <span key={m} style={styles.chip}>
              {m}
            </span>
          ))}
        </div>
      )}
      {card.cta && (
        <span style={styles.cta}>
          {card.cta}
          <ArrowRight size={14} />
        </span>
      )}
    </>
  )
}

// The full text of the tip of the day, with a related action when there is one.
function TipDialog({ card, onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    if (closeRef.current) closeRef.current.focus()
    const onKey = (e) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div
        style={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fx-tip-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button ref={closeRef} style={styles.closeBtn} onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <p style={styles.dialogKicker}>{card.label}</p>
        <h3 id="fx-tip-title" style={styles.dialogTitle}>
          {card.title}
        </h3>
        <p style={styles.dialogBody}>{card.body}</p>
        {card.action && card.action.link && (
          <Link to={card.action.link} onClick={onClose} style={styles.dialogAction}>
            {card.action.label}
            <ArrowRight size={15} />
          </Link>
        )}
      </div>
    </div>
  )
}

// A short daily feed picked with fixed rules from the student's interests and progress.
function LearningFeed() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [tip, setTip] = useState(null)

  useEffect(() => {
    let alive = true
    fetchFeed().then((result) => {
      if (!alive) return
      if (result) setData(result)
      else setFailed(true)
    })
    return () => {
      alive = false
    }
  }, [])

  if (failed) return null

  return (
    <section style={styles.section} aria-label="Your daily feed">
      <style>{css}</style>

      <div style={styles.head}>
        <div>
          <h2 style={styles.h2}>Your daily feed</h2>
          <p style={styles.sub}>Fresh every day, picked from your interests and progress.</p>
        </div>
        <Link to="/analytics" style={styles.analyticsLink}>
          <BarChart3 size={15} />
          My analytics
        </Link>
      </div>

      {!data ? (
        <p style={styles.loading} aria-busy="true">
          Loading your feed...
        </p>
      ) : (
        <ul className="fxf-list" style={styles.list}>
          {data.cards.map((card, index) => {
            const accent = ACCENTS[index % ACCENTS.length]
            const href = linkFor(card)
            const interactive = Boolean(href)
            const external = Boolean(card.external)
            return (
              <li key={card.id} className="fxf-item">
                {interactive && external ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fxf-card"
                    style={{ ...styles.card, ...styles.cardLink }}
                  >
                    <CardBody card={card} accent={accent} />
                  </a>
                ) : interactive ? (
                  <Link
                    to={href}
                    onClick={() => rememberLanding(card, href)}
                    className="fxf-card"
                    style={{ ...styles.card, ...styles.cardLink }}
                  >
                    <CardBody card={card} accent={accent} />
                  </Link>
                ) : card.kind === "tip" ? (
                  <button
                    type="button"
                    className="fxf-card"
                    style={{ ...styles.card, ...styles.cardLink, ...styles.cardButton }}
                    onClick={() => setTip(card)}
                    aria-haspopup="dialog"
                  >
                    <CardBody card={card} accent={accent} clamp />
                  </button>
                ) : (
                  <div className="fxf-card" style={styles.card}>
                    <CardBody card={card} accent={accent} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {tip && <TipDialog card={tip} onClose={() => setTip(null)} />}
    </section>
  )
}

const css = `
.fxf-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(255px, 1fr)); gap: 14px; }
.fxf-item { display: flex; }
.fxf-card { width: 100%; transition: transform 0.18s ease, box-shadow 0.2s ease; }
a.fxf-card:hover, button.fxf-card:hover { transform: translateY(-3px); box-shadow: inset 0 0 0 1px rgba(var(--fx-glow-rgb), 0.7), 0 12px 28px rgba(0,0,0,0.35) !important; }
a.fxf-card:focus-visible, button.fxf-card:focus-visible { outline: 3px solid #ffffff; outline-offset: 2px; }
@media (max-width: 700px) {
  .fxf-list { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; gap: 12px; padding-bottom: 8px; margin: 0 -4px; padding-left: 4px; padding-right: 4px; -webkit-overflow-scrolling: touch; }
  .fxf-item { flex: 0 0 82%; scroll-snap-align: start; }
}
@media (prefers-reduced-motion: reduce) { .fxf-card { transition: none; } a.fxf-card:hover, button.fxf-card:hover { transform: none; } }
`

const styles = {
  section: { color: "#ffffff" },
  head: { display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "14px" },
  h2: { margin: 0, fontSize: "1.2rem", fontWeight: 800 },
  sub: { margin: "4px 0 0", fontSize: "0.84rem", color: "var(--fx-muted-2)" },
  analyticsLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "0.82rem",
    fontWeight: 700,
    color: "#ffffff",
    textDecoration: "none",
    padding: "9px 15px",
    borderRadius: "30px",
    background: "rgba(255,255,255,0.09)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)",
  },
  loading: { color: "var(--fx-muted-2)", fontSize: "0.9rem", minHeight: "120px" },
  list: { listStyle: "none", margin: 0, padding: 0 },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "18px",
    borderRadius: "18px",
    background: "rgba(255,255,255,0.05)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)",
    color: "#ffffff",
    textDecoration: "none",
  },
  cardLink: { cursor: "pointer" },
  cardButton: { border: "none", textAlign: "left", font: "inherit", width: "100%" },
  clamp: { display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", flex: "none" },
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 300,
    background: "rgba(0,0,0,0.72)",
    backdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
  },
  dialog: {
    position: "relative",
    width: "100%",
    maxWidth: "460px",
    background: "var(--fx-surface)",
    color: "#ffffff",
    borderRadius: "22px",
    padding: "26px 22px 22px",
    boxShadow: "0 30px 80px rgba(0,0,0,0.6)",
    fontFamily: "Inter, system-ui, sans-serif",
  },
  closeBtn: {
    position: "absolute",
    top: "14px",
    right: "14px",
    width: "34px",
    height: "34px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(255,255,255,0.08)",
    color: "#ffffff",
    border: "none",
    borderRadius: "50%",
    cursor: "pointer",
  },
  dialogKicker: { margin: "0 40px 6px 0", fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--fx-accent-soft)" },
  dialogTitle: { margin: "0 0 12px", fontSize: "1.3rem", fontWeight: 800 },
  dialogBody: { margin: "0 0 18px", fontSize: "1rem", lineHeight: 1.7, color: "var(--fx-text-2)" },
  dialogAction: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    background: "linear-gradient(90deg, var(--fx-primary), var(--fx-secondary))",
    color: "#ffffff",
    textDecoration: "none",
    padding: "12px 20px",
    borderRadius: "30px",
    fontSize: "0.9rem",
    fontWeight: 800,
  },
  cardTop: { display: "flex", alignItems: "center", gap: "10px" },
  iconTile: {
    width: "34px",
    height: "34px",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "11px",
    background: "rgba(255,255,255,0.06)",
  },
  kicker: { fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--fx-accent-soft)" },
  title: { margin: 0, fontSize: "1.02rem", fontWeight: 800, lineHeight: 1.35 },
  body: { margin: 0, fontSize: "0.86rem", lineHeight: 1.6, color: "var(--fx-text-2)", flex: 1 },
  metaRow: { display: "flex", flexWrap: "wrap", gap: "6px" },
  chip: {
    fontSize: "0.72rem",
    fontWeight: 700,
    padding: "4px 10px",
    borderRadius: "20px",
    color: "var(--fx-accent-softer)",
    background: "rgba(var(--fx-primary-rgb), 0.25)",
  },
  cta: { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "0.84rem", fontWeight: 800, color: "#60a5fa", marginTop: "2px" },
}

export default LearningFeed
