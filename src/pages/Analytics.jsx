import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowLeft, CalendarDays, CheckCircle2, Flame, Lightbulb, ListChecks, TrendingDown, TrendingUp, Zap } from "lucide-react"
import { supabase } from "../supabaseClient"
import Logo from "../components/Logo"
import { STEP_TYPE_LABELS, WEEKDAYS, buildInsights, fetchAnalytics, weeksToFinish } from "../lib/learning"

function shortDate(value) {
  const d = new Date(`${value}T00:00:00`)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function relativeDay(value) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ""
  const days = Math.round((Date.now() - d.getTime()) / 86400000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 30) return `${days} days ago`
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

// Steps per day for the last 30 days, drawn as plain SVG (no chart library needed).
function DailyChart({ days }) {
  const holder = useRef(null)
  const [width, setWidth] = useState(600)
  const height = 170

  // Draw at the real width of the card so the labels stay readable on a phone.
  useEffect(() => {
    const el = holder.current
    if (!el) return undefined
    const update = () => setWidth(Math.max(280, Math.round(el.clientWidth)))
    update()
    if (typeof ResizeObserver === "undefined") return undefined
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const left = 30
  const bottom = 24
  const top = 10
  const max = Math.max(1, ...days.map((d) => d.steps))
  const slot = (width - left - 6) / days.length
  const barW = Math.max(4, slot - 4)
  const plotH = height - bottom - top
  const total = days.reduce((sum, d) => sum + d.steps, 0)

  return (
    <div ref={holder} style={{ width: "100%" }}>
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`Steps completed per day over the last 30 days. ${total} steps in total.`}
      style={{ display: "block", maxWidth: "100%" }}
    >
      <defs>
        <linearGradient id="fxBar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--fx-glow-3)" }} />
          <stop offset="100%" style={{ stopColor: "var(--fx-glow-1)" }} />
        </linearGradient>
      </defs>

      {[0, 0.5, 1].map((f) => {
        const y = top + plotH - plotH * f
        return (
          <g key={f}>
            <line x1={left} x2={width - 6} y1={y} y2={y} stroke="rgba(255,255,255,0.08)" />
            <text x={left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.55)">
              {Math.round(max * f)}
            </text>
          </g>
        )
      })}

      {days.map((d, i) => {
        const h = d.steps === 0 ? 2 : Math.max(4, (d.steps / max) * plotH)
        const x = left + i * slot + (slot - barW) / 2
        const isToday = i === days.length - 1
        return (
          <rect
            key={d.date}
            x={x}
            y={top + plotH - h}
            width={barW}
            height={h}
            rx={3}
            fill={d.steps === 0 ? "rgba(255,255,255,0.12)" : "url(#fxBar)"}
            stroke={isToday ? "#ffffff" : "none"}
            strokeWidth={isToday ? 1.5 : 0}
          >
            <title>{`${shortDate(d.date)}: ${d.steps} ${d.steps === 1 ? "step" : "steps"}`}</title>
          </rect>
        )
      })}

      {[0, 14, 29].map((i) => (
        <text
          key={i}
          x={left + i * slot + slot / 2}
          y={height - 6}
          textAnchor={i === 0 ? "start" : i === 29 ? "end" : "middle"}
          fontSize="10"
          fill="rgba(255,255,255,0.55)"
        >
          {days[i] ? shortDate(days[i].date) : ""}
        </text>
      ))}
    </svg>
    </div>
  )
}

function HBar({ label, value, max }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  return (
    <div style={styles.hRow}>
      <span style={styles.hLabel}>{label}</span>
      <div style={styles.hTrack} role="presentation">
        <div style={{ ...styles.hFill, width: `${pct}%` }} />
      </div>
      <span style={styles.hValue}>{value}</span>
    </div>
  )
}

const TONE_ICONS = { good: CheckCircle2, info: Lightbulb, nudge: Zap }
const TONE_COLORS = { good: "#4ade80", info: "var(--fx-accent-soft)", nudge: "#fbbf24" }

