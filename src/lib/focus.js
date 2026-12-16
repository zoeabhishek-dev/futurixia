import { supabase } from "../supabaseClient"
import { syncGamification } from "./gamify"

// Careers the student can still choose (finished ones are left out).
export async function fetchFocusOptions() {
  const { data, error } = await supabase.rpc("fx_focus_options")
  if (error || !Array.isArray(data)) {
    if (error) console.warn("Futurixia: could not load the career list:", error.message)
    return null
  }
  return data
}

// Saves the student's focus career, then refreshes missions and XP everywhere on the page.
export async function setFocusCareer(careerId) {
  const { error } = await supabase.rpc("fx_set_focus", { p_career: careerId })
  if (error) return { ok: false, message: error.message }
  await syncGamification()
  return { ok: true }
}
