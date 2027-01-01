/**
 * Tema activo de la página. `data-theme` en <html> ("light" | "dark") lo pone el script inline
 * del layout antes del primer pintado; sin atributo se sigue el tema del sistema.
 */
const STORAGE_KEY = "theme"

/** Preferencia elegida por el usuario; "system" = sin valor guardado. */
export type ThemePreference = "light" | "dark" | "system"

export const THEME_CYCLE: ThemePreference[] = ["light", "dark", "system"]

const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)")
const parse = (v: string | null | undefined): ThemePreference =>
  v === "light" || v === "dark" ? v : "system"

export function getThemePreference(): ThemePreference {
  return parse(document.documentElement.dataset.theme)
}

export function setThemePreference(theme: ThemePreference, persist = true) {
  const root = document.documentElement
  if (theme === "system") delete root.dataset.theme
  else root.dataset.theme = theme
  if (!persist) return
  try {
    if (theme === "system") localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, theme)
  } catch {}
}

export function nextThemePreference(theme = getThemePreference()): ThemePreference {
  return THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length]
}

/**
 * Avisa cuando cambia la preferencia (en esta pestaña o en otra). Las otras pestañas se
 * sincronizan solas. Devuelve la función para desuscribirse.
 */
export function onThemePreferenceChange(cb: (theme: ThemePreference) => void): () => void {
  let current = getThemePreference()
  const check = () => {
    const next = getThemePreference()
    if (next === current) return
    current = next
    cb(current)
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) setThemePreference(parse(e.newValue), false)
  }
  const mo = new MutationObserver(check)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
  window.addEventListener("storage", onStorage)
  return () => {
    mo.disconnect()
    window.removeEventListener("storage", onStorage)
  }
}

export function isDarkTheme(): boolean {
  const t = getThemePreference()
  if (t !== "system") return t === "dark"
  return darkQuery().matches
}

/** Avisa cuando cambia el tema efectivo (por el botón o por el sistema). Devuelve la función para desuscribirse. */
export function onThemeChange(cb: (dark: boolean) => void): () => void {
  let dark = isDarkTheme()
  const check = () => {
    const next = isDarkTheme()
    if (next === dark) return
    dark = next
    cb(dark)
  }
  const mo = new MutationObserver(check)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
  const mq = darkQuery()
  mq.addEventListener("change", check)
  return () => {
    mo.disconnect()
    mq.removeEventListener("change", check)
  }
}
