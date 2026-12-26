import {
  DEFAULT_KB_THEME_STATE,
  KB_BUILTIN_BACKGROUNDS,
  KB_THEME_PRESETS,
  KbColorMode,
  KbCustomBackground,
  KbUserThemeState,
  getEffectiveAccent,
  getPresetById,
  hexToRgba,
  mixHex,
} from "./kbThemes"

export const KB_THEME_STATE_KEY = "kb-theme-state-v1"
export const KB_CUSTOM_BACKGROUNDS_KEY = "kb-custom-backgrounds-v1"

const MANAGED_CSS_VARS = [
  "--light",
  "--lightgray",
  "--gray",
  "--darkgray",
  "--dark",
  "--secondary",
  "--tertiary",
  "--highlight",
  "--textHighlight",
  "--headerFont",
  "--bodyFont",
  "--codeFont",
  "--kb-page-bg",
  "--kb-input-bg",
  "--kb-card-opacity",
  "--kb-card-blur",
  "--kb-card-radius",
  "--kb-card-bg",
  "--kb-sidebar-bg",
  "--kb-card-border",
  "--kb-code-bg",
  "--kb-accent-soft",
] as const

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

export function getActiveColorMode(): KbColorMode {
  const attr = document.documentElement.getAttribute("saved-theme")
  if (attr === "dark" || attr === "light") return attr
  try {
    const stored = localStorage.getItem("theme")
    if (stored === "dark" || stored === "light") return stored
  } catch {
    // Ignore storage errors
  }
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark"
}

export function loadKbThemeState(): KbUserThemeState {
  try {
    const raw = localStorage.getItem(KB_THEME_STATE_KEY)
    if (!raw) return { ...DEFAULT_KB_THEME_STATE }
    const parsed = JSON.parse(raw) as Partial<KbUserThemeState>
    const presetExists = KB_THEME_PRESETS.some((p) => p.id === parsed.presetId)
    const presetId = presetExists ? String(parsed.presetId) : DEFAULT_KB_THEME_STATE.presetId
    const customAccent =
      typeof parsed.customAccent === "string" &&
      /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(parsed.customAccent.trim())
        ? parsed.customAccent.trim()
        : ""
    const backgroundType =
      parsed.backgroundType === "builtin" || parsed.backgroundType === "custom"
        ? parsed.backgroundType
        : "none"
    let backgroundId = typeof parsed.backgroundId === "string" ? parsed.backgroundId : ""
    if (
      backgroundType === "builtin" &&
      !KB_BUILTIN_BACKGROUNDS.some((b) => b.id === backgroundId)
    ) {
      backgroundId = ""
    }
    return {
      presetId,
      customAccent,
      backgroundType: backgroundId ? backgroundType : "none",
      backgroundId: backgroundId ? backgroundId : "",
      cardOpacity: clamp(parsed.cardOpacity, 0.45, 1.0, DEFAULT_KB_THEME_STATE.cardOpacity),
      cardBlurPx: clamp(parsed.cardBlurPx, 0, 28, DEFAULT_KB_THEME_STATE.cardBlurPx),
      cardRadiusPx: clamp(parsed.cardRadiusPx, 0, 24, DEFAULT_KB_THEME_STATE.cardRadiusPx),
      iframeOpacity: clamp(parsed.iframeOpacity, 0.1, 1.0, DEFAULT_KB_THEME_STATE.iframeOpacity),
      overlayOpacity: clamp(parsed.overlayOpacity, 0, 0.75, DEFAULT_KB_THEME_STATE.overlayOpacity),
      respectReducedMotion:
        typeof parsed.respectReducedMotion === "boolean"
          ? parsed.respectReducedMotion
          : DEFAULT_KB_THEME_STATE.respectReducedMotion,
    }
  } catch {
    return { ...DEFAULT_KB_THEME_STATE }
  }
}

