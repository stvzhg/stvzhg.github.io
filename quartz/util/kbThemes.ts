import vaultThemesJson from "./kbVaultThemes.json"

export type KbColorMode = "light" | "dark"
export type KbBackgroundSourceType = "none" | "builtin" | "custom"

export interface KbThemeColors {
  light: string
  lightgray: string
  gray: string
  darkgray: string
  dark: string
  secondary: string
  tertiary: string
  highlight: string
  textHighlight: string
  pageBg: string
  inputBg: string
  accentPrimary: string
  statusRunning: string
  statusPartial: string
  textPrimary: string
  textSecondary: string
  textMuted: string
}

export interface KbThemeVariant {
  label: string
  labelZh: string
  colors: KbThemeColors
  surface: {
    cardOpacity: number
    cardBlurPx: number
    cardRadiusPx: number
  }
  background: {
    fallbackGradient: string
    overlayColor: string
    overlayOpacity: number
    iframeOpacity: number
    respectReducedMotion: boolean
  }
}

export interface KbThemePreset {
  id: string
  name: string
  nameZh: string
  tagline: string
  taglineZh: string
  defaultMode: KbColorMode
  defaultBackgroundId: string
  fonts: {
    header: string
    body: string
    code: string
  }
  variants: {
    dark: KbThemeVariant
    light: KbThemeVariant
  }
}

export interface KbBuiltinBackgroundMeta {
  id: string
  name: string
  nameZh: string
  summary: string
  summaryZh: string
}

export interface KbCustomBackground {
  id: string
  name: string
  html: string
  updatedAt: number
}

export interface KbUserThemeState {
  presetId: string
  customAccent: string
  backgroundType: KbBackgroundSourceType
  backgroundId: string
  cardOpacity: number
  cardBlurPx: number
  cardRadiusPx: number
  iframeOpacity: number
  overlayOpacity: number
  respectReducedMotion: boolean
}

export interface GaConfigPayload {
  bg: string
  ink: string
  accent: string
  accent2: string
  warn: string
  muted: string
  respectReducedMotion: boolean
}

export interface GaThemeUpdateMessage {
  type: "ga-theme-update"
  theme: {
    colors: {
      pageBg: string
      textPrimary: string
      textSecondary: string
      textMuted: string
      accentPrimary: string
      statusRunning: string
      statusPartial: string
    }
    background: {
      respectReducedMotion: boolean
    }
  }
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

export function normalizeHex(hex: string, fallback: string): string {
  const value = String(hex ?? "").trim()
  if (!HEX_RE.test(value)) return fallback
  if (value.length === 4) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase()
  }
  return value.toLowerCase()
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex, "#808080").slice(1)
  const n = parseInt(norm, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  const clamped = Math.max(0, Math.min(1, alpha))
  return `rgba(${r}, ${g}, ${b}, ${clamped})`
}

export function mixHex(hexA: string, hexB: string, weightA: number): string {
  const [r1, g1, b1] = hexToRgb(hexA)
  const [r2, g2, b2] = hexToRgb(hexB)
  const w = Math.max(0, Math.min(1, weightA))
  const toHex = (v: number) => Math.round(v).toString(16).padStart(2, "0")
  return `#${toHex(r1 * w + r2 * (1 - w))}${toHex(g1 * w + g2 * (1 - w))}${toHex(b1 * w + b2 * (1 - w))}`
}

interface RawVaultVariant {
  label: string
  labelZh: string
  colors: {
    pageBg: string
    cardBg: string
    cardBorder: string
    inputBg: string
    textPrimary: string
    textSecondary: string
    textMuted: string
    accentPrimary: string
    focusRing: string
    statusRunning: string
    statusPartial: string
  }
  surface: {
    cardOpacity: number
    cardBlurPx: number
    cardRadiusPx: number
  }
  background: {
    fallbackGradient: string
    overlayColor: string
    overlayOpacity: number
    iframeOpacity: number
    respectReducedMotion: boolean
  }
}

function mapVaultVariant(raw: RawVaultVariant): KbThemeVariant {
  const c = raw.colors
  const tertiary =
    c.statusRunning.toLowerCase() !== c.accentPrimary.toLowerCase() ? c.statusRunning : c.focusRing
  return {
    label: raw.label,
    labelZh: raw.labelZh,
    colors: {
      light: c.cardBg,
      lightgray: c.cardBorder,
      gray: c.textMuted,
      darkgray: mixHex(c.textPrimary, c.textSecondary, 0.88),
      dark: c.textPrimary,
      secondary: c.accentPrimary,
      tertiary,
      highlight: hexToRgba(c.accentPrimary, 0.15),
      textHighlight: hexToRgba(c.statusPartial, 0.32),
      pageBg: c.pageBg,
      inputBg: c.inputBg,
      accentPrimary: c.accentPrimary,
      statusRunning: c.statusRunning,
      statusPartial: c.statusPartial,
      textPrimary: c.textPrimary,
      textSecondary: c.textSecondary,
      textMuted: c.textMuted,
    },
    surface: {
      cardOpacity: Math.max(raw.surface.cardOpacity, 0.82),
      cardBlurPx: raw.surface.cardBlurPx,
      cardRadiusPx: raw.surface.cardRadiusPx,
    },
    background: { ...raw.background },
  }
}

