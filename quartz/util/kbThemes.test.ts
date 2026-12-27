import test, { describe } from "node:test"
import assert from "node:assert"
import fs from "node:fs"
import path from "node:path"
import {
  GA_CONFIG_BLOCK_RE,
  KB_BUILTIN_BACKGROUNDS,
  KB_THEME_PRESETS,
  STARTER_CUSTOM_HTML,
  buildGaConfigPayload,
  buildGaThemeUpdateMessage,
  injectThemeIntoHtml,
  inspectCustomBackgroundHtml,
} from "./kbThemes"

const EXPECTED_VAULT_SLUGS = [
  "concrete-core",
  "helix-lab",
  "obsidian-constellation",
  "midnight-aurora",
  "cyber-horizon",
  "tactical-starfield",
  "digital-rain",
  "daylight-orbs",
]

describe("kbThemes preset catalog", () => {
  test("includes memory-palace plus all 68 ThemeVault presets", () => {
    const ids = KB_THEME_PRESETS.map((p) => p.id)
    assert.strictEqual(ids[0], "memory-palace")
    for (const slug of EXPECTED_VAULT_SLUGS) {
      assert(ids.includes(slug), `Missing preset: ${slug}`)
    }
    assert.strictEqual(KB_THEME_PRESETS.length, 69)
  })

  test("every preset has complete dark and light tokens", () => {
    const requiredColors = [
      "light",
      "lightgray",
      "gray",
      "darkgray",
      "dark",
      "secondary",
      "tertiary",
      "highlight",
      "textHighlight",
      "pageBg",
      "inputBg",
      "accentPrimary",
      "statusRunning",
      "statusPartial",
      "textPrimary",
      "textSecondary",
      "textMuted",
    ] as const

    for (const preset of KB_THEME_PRESETS) {
      for (const mode of ["dark", "light"] as const) {
        const variant = preset.variants[mode]
        for (const key of requiredColors) {
          assert(
            typeof variant.colors[key] === "string" && variant.colors[key].length > 0,
            `${preset.id}.${mode}.${key} missing`,
          )
        }
        assert(variant.surface.cardOpacity >= 0.45 && variant.surface.cardOpacity <= 1)
      }
    }
  })

  test("all 68 static background HTML files exist and follow the portable contract", () => {
    const bgDir = path.resolve(process.cwd(), "quartz/static/backgrounds")
    assert.strictEqual(KB_BUILTIN_BACKGROUNDS.length, 68)
    for (const bg of KB_BUILTIN_BACKGROUNDS) {
      const filePath = path.join(bgDir, `${bg.id}.html`)
      assert(fs.existsSync(filePath), `Missing background file: ${filePath}`)
      const content = fs.readFileSync(filePath, "utf8")
      assert(GA_CONFIG_BLOCK_RE.test(content), `${bg.id}.html missing GA_CONFIG block`)
      assert(content.includes("ga-theme-update"), `${bg.id}.html missing ga-theme-update listener`)
      assert(
        content.includes("prefers-reduced-motion"),
        `${bg.id}.html missing prefers-reduced-motion check`,
      )
    }
  })
})

describe("kbThemes HTML injection & inspection", () => {
  test("injectThemeIntoHtml replaces GA_CONFIG block and escapes '<' safely", () => {
    const sample = 'var C = /*GA_CONFIG*/{"bg":"#000"}/*END_GA_CONFIG*/; console.log(C);'
    const injected = injectThemeIntoHtml(sample, {
      bg: "#1A1C1E",
      ink: "</script><script>alert(1)",
      accent: "$&$'D4843E",
      accent2: "#7FA1B8",
      warn: "#D4843E",
      muted: "#6E7479",
      respectReducedMotion: true,
    })

    assert(!injected.includes("</script>"), "Unescaped '<' leaked into injected HTML")
    assert(injected.includes("\\u003c/script>"))
    assert(injected.includes("$&$'D4843E"), "Dollar pattern was misinterpreted by replace()")
    const match = injected.match(GA_CONFIG_BLOCK_RE)
    assert(match, "Injected HTML lost GA_CONFIG markers")
    const innerJson = match[0].replace("/*GA_CONFIG*/", "").replace("/*END_GA_CONFIG*/", "")
    const parsed = JSON.parse(innerJson)
    assert.strictEqual(parsed.bg, "#1A1C1E")
    assert.strictEqual(parsed.ink, "</script><script>alert(1)")
  })

  test("injectThemeIntoHtml leaves HTML without markers unchanged", () => {
    const plain = "<!doctype html><html><body>plain</body></html>"
    const payload = buildGaConfigPayload(KB_THEME_PRESETS[0].variants.dark, "", true)
    assert.strictEqual(injectThemeIntoHtml(plain, payload), plain)
  })

  test("STARTER_CUSTOM_HTML passes inspection with zero warnings", () => {
    const warnings = inspectCustomBackgroundHtml(STARTER_CUSTOM_HTML)
    assert.deepStrictEqual(warnings, [])
    const payload = buildGaConfigPayload(KB_THEME_PRESETS[1].variants.dark, "#ff6600", true)
    const injected = injectThemeIntoHtml(STARTER_CUSTOM_HTML, payload)
    assert(injected.includes("#ff6600"))
  })

  test("buildGaThemeUpdateMessage applies custom accent override", () => {
    const msg = buildGaThemeUpdateMessage(KB_THEME_PRESETS[1].variants.light, "#112233", false)
    assert.strictEqual(msg.type, "ga-theme-update")
    assert.strictEqual(msg.theme.colors.accentPrimary, "#112233")
    assert.strictEqual(msg.theme.background.respectReducedMotion, false)
  })
})
