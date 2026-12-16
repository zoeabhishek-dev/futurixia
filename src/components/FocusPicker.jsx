import { useEffect, useMemo, useRef, useState } from "react"
import { Loader2, Search, X } from "lucide-react"
import { fetchFocusOptions, setFocusCareer } from "../lib/focus"

// A list of the careers the student can still choose. Picking one makes it their focus.
function FocusPicker({ isOpen, onClose, onChosen }) {
  const [options, setOptions] = useState(null)
  const [error, setError] = useState("")
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("All")
  const [savingId, setSavingId] = useState(null)
  const searchRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return undefined
    let alive = true
    setOptions(null)
    setError("")
    setQuery("")
    setCategory("All")
    fetchFocusOptions().then((result) => {
      if (!alive) return
      if (result) setOptions(result)
      else setError("We could not load the careers. Please try again in a moment.")
    })
    return () => {
      alive = false
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return undefined
    const onKey = (e) => {
      if (e.key === "Escape" && !savingId) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isOpen, onClose, savingId])

  useEffect(() => {
    if (options && searchRef.current) searchRef.current.focus()
  }, [options])

  const categories = useMemo(() => {
    if (!options) return ["All"]
    return ["All", ...Array.from(new Set(options.map((o) => o.category).filter(Boolean))).sort()]
  }, [options])

  const shown = useMemo(() => {
    if (!options) return []
    const q = query.trim().toLowerCase()
    return options.filter((o) => {
      if (category !== "All" && o.category !== category) return false
      if (!q) return true
      return `${o.title} ${o.category || ""} ${o.description || ""}`.toLowerCase().includes(q)
    })
  }, [options, query, category])

  if (!isOpen) return null

  const choose = async (career) => {
    if (savingId) return
    setError("")
    setSavingId(career.id)
    const result = await setFocusCareer(career.id)
    setSavingId(null)
    if (!result.ok) {
      setError(result.message || "We could not save your choice. Please try again.")
      return
    }
    onChosen(career)
  }

  return (
    <div style={styles.overlay} onClick={() => !savingId && onClose()}>
      <style>{css}</style>
      <div
        style={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fx-focus-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button style={styles.closeBtn} onClick={onClose} aria-label="Close" disabled={Boolean(savingId)}>
          <X size={18} />
        </button>

        <h2 id="fx-focus-title" style={styles.title}>
          Choose your career
        </h2>
        <p style={styles.sub}>
          Pick the one career you want to work towards. Your daily missions will follow it until you finish. Careers
          you have already finished are not shown.
        </p>

        <div style={styles.searchWrap}>
          <Search size={16} color="var(--fx-muted-2)" aria-hidden="true" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search careers"
            aria-label="Search careers"
            style={styles.search}
          />
        </div>

        {options && (
          <div style={styles.chips} role="group" aria-label="Filter by category">
            {categories.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                style={{ ...styles.chip, ...(category === c ? styles.chipOn : {}) }}
              >
                {c}
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" style={styles.error}>
            {error}
          </p>
        )}

        <div style={styles.listWrap}>
          {!options && !error && <p style={styles.muted}>Loading careers...</p>}

          {options && shown.length === 0 && <p style={styles.muted}>No careers match your search.</p>}

          <ul style={styles.list}>
            {shown.map((c) => {
              const started = c.done > 0
              return (
                <li key={c.id} className="fxp-item" style={styles.item}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={styles.itemTitle}>{c.title}</p>
                    {c.category && <span style={styles.itemCat}>{c.category}</span>}
                    {c.description && (
                      <p className="fxp-desc" style={styles.itemDesc}>
                        {c.description}
                      </p>
                    )}
                    {started && (
                      <p style={styles.itemProgress}>
                        {c.done}
                        {c.total ? ` of ${c.total}` : ""} steps done
                      </p>
                    )}
                  </div>
                  <button
                    style={{ ...styles.pickBtn, ...(c.is_focus ? styles.pickBtnOff : {}) }}
                    onClick={() => choose(c)}
                    disabled={Boolean(savingId) || c.is_focus}
                  >
                    {savingId === c.id ? (
                      <Loader2 size={15} style={{ animation: "fxspin 0.9s linear infinite" }} />
                    ) : c.is_focus ? (
                      "Current"
                    ) : started ? (
                      "Continue"
                    ) : (
                      "Start"
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}

const css = `
@keyframes fxspin { to { transform: rotate(360deg); } }
.fxp-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
`

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 300,
    background: "rgba(0,0,0,0.72)",
    backdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "14px",
  },
  modal: {
    position: "relative",
    width: "100%",
    maxWidth: "640px",
    maxHeight: "92vh",
    display: "flex",
    flexDirection: "column",
    background: "var(--fx-surface)",
    color: "#ffffff",
    borderRadius: "22px",
    padding: "24px 20px 16px",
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
  title: { margin: "0 40px 6px 0", fontSize: "1.3rem", fontWeight: 800 },
  sub: { margin: "0 0 14px", fontSize: "0.86rem", lineHeight: 1.55, color: "var(--fx-muted-2)" },
  searchWrap: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "0 14px",
    borderRadius: "14px",
    background: "rgba(255,255,255,0.07)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)",
    flexShrink: 0,
  },
  search: {
    flex: 1,
    minWidth: 0,
    background: "transparent",
    border: "none",
    outline: "none",
    color: "#ffffff",
    fontSize: "1rem",
    padding: "13px 0",
    fontFamily: "inherit",
  },
  chips: { display: "flex", gap: "8px", overflowX: "auto", flexShrink: 0, padding: "12px 0 6px", margin: "0 -4px", paddingLeft: "4px" },
  chip: {
    flexShrink: 0,
    background: "rgba(255,255,255,0.07)",
    color: "var(--fx-text-2)",
    border: "none",
    padding: "7px 13px",
    borderRadius: "20px",
    fontSize: "0.78rem",
    fontWeight: 700,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  chipOn: { background: "linear-gradient(90deg, var(--fx-primary), var(--fx-secondary))", color: "#ffffff" },
  error: { color: "#fca5a5", fontSize: "0.86rem", margin: "10px 0 0" },
  listWrap: { overflowY: "auto", marginTop: "10px", paddingRight: "2px", flex: 1, minHeight: "180px" },
  muted: { color: "var(--fx-muted-2)", fontSize: "0.9rem", margin: "16px 0" },
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "9px" },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "13px 14px",
    borderRadius: "14px",
    background: "rgba(255,255,255,0.05)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.09)",
  },
  itemTitle: { margin: 0, fontSize: "0.98rem", fontWeight: 800 },
  itemCat: {
    display: "inline-block",
    margin: "4px 0 0",
    fontSize: "0.68rem",
    fontWeight: 800,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--fx-accent-soft)",
  },
  itemDesc: { margin: "5px 0 0", fontSize: "0.8rem", lineHeight: 1.5, color: "var(--fx-text-2)" },
  itemProgress: { margin: "6px 0 0", fontSize: "0.76rem", fontWeight: 700, color: "#4ade80" },
  pickBtn: {
    flexShrink: 0,
    minWidth: "86px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(90deg, var(--fx-primary), var(--fx-secondary))",
    color: "#ffffff",
    border: "none",
    padding: "11px 16px",
    borderRadius: "30px",
    fontSize: "0.84rem",
    fontWeight: 800,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  pickBtnOff: { background: "rgba(255,255,255,0.1)", color: "var(--fx-muted-2)", cursor: "default" },
}

export default FocusPicker