interface RawVaultThemeEntry {
  id: string
  name: string
  nameZh: string
  tagline: string
  defaultMode: KbColorMode
  fonts: {
    header: string
    body: string
    code: string
  }
  variants: {
    dark: RawVaultVariant
    light: RawVaultVariant
  }
}

const IMPORTED_VAULT_THEMES = vaultThemesJson as RawVaultThemeEntry[]

export const KB_BUILTIN_BACKGROUNDS: KbBuiltinBackgroundMeta[] = [
  {
    id: "concrete-core",
    name: "Concretecore",
    nameZh: "砼核",
    summary:
      "Fair-faced concrete megastructure with skylight slits, Ando tie-hole formwork & sanctuary cleft.",
    summaryZh: "清水混凝土巨构廊厅、天窗斜射光束、安藤禅孔模板与远端圣所光缝。",
  },
  {
    id: "helix-lab",
    name: "Helix Lab",
    nameZh: "螺旋实验室",
    summary: "Clinical HUD grid, hex lattice, rotating DNA helix & telemetry.",
    summaryZh: "洁净室刻度网格、六边形晶格、旋转双螺旋与遥测标尺。",
  },
  {
    id: "obsidian-constellation",
    name: "Obsidian Constellation",
    nameZh: "黑曜星群",
    summary: "Interactive drifting starfield connected by luminous neural links.",
    summaryZh: "可交互漂浮星群与微光神经连线。",
  },
  {
    id: "midnight-aurora",
    name: "Midnight Aurora",
    nameZh: "极夜流光",
    summary: "Flowing northern-lights ribbons over a twinkling polar sky.",
    summaryZh: "极地星空之上缓慢流动的北极光幕。",
  },
  {
    id: "cyber-horizon",
    name: "Cyber Horizon",
    nameZh: "赛博地平线",
    summary: "Perspective neon synthwave grid sweeping toward a glowing horizon.",
    summaryZh: "向霓虹落日地平线延伸的合成波透视网格。",
  },
  {
    id: "tactical-starfield",
    name: "Tactical Starfield",
    nameZh: "战术星野",
    summary: "Quiet upward-drifting starfield on matte command slate.",
    summaryZh: "哑光深岩底色上的静谧上升星野。",
  },
  {
    id: "digital-rain",
    name: "Digital Rain",
    nameZh: "矩阵雨幕",
    summary: "Subtle emerald glyph streams falling through deep obsidian.",
    summaryZh: "沉稳翡翠字符流穿过深邃黑曜背景。",
  },
  {
    id: "daylight-orbs",
    name: "Daylight Orbs",
    nameZh: "昼光柔球",
    summary: "Calm drifting pastel & azure orbs with gentle pointer parallax.",
    summaryZh: "柔和漂浮的蔚蓝光球与轻量指针视差。",
  },
  ...IMPORTED_VAULT_THEMES.map((t) => ({
    id: t.id,
    name: t.name,
    nameZh: t.nameZh,
    summary: t.tagline,
    summaryZh: t.tagline,
  })),
]