export function saveKbThemeState(state: KbUserThemeState): void {
  try {
    localStorage.setItem(KB_THEME_STATE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadKbCustomBackgrounds(): KbCustomBackground[] {
  try {
    const raw = localStorage.getItem(KB_CUSTOM_BACKGROUNDS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is KbCustomBackground =>
          item !== null &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          typeof item.html === "string" &&
          typeof item.updatedAt === "number",
      )
      .slice(0, 32)
  } catch {
    return []
  }
}

export function saveKbCustomBackgrounds(list: KbCustomBackground[]): boolean {
  try {
    localStorage.setItem(KB_CUSTOM_BACKGROUNDS_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

export function applyKbThemeCssVars(state: KbUserThemeState, mode: KbColorMode): void {
  const root = document.documentElement
  const isClassicClean =
    state.presetId === "memory-palace" && !state.customAccent && state.backgroundType === "none"

  if (isClassicClean) {
    for (const cssVar of MANAGED_CSS_VARS) {
      root.style.removeProperty(cssVar)
    }
    root.dataset.kbPreset = "memory-palace"
    root.dataset.kbThemed = "false"
    root.dataset.kbBgActive = "false"
    return
  }

  const preset = getPresetById(state.presetId)
  const variant = preset.variants[mode]
  const c = variant.colors
  const effectiveAccent = getEffectiveAccent(variant, state.customAccent)
  const effectiveHighlight = state.customAccent ? hexToRgba(effectiveAccent, 0.16) : c.highlight
  const sidebarOpacity = Math.max(0.55, Math.min(1, state.cardOpacity - 0.06))
  const codeSurface = mixHex(c.light, c.pageBg, 0.55)

  root.style.setProperty("--light", c.light)
  root.style.setProperty("--lightgray", c.lightgray)
  root.style.setProperty("--gray", c.gray)
  root.style.setProperty("--darkgray", c.darkgray)
  root.style.setProperty("--dark", c.dark)
  root.style.setProperty("--secondary", effectiveAccent)
  root.style.setProperty("--tertiary", c.tertiary)
  root.style.setProperty("--highlight", effectiveHighlight)
  root.style.setProperty("--textHighlight", c.textHighlight)
  root.style.setProperty("--headerFont", preset.fonts.header)
  root.style.setProperty("--bodyFont", preset.fonts.body)
  root.style.setProperty("--codeFont", preset.fonts.code)

  root.style.setProperty("--kb-page-bg", c.pageBg)
  root.style.setProperty("--kb-input-bg", c.inputBg)
  root.style.setProperty("--kb-card-opacity", `${Math.round(state.cardOpacity * 100)}%`)
  root.style.setProperty("--kb-card-blur", `${Math.round(state.cardBlurPx)}px`)
  root.style.setProperty("--kb-card-radius", `${Math.round(state.cardRadiusPx)}px`)
  root.style.setProperty("--kb-card-bg", hexToRgba(c.light, state.cardOpacity))
  root.style.setProperty("--kb-sidebar-bg", hexToRgba(c.light, sidebarOpacity))
  root.style.setProperty("--kb-card-border", hexToRgba(c.lightgray, 0.8))
  root.style.setProperty("--kb-code-bg", hexToRgba(codeSurface, 0.92))
  root.style.setProperty("--kb-accent-soft", hexToRgba(effectiveAccent, 0.14))

  const hasBg = state.backgroundType !== "none" && Boolean(state.backgroundId)
  root.dataset.kbPreset = preset.id
  root.dataset.kbThemed = String(preset.id !== "memory-palace" || Boolean(state.customAccent))
  root.dataset.kbBgActive = String(hasBg)
}

export function applyInitialKbTheme(): void {
  const mode = getActiveColorMode()
  if (!document.documentElement.getAttribute("saved-theme")) {
    document.documentElement.setAttribute("saved-theme", mode)
  }
  const state = loadKbThemeState()
  applyKbThemeCssVars(state, mode)
}
