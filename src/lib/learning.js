import { supabase } from "../supabaseClient"
import { userTimezone } from "./gamify"

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

export const STEP_TYPE_LABELS = {
  education: "Education",
  skill: "Skills",
  project: "Projects",
  experience: "Experience",
  exam: "Exams",
  milestone: "Milestones",
  other: "Other",
}

export async function fetchFeed() {
  const { data, error } = await supabase.rpc("fx_get_feed", { p_timezone: userTimezone() })
  if (error || !data) {
    if (error) console.warn("Futurixia: could not load the daily feed:", error.message)
    return null
  }
  return data
}

export async function fetchAnalytics() {
  const { data, error } = await supabase.rpc("fx_get_analytics", { p_timezone: userTimezone() })
  if (error || !data) {
    if (error) console.warn("Futurixia: could not load analytics:", error.message)
    return null
  }
  return data
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`

// How many weeks the rest of a roadmap would take at the student's recent pace. Only an estimate.
export function weeksToFinish(remaining, perWeek) {
  if (!perWeek || perWeek <= 0 || !remaining || remaining <= 0) return null
  return Math.min(104, Math.ceil(remaining / perWeek))
}

// Short, plain messages chosen by fixed rules from the student's own numbers.
export function buildInsights(data) {
  if (!data || !data.totals) return []
  const t = data.totals
  const out = []

  if (!t.steps) {
    return [
      {
        id: "start",
        tone: "info",
        text: "Your analytics will fill in after your first completed step. Start with one small step today.",
      },
    ]
  }

  if (t.this_week === 0) {
    out.push({
      id: "quiet",
      tone: "nudge",
      text: "You have not completed a step in the last 7 days. Pick the smallest next step and finish just that one.",
    })
  } else if (t.last_week > 0 && t.this_week > t.last_week) {
    out.push({
      id: "up",
      tone: "good",
      text: `You completed ${plural(t.this_week - t.last_week, "more step")} than the week before. Keep that pace.`,
    })
  } else if (t.last_week > 0 && t.this_week < t.last_week) {
    out.push({
      id: "down",
      tone: "info",
      text: "This week is a little quieter than last week. One small step today gets you moving again.",
    })
  } else {
    out.push({ id: "steady", tone: "good", text: `You completed ${plural(t.this_week, "step")} in the last 7 days.` })
  }

  if (t.streak >= 3) {
    out.push({ id: "streak", tone: "good", text: `You are on a ${t.streak}-day learning streak. Protect it with one small step.` })
  }

  const weekdayTotal = (data.weekday || []).reduce((sum, n) => sum + n, 0)
  if (weekdayTotal >= 5) {
    const max = Math.max(...data.weekday)
    const day = data.weekday.indexOf(max)
    if (max > 0 && day >= 0) {
      out.push({ id: "weekday", tone: "info", text: `You learn most on ${WEEKDAYS[day]}s. That is a good day for your hardest step.` })
    }
  }

  if (t.active_days_30 >= 10) {
    out.push({ id: "active", tone: "good", text: `You were active on ${t.active_days_30} of the last 30 days.` })
  }

  const types = data.step_types || {}
  if (!types.project && t.steps >= 10) {
    out.push({
      id: "projects",
      tone: "info",
      text: "You have not finished a project step yet. Projects show what you can build and make a strong portfolio.",
    })
  }

  const current = (data.careers || []).find((c) => !c.completed && c.total > c.done)
  const weeks = current ? weeksToFinish(current.total - current.done, t.per_week) : null
  if (current && weeks) {
    out.push({
      id: "eta",
      tone: "info",
      text: `At your recent pace you could finish ${current.title} in about ${plural(weeks, "week")}. This is only an estimate.`,
    })
  }

  return out.slice(0, 4)
}