export const KB_THEME_PRESETS: KbThemePreset[] = [
  {
    id: "memory-palace",
    name: "Memory Palace",
    nameZh: "记忆宫殿（默认）",
    tagline: "Classic quiet reading paper and ink with zero background clutter.",
    taglineZh: "经典纯净阅读纸墨配色，无背景动画干扰。",
    defaultMode: "light",
    defaultBackgroundId: "",
    fonts: {
      header:
        '"Schibsted Grotesk", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
      body: '"Source Sans Pro", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
      code: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    },
    variants: {
      light: {
        label: "Warm Paper",
        labelZh: "暖白纸墨",
        colors: {
          light: "#faf8f8",
          lightgray: "#e5e5e5",
          gray: "#b8b8b8",
          darkgray: "#4e4e4e",
          dark: "#2b2b2b",
          secondary: "#284b63",
          tertiary: "#84a59d",
          highlight: "rgba(143, 159, 169, 0.15)",
          textHighlight: "#fff23688",
          pageBg: "#faf8f8",
          inputBg: "#f0eeee",
          accentPrimary: "#284b63",
          statusRunning: "#84a59d",
          statusPartial: "#c77c08",
          textPrimary: "#2b2b2b",
          textSecondary: "#4e4e4e",
          textMuted: "#8a8a8a",
        },
        surface: {
          cardOpacity: 0.88,
          cardBlurPx: 12,
          cardRadiusPx: 12,
        },
        background: {
          fallbackGradient: "linear-gradient(180deg, #faf8f8 0%, #f0eeee 100%)",
          overlayColor: "#faf8f8",
          overlayOpacity: 0,
          iframeOpacity: 1,
          respectReducedMotion: true,
        },
      },
      dark: {
        label: "Quiet Charcoal",
        labelZh: "静谧炭灰",
        colors: {
          light: "#161618",
          lightgray: "#393639",
          gray: "#646464",
          darkgray: "#d4d4d4",
          dark: "#ebebec",
          secondary: "#7b97aa",
          tertiary: "#84a59d",
          highlight: "rgba(143, 159, 169, 0.15)",
          textHighlight: "#b3aa0288",
          pageBg: "#161618",
          inputBg: "#202024",
          accentPrimary: "#7b97aa",
          statusRunning: "#84a59d",
          statusPartial: "#d98a0b",
          textPrimary: "#ebebec",
          textSecondary: "#d4d4d4",
          textMuted: "#8e8e93",
        },
        surface: {
          cardOpacity: 0.88,
          cardBlurPx: 12,
          cardRadiusPx: 12,
        },
        background: {
          fallbackGradient: "linear-gradient(180deg, #161618 0%, #101012 100%)",
          overlayColor: "#161618",
          overlayOpacity: 0,
          iframeOpacity: 1,
          respectReducedMotion: true,
        },
      },
    },
  },
  {
    id: "concrete-core",
    name: "Concretecore",
    nameZh: "砼核",
    tagline:
      "Monumental fair-faced concrete megastructure with sculptural skylight slits, modular tie-hole formwork & deep chiaroscuro.",
    taglineZh: "清水混凝土巨构廊厅、天窗斜射光束、安藤禅孔模板与深邃明暗对比。",
    defaultMode: "dark",
    defaultBackgroundId: "concrete-core",
    fonts: {
      header: "'DIN Alternate', Bahnschrift, 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
      body: "Inter, 'PingFang SC', 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Subterranean Vault",
        labelZh: "地下巨构",
        colors: {
          pageBg: "#141618",
          cardBg: "#202327",
          cardBorder: "#363A3F",
          inputBg: "#121416",
          textPrimary: "#E6E5E0",
          textSecondary: "#A6A8A6",
          textMuted: "#707476",
          accentPrimary: "#C98243",
          focusRing: "#DFA066",
          statusRunning: "#87A4B8",
          statusPartial: "#C98243",
        },
        surface: { cardOpacity: 0.86, cardBlurPx: 8, cardRadiusPx: 2 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #1B1E21 0%, #0E1012 100%)",
          overlayColor: "#0E1012",
          overlayOpacity: 0.1,
          iframeOpacity: 1.0,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Fair-Faced Atrium",
        labelZh: "清水天井",
        colors: {
          pageBg: "#CAC7C0",
          cardBg: "#ECEAE4",
          cardBorder: "#A9A69E",
          inputBg: "#BEBBB3",
          textPrimary: "#171819",
          textSecondary: "#474A4C",
          textMuted: "#696C6E",
          accentPrimary: "#A85A24",
          focusRing: "#C6743B",
          statusRunning: "#3A6B82",
          statusPartial: "#A85A24",
        },
        surface: { cardOpacity: 0.86, cardBlurPx: 8, cardRadiusPx: 2 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #D5D2CB 0%, #B8B5AE 100%)",
          overlayColor: "#CAC7C0",
          overlayOpacity: 0.06,
          iframeOpacity: 1.0,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "helix-lab",
    name: "Helix Lab",
    nameZh: "螺旋实验室",
    tagline:
      "Clinical research-lab HUD with millimetre grid, hex cell lattice & rotating DNA helix.",
    taglineZh: "洁净室刻度网格、六边形晶格与旋转双螺旋遥测。",
    defaultMode: "light",
    defaultBackgroundId: "helix-lab",
    fonts: {
      header:
        "'DIN Alternate', Bahnschrift, Barlow, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Night Lab",
        labelZh: "夜间实验室",
        colors: {
          pageBg: "#0C1116",
          cardBg: "#151E27",
          cardBorder: "#283644",
          inputBg: "#1A2530",
          textPrimary: "#E6EDF3",
          textSecondary: "#95A3B1",
          textMuted: "#677685",
          accentPrimary: "#22B8CF",
          focusRing: "#3BC9DB",
          statusRunning: "#22B8CF",
          statusPartial: "#D98A0B",
        },
        surface: { cardOpacity: 0.86, cardBlurPx: 12, cardRadiusPx: 4 },
        background: {
          fallbackGradient: "linear-gradient(160deg, #10171F 0%, #0A0E13 100%)",
          overlayColor: "#0C1116",
          overlayOpacity: 0.14,
          iframeOpacity: 1.0,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Cleanroom Daylight",
        labelZh: "洁净室白昼",
        colors: {
          pageBg: "#EEF1F4",
          cardBg: "#FFFFFF",
          cardBorder: "#C9D2DB",
          inputBg: "#EBEFF3",
          textPrimary: "#10151B",
          textSecondary: "#46515E",
          textMuted: "#6E7B88",
          accentPrimary: "#0B8FA3",
          focusRing: "#22B8CF",
          statusRunning: "#0B8FA3",
          statusPartial: "#C77C08",
        },
        surface: { cardOpacity: 0.86, cardBlurPx: 12, cardRadiusPx: 4 },
        background: {
          fallbackGradient: "linear-gradient(160deg, #F4F6F8 0%, #E6EBF0 100%)",
          overlayColor: "#EEF1F4",
          overlayOpacity: 0.12,
          iframeOpacity: 1.0,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "obsidian-constellation",
    name: "Obsidian Constellation",
    nameZh: "黑曜星群",
    tagline:
      "Deep indigo glass with an interactive drifting starfield connected by luminous neural links.",
    taglineZh: "深靛玻璃质感与可交互星群神经连线。",
    defaultMode: "dark",
    defaultBackgroundId: "obsidian-constellation",
    fonts: {
      header: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Obsidian Glass",
        labelZh: "黑曜玻璃",
        colors: {
          pageBg: "#090B16",
          cardBg: "#12172B",
          cardBorder: "#252E4D",
          inputBg: "#18203B",
          textPrimary: "#F8FAFC",
          textSecondary: "#94A3B8",
          textMuted: "#64748B",
          accentPrimary: "#6366F1",
          focusRing: "#818CF8",
          statusRunning: "#06B6D4",
          statusPartial: "#FBBF24",
        },
        surface: { cardOpacity: 0.66, cardBlurPx: 18, cardRadiusPx: 18 },
        background: {
          fallbackGradient:
            "radial-gradient(ellipse at 20% 20%, #161B3A 0%, #090B16 55%, #05060C 100%)",
          overlayColor: "#050812",
          overlayOpacity: 0.22,
          iframeOpacity: 0.92,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Blueprint Lattice",
        labelZh: "蓝图星网",
        colors: {
          pageBg: "#EEF2FF",
          cardBg: "#FFFFFF",
          cardBorder: "#CBD5E1",
          inputBg: "#E2E8F0",
          textPrimary: "#0F172A",
          textSecondary: "#475569",
          textMuted: "#64748B",
          accentPrimary: "#4F46E5",
          focusRing: "#6366F1",
          statusRunning: "#0284C7",
          statusPartial: "#D97706",
        },
        surface: { cardOpacity: 0.82, cardBlurPx: 16, cardRadiusPx: 18 },
        background: {
          fallbackGradient:
            "radial-gradient(ellipse at 20% 20%, #E0E7FF 0%, #F1F5F9 55%, #E2E8F0 100%)",
          overlayColor: "#FFFFFF",
          overlayOpacity: 0.14,
          iframeOpacity: 0.85,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "midnight-aurora",
    name: "Midnight Aurora",
    nameZh: "极夜流光",
    tagline:
      "Flowing northern-lights ribbons drifting over a twinkling polar sky with translucent teal glass.",
    taglineZh: "极地星空之上的极光流带与青蓝毛玻璃表面。",
    defaultMode: "dark",
    defaultBackgroundId: "midnight-aurora",
    fonts: {
      header: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Polar Night",
        labelZh: "极地之夜",
        colors: {
          pageBg: "#071324",
          cardBg: "#0E2038",
          cardBorder: "#1E3A5A",
          inputBg: "#142B47",
          textPrimary: "#F0F9FF",
          textSecondary: "#94B4CC",
          textMuted: "#5D7B93",
          accentPrimary: "#2DD4BF",
          focusRing: "#5EEAD4",
          statusRunning: "#6366F1",
          statusPartial: "#FBBF24",
        },
        surface: { cardOpacity: 0.58, cardBlurPx: 22, cardRadiusPx: 20 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #040914 0%, #071324 60%, #050C18 100%)",
          overlayColor: "#040914",
          overlayOpacity: 0.18,
          iframeOpacity: 0.95,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Glacial Mist",
        labelZh: "冰川薄雾",
        colors: {
          pageBg: "#ECFDF9",
          cardBg: "#FFFFFF",
          cardBorder: "#B8DDD6",
          inputBg: "#DCEFE9",
          textPrimary: "#0F2928",
          textSecondary: "#385E5C",
          textMuted: "#5B7E7C",
          accentPrimary: "#0D9488",
          focusRing: "#14B8A6",
          statusRunning: "#4F46E5",
          statusPartial: "#D97706",
        },
        surface: { cardOpacity: 0.8, cardBlurPx: 18, cardRadiusPx: 20 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #ECFDF9 0%, #E0F2FE 100%)",
          overlayColor: "#FFFFFF",
          overlayOpacity: 0.2,
          iframeOpacity: 0.55,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "cyber-horizon",
    name: "Cyber Horizon",
    nameZh: "赛博地平线",
    tagline:
      "Perspective neon synthwave grid sweeping toward a glowing sun horizon with crisp angular cards.",
    taglineZh: "霓虹合成波透视网格与锐利折角阅读卡片。",
    defaultMode: "dark",
    defaultBackgroundId: "cyber-horizon",
    fonts: {
      header: "'DIN Alternate', Bahnschrift, Inter, system-ui, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Synthwave Night",
        labelZh: "合成波之夜",
        colors: {
          pageBg: "#090314",
          cardBg: "#160A2D",
          cardBorder: "#3B1E66",
          inputBg: "#211042",
          textPrimary: "#F8FAFC",
          textSecondary: "#C4B5FD",
          textMuted: "#8B5CF6",
          accentPrimary: "#F472B6",
          focusRing: "#22D3EE",
          statusRunning: "#22D3EE",
          statusPartial: "#FBBF24",
        },
        surface: { cardOpacity: 0.7, cardBlurPx: 16, cardRadiusPx: 8 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #070212 0%, #1A0933 50%, #05010C 100%)",
          overlayColor: "#090314",
          overlayOpacity: 0.24,
          iframeOpacity: 0.9,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Pastel Vapor",
        labelZh: "粉彩蒸汽",
        colors: {
          pageBg: "#FBF0F8",
          cardBg: "#FFFFFF",
          cardBorder: "#E8BFE0",
          inputBg: "#F3DFEE",
          textPrimary: "#2A1038",
          textSecondary: "#6A3B7A",
          textMuted: "#8D5FA0",
          accentPrimary: "#DB2777",
          focusRing: "#0891B2",
          statusRunning: "#0891B2",
          statusPartial: "#D97706",
        },
        surface: { cardOpacity: 0.84, cardBlurPx: 14, cardRadiusPx: 8 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #FDF2F8 0%, #EDE9FE 100%)",
          overlayColor: "#FFFFFF",
          overlayOpacity: 0.28,
          iframeOpacity: 0.55,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "tactical-starfield",
    name: "Tactical Starfield",
    nameZh: "战术星野",
    tagline:
      "Matte slate command surfaces and amber instrumentation over a quiet upward-drifting starfield.",
    taglineZh: "哑光深岩表面、琥珀强调色与静谧星野。",
    defaultMode: "dark",
    defaultBackgroundId: "tactical-starfield",
    fonts: {
      header: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Night Command",
        labelZh: "夜间指挥",
        colors: {
          pageBg: "#0D1318",
          cardBg: "#18222B",
          cardBorder: "#2A3947",
          inputBg: "#1F2C37",
          textPrimary: "#E2E8F0",
          textSecondary: "#94A3B8",
          textMuted: "#64748B",
          accentPrimary: "#F59E0B",
          focusRing: "#FBBF24",
          statusRunning: "#38BDF8",
          statusPartial: "#F59E0B",
        },
        surface: { cardOpacity: 0.82, cardBlurPx: 16, cardRadiusPx: 10 },
        background: {
          fallbackGradient: "radial-gradient(circle at top right, #1D2E3A, #0D1318)",
          overlayColor: "#0D1318",
          overlayOpacity: 0.35,
          iframeOpacity: 1.0,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Field Paper",
        labelZh: "外勤图纸",
        colors: {
          pageBg: "#F0F2F0",
          cardBg: "#FFFFFF",
          cardBorder: "#C6CECC",
          inputBg: "#E3E8E6",
          textPrimary: "#152026",
          textSecondary: "#485862",
          textMuted: "#6B7C86",
          accentPrimary: "#C27803",
          focusRing: "#E3A008",
          statusRunning: "#0284C7",
          statusPartial: "#C27803",
        },
        surface: { cardOpacity: 0.9, cardBlurPx: 12, cardRadiusPx: 10 },
        background: {
          fallbackGradient: "linear-gradient(135deg, #F4F6F5 0%, #E5EBE9 100%)",
          overlayColor: "#F0F2F0",
          overlayOpacity: 0.16,
          iframeOpacity: 0.85,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "digital-rain",
    name: "Digital Rain",
    nameZh: "矩阵雨幕",
    tagline:
      "Subtle emerald glyph streams falling through deep obsidian for terminal-inspired reading.",
    taglineZh: "深邃黑曜底色上的翡翠字符雨幕。",
    defaultMode: "dark",
    defaultBackgroundId: "digital-rain",
    fonts: {
      header: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Emerald Console",
        labelZh: "翡翠终端",
        colors: {
          pageBg: "#020806",
          cardBg: "#091B14",
          cardBorder: "#163D2E",
          inputBg: "#0D261C",
          textPrimary: "#ECFDF5",
          textSecondary: "#86C8AE",
          textMuted: "#4B836E",
          accentPrimary: "#10B981",
          focusRing: "#34D399",
          statusRunning: "#38BDF8",
          statusPartial: "#F59E0B",
        },
        surface: { cardOpacity: 0.78, cardBlurPx: 14, cardRadiusPx: 10 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #020806 0%, #051610 100%)",
          overlayColor: "#020806",
          overlayOpacity: 0.36,
          iframeOpacity: 0.7,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Mint Phosphor",
        labelZh: "薄荷荧纸",
        colors: {
          pageBg: "#ECFDF5",
          cardBg: "#FFFFFF",
          cardBorder: "#A7F3D0",
          inputBg: "#DCFCE7",
          textPrimary: "#064E3B",
          textSecondary: "#0F6B51",
          textMuted: "#3B856E",
          accentPrimary: "#059669",
          focusRing: "#10B981",
          statusRunning: "#0284C7",
          statusPartial: "#D97706",
        },
        surface: { cardOpacity: 0.88, cardBlurPx: 10, cardRadiusPx: 10 },
        background: {
          fallbackGradient: "linear-gradient(180deg, #ECFDF5 0%, #D1FAE5 100%)",
          overlayColor: "#FFFFFF",
          overlayOpacity: 0.35,
          iframeOpacity: 0.35,
          respectReducedMotion: true,
        },
      }),
    },
  },
  {
    id: "daylight-orbs",
    name: "Daylight Orbs",
    nameZh: "昼光柔球",
    tagline:
      "Bright frosted glass layered over calm drifting pastel & azure mesh orbs with pointer parallax.",
    taglineZh: "明亮霜玻卡片与轻盈漂浮的蔚蓝柔和光球。",
    defaultMode: "light",
    defaultBackgroundId: "daylight-orbs",
    fonts: {
      header: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      body: "Inter, 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      code: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    variants: {
      dark: mapVaultVariant({
        label: "Dusk Orbs",
        labelZh: "暮色柔球",
        colors: {
          pageBg: "#0B1020",
          cardBg: "#141D38",
          cardBorder: "#28355C",
          inputBg: "#1C2747",
          textPrimary: "#F1F5F9",
          textSecondary: "#A5B4CF",
          textMuted: "#6B7C9C",
          accentPrimary: "#60A5FA",
          focusRing: "#93C5FD",
          statusRunning: "#A78BFA",
          statusPartial: "#FBBF24",
        },
        surface: { cardOpacity: 0.68, cardBlurPx: 20, cardRadiusPx: 20 },
        background: {
          fallbackGradient: "linear-gradient(135deg, #0B1020 0%, #171E38 100%)",
          overlayColor: "#0B1020",
          overlayOpacity: 0.25,
          iframeOpacity: 0.72,
          respectReducedMotion: true,
        },
      }),
      light: mapVaultVariant({
        label: "Daylight Frost",
        labelZh: "白昼霜玻",
        colors: {
          pageBg: "#EEF2FF",
          cardBg: "#FFFFFF",
          cardBorder: "#CBD5E1",
          inputBg: "#E2E8F0",
          textPrimary: "#0F172A",
          textSecondary: "#475569",
          textMuted: "#64748B",
          accentPrimary: "#3B82F6",
          focusRing: "#60A5FA",
          statusRunning: "#8B5CF6",
          statusPartial: "#D97706",
        },
        surface: { cardOpacity: 0.78, cardBlurPx: 20, cardRadiusPx: 20 },
        background: {
          fallbackGradient: "linear-gradient(135deg, #EEF2FF 0%, #F0F9FF 48%, #F5F3FF 100%)",
          overlayColor: "#FFFFFF",
          overlayOpacity: 0.08,
          iframeOpacity: 0.95,
          respectReducedMotion: true,
        },
      }),
    },
  },
  ...IMPORTED_VAULT_THEMES.map((t) => ({
    id: t.id,
    name: t.name,
    nameZh: t.nameZh,
    tagline: t.tagline,
    taglineZh: t.tagline,
    defaultMode: t.defaultMode,
    defaultBackgroundId: t.id,
    fonts: t.fonts,
    variants: {
      dark: mapVaultVariant(t.variants.dark),
      light: mapVaultVariant(t.variants.light),
    },
  })),
]

export const DEFAULT_KB_THEME_STATE: KbUserThemeState = {
  presetId: "memory-palace",
  customAccent: "",
  backgroundType: "none",
  backgroundId: "",
  cardOpacity: 0.88,
  cardBlurPx: 12,
  cardRadiusPx: 12,
  iframeOpacity: 1.0,
  overlayOpacity: 0,
  respectReducedMotion: true,
}

export function getPresetById(id: string): KbThemePreset {
  return KB_THEME_PRESETS.find((p) => p.id === id) ?? KB_THEME_PRESETS[0]
}

export function getEffectiveAccent(variant: KbThemeVariant, customAccent: string): string {
  return HEX_RE.test(customAccent.trim())
    ? normalizeHex(customAccent, variant.colors.accentPrimary)
    : variant.colors.accentPrimary
}

export const GA_CONFIG_BLOCK_RE = /\/\*GA_CONFIG\*\/[\s\S]*?\/\*END_GA_CONFIG\*\//

export function buildGaConfigPayload(
  variant: KbThemeVariant,
  customAccent: string,
  respectReducedMotion: boolean,
): GaConfigPayload {
  const accent = getEffectiveAccent(variant, customAccent)
  return {
    bg: variant.colors.pageBg,
    ink: variant.colors.textPrimary,
    accent,
    accent2: variant.colors.statusRunning,
    warn: variant.colors.statusPartial,
    muted: variant.colors.textMuted,
    respectReducedMotion,
  }
}

export function injectThemeIntoHtml(rawHtml: string, payload: GaConfigPayload): string {
  if (!GA_CONFIG_BLOCK_RE.test(rawHtml)) return rawHtml
  const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c")
  return rawHtml.replace(GA_CONFIG_BLOCK_RE, () => `/*GA_CONFIG*/${safeJson}/*END_GA_CONFIG*/`)
}

export function buildGaThemeUpdateMessage(
  variant: KbThemeVariant,
  customAccent: string,
  respectReducedMotion: boolean,
): GaThemeUpdateMessage {
  const accent = getEffectiveAccent(variant, customAccent)
  return {
    type: "ga-theme-update",
    theme: {
      colors: {
        pageBg: variant.colors.pageBg,
        textPrimary: variant.colors.textPrimary,
        textSecondary: variant.colors.textSecondary,
        textMuted: variant.colors.textMuted,
        accentPrimary: accent,
        statusRunning: variant.colors.statusRunning,
        statusPartial: variant.colors.statusPartial,
      },
      background: {
        respectReducedMotion,
      },
    },
  }
}

export function inspectCustomBackgroundHtml(html: string): string[] {
  const warnings: string[] = []
  if (!GA_CONFIG_BLOCK_RE.test(html)) {
    warnings.push("Missing GA_CONFIG block — initial paint may not match active theme palette.")
  }
  if (!html.includes("ga-theme-update")) {
    warnings.push("Missing ga-theme-update listener — live theme updates will not sync.")
  }
  if (!html.includes("prefers-reduced-motion")) {
    warnings.push("Missing prefers-reduced-motion check for accessibility.")
  }
  if (/https?:\/\//i.test(html)) {
    warnings.push("External http(s) URL detected — sandboxed backgrounds should stay offline.")
  }
  if (
    /\b(localStorage|sessionStorage|indexedDB|document\.cookie|fetch\s*\(|XMLHttpRequest|WebSocket)\b/.test(
      html,
    )
  ) {
    warnings.push("Restricted API detected (storage/network APIs fail in sandboxed iframes).")
  }
  return warnings
}

export const STARTER_CUSTOM_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Custom Animated Background</title>
<style>
  :root { --bg: #0B0F19; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: var(--bg); }
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
</style>
</head>
<body>
<canvas id="scene" aria-hidden="true"></canvas>
<script>
(function () {
  "use strict";

  var CONFIG = /*GA_CONFIG*/{"bg":"#0B0F19","ink":"#F8FAFC","accent":"#10B981","accent2":"#06B6D4","warn":"#F59E0B","muted":"#64748B","respectReducedMotion":true}/*END_GA_CONFIG*/;

  var canvas = document.getElementById("scene");
  var ctx = canvas.getContext("2d");
  if (!ctx) return;

  var FRAME_MS = 1000 / 30;
  var TAU = Math.PI * 2;

  var colors = {
    bg: CONFIG.bg || "#0B0F19",
    ink: CONFIG.ink || "#F8FAFC",
    accent: CONFIG.accent || "#10B981",
    accent2: CONFIG.accent2 || CONFIG.accent || "#06B6D4",
    warn: CONFIG.warn || "#F59E0B",
    muted: CONFIG.muted || "#64748B"
  };
  var respectReduced = CONFIG.respectReducedMotion !== false;
  var reduceQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  var W = 1, H = 1, DPR = 1, inkBoost = 1;
  var staticLayer = document.createElement("canvas");
  var sctx = staticLayer.getContext("2d");
  var pointer = { x: 0.5, y: 0.5, active: false };
  var nodes = [];
  var running = false, rafId = 0, lastDraw = 0;

  function hexToRgb(hex) {
    var h = String(hex || "").replace("#", "");
    if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h.slice(0, 6), 16);
    if (isNaN(n)) return [128, 128, 128];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  var rgbCache = {};
  function rgba(hex, alpha) {
    var c = rgbCache[hex] || (rgbCache[hex] = hexToRgb(hex));
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + Math.max(0, Math.min(1, alpha)).toFixed(3) + ")";
  }

  function isDark(hex) {
    var c = hexToRgb(hex);
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 < 0.45;
  }

  function buildScene() {
    var count = Math.max(24, Math.min(72, Math.round((W * H) / 24000)));
    nodes = [];
    for (var i = 0; i < count; i++) {
      nodes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1.4 + Math.random() * 2.6,
        vx: (Math.random() - 0.5) * 0.28,
        vy: -0.08 - Math.random() * 0.22,
        primary: i % 3 !== 0
      });
    }
  }

  function renderStatic() {
    rgbCache = {};
    inkBoost = isDark(colors.bg) ? 1.35 : 1;
    sctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    sctx.clearRect(0, 0, W, H);

    sctx.fillStyle = colors.bg;
    sctx.fillRect(0, 0, W, H);

    var glow = sctx.createRadialGradient(W * 0.78, H * 0.2, 0, W * 0.78, H * 0.2, Math.max(W, H) * 0.6);
    glow.addColorStop(0, rgba(colors.accent, 0.12));
    glow.addColorStop(0.55, rgba(colors.accent2, 0.05));
    glow.addColorStop(1, rgba(colors.bg, 0));
    sctx.fillStyle = glow;
    sctx.fillRect(0, 0, W, H);

    sctx.lineWidth = 1;
    sctx.strokeStyle = rgba(colors.ink, 0.035 * inkBoost);
    sctx.beginPath();
    for (var x = 0.5; x < W; x += 48) { sctx.moveTo(x, 0); sctx.lineTo(x, H); }
    for (var y = 0.5; y < H; y += 48) { sctx.moveTo(0, y); sctx.lineTo(W, y); }
    sctx.stroke();
  }

  function drawFrame(now, moving) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(staticLayer, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    var ox = pointer.active ? (pointer.x - 0.5) * 18 : 0;
    var oy = pointer.active ? (pointer.y - 0.5) * 14 : 0;

    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (moving) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.y < -10) { n.y = H + 10; n.x = Math.random() * W; }
        if (n.x < -10) n.x = W + 10;
        else if (n.x > W + 10) n.x = -10;
      }
      ctx.beginPath();
      ctx.arc(n.x + ox, n.y + oy, n.r, 0, TAU);
      ctx.fillStyle = n.primary ? rgba(colors.accent, 0.65) : rgba(colors.accent2, 0.55);
      ctx.fill();
    }
  }

  function loop(now) {
    rafId = requestAnimationFrame(loop);
    if (now - lastDraw < FRAME_MS) return;
    lastDraw = now;
    drawFrame(now, true);
  }

  function isPaused() {
    return document.hidden || (respectReduced && !!(reduceQuery && reduceQuery.matches));
  }

  function syncMotion() {
    if (isPaused()) {
      if (running) cancelAnimationFrame(rafId);
      running = false;
      if (!document.hidden) drawFrame(0, false);
    } else if (!running) {
      running = true;
      rafId = requestAnimationFrame(loop);
    }
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    staticLayer.width = canvas.width;
    staticLayer.height = canvas.height;
    buildScene();
    renderStatic();
    if (!running) syncMotion();
  }

  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 120);
  });
  document.addEventListener("visibilitychange", syncMotion);

  if (reduceQuery) {
    if (reduceQuery.addEventListener) reduceQuery.addEventListener("change", syncMotion);
    else if (reduceQuery.addListener) reduceQuery.addListener(syncMotion);
  }

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data) return;
    if (data.type === "ga-theme-update" && data.theme) {
      var c = data.theme.colors || {};
      colors.bg = c.pageBg || colors.bg;
      colors.ink = c.textPrimary || colors.ink;
      colors.accent = c.accentPrimary || colors.accent;
      colors.accent2 = c.statusRunning || c.accentPrimary || colors.accent2;
      colors.warn = c.statusPartial || colors.warn;
      colors.muted = c.textMuted || colors.muted;
      if (data.theme.background && typeof data.theme.background.respectReducedMotion === "boolean") {
        respectReduced = data.theme.background.respectReducedMotion;
      }
      document.documentElement.style.setProperty("--bg", colors.bg);
      renderStatic();
      syncMotion();
      if (!running) drawFrame(0, false);
    } else if (data.type === "pointer" && !isPaused()) {
      pointer.x = (Number(data.x) || 0) / Math.max(1, W);
      pointer.y = (Number(data.y) || 0) / Math.max(1, H);
      pointer.active = true;
    }
  });

  document.documentElement.style.setProperty("--bg", colors.bg);
  resize();
})();
</script>
</body>
</html>`