function Analytics() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [status, setStatus] = useState("loading")

  useEffect(() => {
    document.title = "Progress analytics | Futurixia"
    const load = async () => {
      const { data: sessionData } = await supabase.auth.getSession()
      if (!sessionData?.session) {
        navigate("/login")
        return
      }
      const result = await fetchAnalytics()
      if (result) {
        setData(result)
        setStatus("ready")
      } else {
        setStatus("error")
      }
    }
    load()
  }, [navigate])

  if (status === "loading") {
    return (
      <div style={styles.center}>
        <p style={{ color: "var(--fx-muted-2)" }}>Loading your analytics...</p>
      </div>
    )
  }

  if (status === "error") {
    return (
      <div style={styles.center}>
        <div style={{ textAlign: "center", maxWidth: 360 }}>
          <p style={{ color: "var(--fx-muted-2)", lineHeight: 1.6 }}>
            We could not load your analytics right now. Please try again in a moment.
          </p>
          <Link to="/dashboard" style={styles.backLink}>
            Back to dashboard
          </Link>
        </div>
      </div>
    )
  }

  const t = data.totals
  const insights = buildInsights(data)
  const weekdayMax = Math.max(1, ...data.weekday)
  const typeEntries = Object.entries(data.step_types || {}).sort((a, b) => b[1] - a[1])
  const typeMax = Math.max(1, ...typeEntries.map(([, n]) => n))
  const diff = t.this_week - t.last_week
  const empty = !t.steps

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <Logo height={52} mobileHeight={42} />
        <Link to="/dashboard" style={styles.backLink}>
          <ArrowLeft size={15} />
          Dashboard
        </Link>
      </header>

      <main style={styles.main}>
        <h1 style={styles.h1}>Progress analytics</h1>
        <p style={styles.lead}>Your learning, measured from the steps you complete.</p>

        <section style={styles.stats} aria-label="Summary">
          <div style={styles.stat}>
            <ListChecks size={18} color="var(--fx-accent-soft)" />
            <span style={styles.statValue}>{t.steps}</span>
            <span style={styles.statLabel}>Steps completed</span>
          </div>
          <div style={styles.stat}>
            {diff >= 0 ? <TrendingUp size={18} color="#4ade80" /> : <TrendingDown size={18} color="#fbbf24" />}
            <span style={styles.statValue}>{t.this_week}</span>
            <span style={styles.statLabel}>
              Steps in the last 7 days
              {t.last_week > 0 || t.this_week > 0 ? ` (${diff >= 0 ? "+" : ""}${diff} vs the week before)` : ""}
            </span>
          </div>
          <div style={styles.stat}>
            <CalendarDays size={18} color="var(--fx-accent-soft)" />
            <span style={styles.statValue}>{t.active_days_30}</span>
            <span style={styles.statLabel}>Active days in the last 30</span>
          </div>
          <div style={styles.stat}>
            <Flame size={18} color="#fb923c" />
            <span style={styles.statValue}>{t.streak}</span>
            <span style={styles.statLabel}>Day streak (best {t.longest_streak})</span>
          </div>
        </section>

        {empty ? (
          <section style={styles.card}>
            <h2 style={styles.h2}>No activity yet</h2>
            <p style={styles.text}>
              Complete your first roadmap step and your charts will start to fill in. One small step is enough.
            </p>
            <Link to="/careers" style={styles.cta}>
              Browse careers
            </Link>
          </section>
        ) : (
          <>
            <section style={styles.card} aria-label="Insights">
              <h2 style={styles.h2}>Insights</h2>
              <ul style={styles.insights}>
                {insights.map((item) => {
                  const Icon = TONE_ICONS[item.tone] || Lightbulb
                  return (
                    <li key={item.id} style={styles.insight}>
                      <Icon size={18} color={TONE_COLORS[item.tone]} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{item.text}</span>
                    </li>
                  )
                })}
              </ul>
            </section>

            <section style={styles.card} aria-label="Steps per day">
              <h2 style={styles.h2}>Steps per day, last 30 days</h2>
              <DailyChart days={data.daily} />
            </section>

            <div style={styles.twoCol}>
              <section style={styles.card} aria-label="When you learn">
                <h2 style={styles.h2}>When you learn</h2>
                <p style={styles.hint}>Steps by weekday, last 90 days</p>
                {WEEKDAYS.map((day, i) => (
                  <HBar key={day} label={day.slice(0, 3)} value={data.weekday[i]} max={weekdayMax} />
                ))}
              </section>

              <section style={styles.card} aria-label="What you practise">
                <h2 style={styles.h2}>What you practise</h2>
                <p style={styles.hint}>Finished steps by type</p>
                {typeEntries.length === 0 ? (
                  <p style={styles.text}>Nothing yet.</p>
                ) : (
                  typeEntries.map(([type, n]) => (
                    <HBar key={type} label={STEP_TYPE_LABELS[type] || type} value={n} max={typeMax} />
                  ))
                )}
              </section>
            </div>

            <section style={styles.card} aria-label="Your roadmaps">
              <h2 style={styles.h2}>Your roadmaps</h2>
              <ul style={styles.roadmaps}>
                {data.careers.map((c) => {
                  const pct = c.total > 0 ? Math.round((c.done / c.total) * 100) : 0
                  const weeks = !c.completed ? weeksToFinish(c.total - c.done, t.per_week) : null
                  return (
                    <li key={c.slug} style={styles.roadmap}>
                      <div style={styles.roadTop}>
                        <Link to={`/career/${c.slug}`} style={styles.roadTitle}>
                          {c.title}
                        </Link>
                        <span style={c.completed ? styles.doneTag : styles.pct}>{c.completed ? "Completed" : `${pct}%`}</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${c.title} progress`}
                        aria-valuemin={0}
                        aria-valuemax={c.total}
                        aria-valuenow={c.done}
                        style={styles.track}
                      >
                        <div style={{ ...styles.fill, width: `${pct}%` }} />
                      </div>
                      <p style={styles.roadMeta}>
                        {c.done} of {c.total} steps · last activity {relativeDay(c.last_activity)}
                        {weeks ? ` · about ${weeks} ${weeks === 1 ? "week" : "weeks"} to go at your recent pace (estimate)` : ""}
                      </p>
                    </li>
                  )
                })}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

const styles = {
  page: { minHeight: "100vh", background: "var(--fx-bg)", color: "#ffffff", fontFamily: "Inter, system-ui, sans-serif" },
  center: {
    position: "fixed",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--fx-bg)",
    color: "#ffffff",
    padding: "20px",
    fontFamily: "Inter, system-ui, sans-serif",
  },
  header: { maxWidth: "960px", margin: "0 auto", padding: "20px 20px 8px", display: "flex", alignItems: "center", justifyContent: "space-between" },
  backLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    color: "var(--fx-text-2)",
    fontSize: "0.85rem",
    fontWeight: 600,
    textDecoration: "none",
    background: "rgba(255,255,255,0.08)",
    padding: "9px 16px",
    borderRadius: "30px",
    marginTop: "10px",
  },
  main: { maxWidth: "960px", margin: "0 auto", padding: "0 20px 70px", display: "flex", flexDirection: "column", gap: "16px" },
  h1: { fontSize: "clamp(1.6rem, 5vw, 2.1rem)", fontWeight: 800, margin: "14px 0 0" },
  lead: { margin: "-6px 0 4px", color: "var(--fx-muted-2)", fontSize: "0.95rem" },
  stats: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" },
  stat: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "16px",
    borderRadius: "16px",
    background: "rgba(255,255,255,0.05)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)",
  },
  statValue: { fontSize: "1.7rem", fontWeight: 800 },
  statLabel: { fontSize: "0.78rem", color: "var(--fx-muted-2)", lineHeight: 1.4 },
  card: { padding: "20px", borderRadius: "20px", background: "rgba(255,255,255,0.05)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)" },
  h2: { margin: "0 0 12px", fontSize: "1.05rem", fontWeight: 800 },
  hint: { margin: "-6px 0 12px", fontSize: "0.78rem", color: "var(--fx-muted)" },
  text: { margin: "0 0 14px", fontSize: "0.92rem", lineHeight: 1.6, color: "var(--fx-text-2)" },
  cta: {
    display: "inline-block",
    background: "linear-gradient(90deg, var(--fx-primary), var(--fx-secondary))",
    color: "#ffffff",
    textDecoration: "none",
    padding: "12px 22px",
    borderRadius: "30px",
    fontWeight: 800,
    fontSize: "0.9rem",
  },
  insights: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "11px" },
  insight: { display: "flex", gap: "11px", fontSize: "0.92rem", lineHeight: 1.55, color: "var(--fx-text-2)" },
  twoCol: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" },
  hRow: { display: "grid", gridTemplateColumns: "92px 1fr 34px", alignItems: "center", gap: "10px", marginBottom: "9px" },
  hLabel: { fontSize: "0.8rem", color: "var(--fx-text-2)", fontWeight: 600 },
  hTrack: { height: "10px", borderRadius: "10px", background: "rgba(255,255,255,0.1)", overflow: "hidden" },
  hFill: { height: "100%", borderRadius: "10px", background: "linear-gradient(90deg, var(--fx-glow-1), var(--fx-glow-3))" },
  hValue: { fontSize: "0.8rem", fontWeight: 700, textAlign: "right" },
  roadmaps: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "16px" },
  roadmap: { display: "flex", flexDirection: "column", gap: "7px" },
  roadTop: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" },
  roadTitle: { fontSize: "0.98rem", fontWeight: 800, color: "#ffffff", textDecoration: "none" },
  pct: { fontSize: "0.85rem", fontWeight: 800, color: "var(--fx-accent-softer)" },
  doneTag: { fontSize: "0.78rem", fontWeight: 800, color: "#4ade80" },
  track: { height: "9px", borderRadius: "9px", background: "rgba(255,255,255,0.1)", overflow: "hidden" },
  fill: { height: "100%", borderRadius: "9px", background: "linear-gradient(90deg, var(--fx-glow-1), var(--fx-glow-3))" },
  roadMeta: { margin: 0, fontSize: "0.78rem", color: "var(--fx-muted-2)", lineHeight: 1.5 },
}

export default Analytics
