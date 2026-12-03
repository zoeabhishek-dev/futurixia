import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, BarChart3, BookOpen, Compass, ExternalLink, Lightbulb, ListChecks, Rocket, TrendingUp } from "lucide-react"
import { fetchFeed } from "../lib/learning"

const ICONS = {
  continue: Rocket,
  practice: ListChecks,
  career: Compass,
  day: BookOpen,
  skill: TrendingUp,
  tip: Lightbulb,
  resource: ExternalLink,
}

const ACCENTS = ["var(--fx-glow-1)", "var(--fx-glow-2)", "var(--fx-glow-3)"]

function CardBody({ card, accent }) {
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
      {card.body && <p style={styles.body}>{card.body}</p>}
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

// A short daily feed picked with fixed rules from the student's interests and progress.
function LearningFeed() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)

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
            const interactive = Boolean(card.link)
            const external = Boolean(card.external)
            return (
              <li key={card.id} className="fxf-item">
                {interactive && external ? (
                  <a
                    href={card.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fxf-card"
                    style={{ ...styles.card, ...styles.cardLink }}
                  >
                    <CardBody card={card} accent={accent} />
                  </a>
                ) : interactive ? (
                  <Link to={card.link} className="fxf-card" style={{ ...styles.card, ...styles.cardLink }}>
                    <CardBody card={card} accent={accent} />
                  </Link>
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
    </section>
  )
}

const css = `
.fxf-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(255px, 1fr)); gap: 14px; }
.fxf-item { display: flex; }
.fxf-card { width: 100%; transition: transform 0.18s ease, box-shadow 0.2s ease; }
a.fxf-card:hover { transform: translateY(-3px); box-shadow: inset 0 0 0 1px rgba(var(--fx-glow-rgb), 0.7), 0 12px 28px rgba(0,0,0,0.35) !important; }
a.fxf-card:focus-visible { outline: 3px solid #ffffff; outline-offset: 2px; }
@media (max-width: 700px) {
  .fxf-list { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; gap: 12px; padding-bottom: 8px; margin: 0 -4px; padding-left: 4px; padding-right: 4px; -webkit-overflow-scrolling: touch; }
  .fxf-item { flex: 0 0 82%; scroll-snap-align: start; }
}
@media (prefers-reduced-motion: reduce) { .fxf-card { transition: none; } a.fxf-card:hover { transform: none; } }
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
