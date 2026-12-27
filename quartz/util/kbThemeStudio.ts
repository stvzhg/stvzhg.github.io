import { getFullSlug, joinSegments, pathToRoot } from "./path"
import {
  DEFAULT_KB_THEME_STATE,
  KB_BUILTIN_BACKGROUNDS,
  KB_THEME_PRESETS,
  KbColorMode,
  KbCustomBackground,
  KbUserThemeState,
  STARTER_CUSTOM_HTML,
  buildGaConfigPayload,
  buildGaThemeUpdateMessage,
  getEffectiveAccent,
  getPresetById,
  injectThemeIntoHtml,
  inspectCustomBackgroundHtml,
} from "./kbThemes"
import {
  applyKbThemeCssVars,
  getActiveColorMode,
  loadKbCustomBackgrounds,
  loadKbThemeState,
  saveKbCustomBackgrounds,
  saveKbThemeState,
} from "./kbThemeRuntime"

declare global {
  interface Window {
    __kbThemeStudioInitialized?: boolean
  }
}

type StudioTab = "presets" | "background"

const MAX_IMPORT_BYTES = 512 * 1024
const POINTER_THROTTLE_MS = 32

function isZhPage(): boolean {
  const slug = document.body?.dataset?.slug ?? ""
  return slug === "zh/index" || slug.startsWith("zh/")
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function makeUid(): string {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function downloadHtmlFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/html;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename.endsWith(".html") ? filename : `${filename}.html`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return cleaned || "kb-background"
}

export function initKbThemeStudio(): void {
  if (window.__kbThemeStudioInitialized) return
  window.__kbThemeStudioInitialized = true

  let state: KbUserThemeState = loadKbThemeState()
  let customBgs: KbCustomBackground[] = loadKbCustomBackgrounds()
  let mode: KbColorMode = getActiveColorMode()
  let activeTab: StudioTab = "presets"
  let filterQuery = ""
  let drawerOpen = false
  let editorOpen = false
  let editingId: string | null = null
  let suppressThemeChangeCapture = false
  let statusNotice = ""
  let statusIsError = false

  const builtinHtmlCache = new Map<string, string>()
  let currentSourceKey = ""
  let loadSeq = 0
  let lastPointerSend = 0

  // -------------------------------------------------------------------------
  // Persistent Background Layer (mounted on document.documentElement so
  // micromorph(document.body, html.body) never reloads the sandboxed iframe)
  // -------------------------------------------------------------------------
  let bgLayer = document.getElementById("kb-bg-layer") as HTMLDivElement | null
  if (!bgLayer) {
    bgLayer = el("div")
    bgLayer.id = "kb-bg-layer"
    bgLayer.setAttribute("aria-hidden", "true")
    document.documentElement.appendChild(bgLayer)
  }

  let fallbackEl = bgLayer.querySelector(".kb-bg-fallback") as HTMLDivElement | null
  if (!fallbackEl) {
    fallbackEl = el("div", "kb-bg-fallback")
    bgLayer.appendChild(fallbackEl)
  }

  let bgIframe = bgLayer.querySelector(".kb-bg-iframe") as HTMLIFrameElement | null
  if (!bgIframe) {
    bgIframe = document.createElement("iframe")
    bgIframe.className = "kb-bg-iframe"
    bgIframe.sandbox.add("allow-scripts")
    bgIframe.referrerPolicy = "no-referrer"
    bgIframe.tabIndex = -1
    bgIframe.title = "Animated Background"
    bgLayer.appendChild(bgIframe)
  }

  let scrimEl = bgLayer.querySelector(".kb-bg-scrim") as HTMLDivElement | null
  if (!scrimEl) {
    scrimEl = el("div", "kb-bg-scrim")
    bgLayer.appendChild(scrimEl)
  }

  function getCurrentVariant() {
    return getPresetById(state.presetId).variants[mode]
  }

  function postThemeUpdateToIframe(target: HTMLIFrameElement | null): void {
    if (!target || !target.contentWindow) return
    const variant = getCurrentVariant()
    const msg = buildGaThemeUpdateMessage(variant, state.customAccent, state.respectReducedMotion)
    try {
      target.contentWindow.postMessage(msg, "*")
    } catch {
      // Ignore transient iframe teardown
    }
  }

  bgIframe.addEventListener("load", () => {
    postThemeUpdateToIframe(bgIframe)
  })

  function resolveBuiltinBgUrl(id: string): string {
    const slug = getFullSlug(window)
    const rootRel = pathToRoot(slug)
    const pathPart = joinSegments(rootRel, "static/backgrounds", `${id}.html`)
    return new URL(pathPart, window.location.href).toString()
  }

  async function fetchBuiltinHtml(id: string): Promise<string | null> {
    const cached = builtinHtmlCache.get(id)
    if (cached !== undefined) return cached
    try {
      const res = await fetch(resolveBuiltinBgUrl(id), { cache: "force-cache" })
      if (!res.ok) return null
      const text = await res.text()
      builtinHtmlCache.set(id, text)
      return text
    } catch {
      return null
    }
  }

  function updateBgVisualChrome(): void {
    if (!bgLayer || !fallbackEl || !bgIframe || !scrimEl) return
    const variant = getCurrentVariant()
    const hasBg = state.backgroundType !== "none" && Boolean(state.backgroundId)
    bgLayer.classList.toggle("is-active", hasBg)
    fallbackEl.style.background = variant.background.fallbackGradient
    bgIframe.style.opacity = hasBg ? String(state.iframeOpacity) : "0"
    scrimEl.style.backgroundColor = variant.background.overlayColor
    scrimEl.style.opacity = hasBg ? String(state.overlayOpacity) : "0"
  }

  function getActiveCustomBg(): KbCustomBackground | undefined {
    if (state.backgroundType !== "custom") return undefined
    return customBgs.find((b) => b.id === state.backgroundId)
  }

  function syncBackgroundIframe(): void {
    if (!bgIframe) return
    updateBgVisualChrome()

    if (state.backgroundType === "none" || !state.backgroundId) {
      if (currentSourceKey !== "none") {
        currentSourceKey = "none"
        loadSeq += 1
        bgIframe.removeAttribute("srcdoc")
      }
      return
    }

    const variant = getCurrentVariant()
    const payload = buildGaConfigPayload(variant, state.customAccent, state.respectReducedMotion)

    if (state.backgroundType === "custom") {
      const custom = getActiveCustomBg()
      if (!custom) {
        state.backgroundType = "none"
        state.backgroundId = ""
        saveKbThemeState(state)
        applyKbThemeCssVars(state, mode)
        syncBackgroundIframe()
        return
      }
      const nextKey = `custom:${custom.id}:${custom.updatedAt}`
      if (nextKey === currentSourceKey) {
        postThemeUpdateToIframe(bgIframe)
        return
      }
      currentSourceKey = nextKey
      loadSeq += 1
      bgIframe.srcdoc = injectThemeIntoHtml(custom.html, payload)
      return
    }

    const nextKey = `builtin:${state.backgroundId}`
    if (nextKey === currentSourceKey) {
      postThemeUpdateToIframe(bgIframe)
      return
    }

    const seq = ++loadSeq
    const targetId = state.backgroundId
    void fetchBuiltinHtml(targetId).then((raw) => {
      if (seq !== loadSeq) return
      if (!raw) {
        if (currentSourceKey !== "none") {
          currentSourceKey = "none"
          bgIframe?.removeAttribute("srcdoc")
        }
        return
      }
      currentSourceKey = `builtin:${targetId}`
      const latestVariant = getCurrentVariant()
      const latestPayload = buildGaConfigPayload(
        latestVariant,
        state.customAccent,
        state.respectReducedMotion,
      )
      bgIframe!.srcdoc = injectThemeIntoHtml(raw, latestPayload)
    })
  }

  function applyState(opts?: {
    emitThemeChange?: boolean
    modeOverride?: KbColorMode
    save?: boolean
  }): void {
    if (opts?.modeOverride) {
      mode = opts.modeOverride
      document.documentElement.setAttribute("saved-theme", mode)
      try {
        localStorage.setItem("theme", mode)
      } catch {
        // Ignore storage errors
      }
    }
    if (opts?.save !== false) {
      saveKbThemeState(state)
    }
    applyKbThemeCssVars(state, mode)
    syncBackgroundIframe()
    updateToolbarIndicators()

    if (opts?.emitThemeChange) {
      suppressThemeChangeCapture = true
      try {
        document.dispatchEvent(new CustomEvent("themechange", { detail: { theme: mode } }))
      } finally {
        suppressThemeChangeCapture = false
      }
    }
  }

  function updateToolbarIndicators(): void {
    const active =
      state.presetId !== "memory-palace" ||
      Boolean(state.customAccent) ||
      (state.backgroundType !== "none" && Boolean(state.backgroundId))
    for (const btn of document.getElementsByClassName("themestudio")) {
      btn.setAttribute("data-active", active ? "true" : "false")
      btn.setAttribute("aria-expanded", drawerOpen ? "true" : "false")
    }
  }

  // -------------------------------------------------------------------------
  // Throttled pointer forwarding (32ms)
  // -------------------------------------------------------------------------
  window.addEventListener(
    "pointermove",
    (e: PointerEvent) => {
      if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return
      if (document.hidden || currentSourceKey === "none") return
      if (document.documentElement.getAttribute("reader-mode") === "on") return
      const now = performance.now()
      if (now - lastPointerSend < POINTER_THROTTLE_MS) return
      lastPointerSend = now
      bgIframe?.contentWindow?.postMessage({ type: "pointer", x: e.clientX, y: e.clientY }, "*")
    },
    { passive: true },
  )

  // -------------------------------------------------------------------------
  // Theme Studio Drawer & Custom HTML Editor (mounted on document.documentElement)
  // -------------------------------------------------------------------------
  let studioRoot = document.getElementById("kb-theme-studio-root") as HTMLDivElement | null
  if (!studioRoot) {
    studioRoot = el("div")
    studioRoot.id = "kb-theme-studio-root"
    document.documentElement.appendChild(studioRoot)
  }

  const backdrop = el("div", "kb-ts-backdrop")
  const drawer = el("aside", "kb-ts-drawer")
  drawer.setAttribute("role", "dialog")
  drawer.setAttribute("aria-modal", "true")
  studioRoot.appendChild(backdrop)
  studioRoot.appendChild(drawer)

  // Editor Modal
  const editorBackdrop = el("div", "kb-ts-editor-backdrop")
  const editorModal = el("div", "kb-ts-editor-modal")
  editorModal.setAttribute("role", "dialog")
  editorModal.setAttribute("aria-modal", "true")
  studioRoot.appendChild(editorBackdrop)
  studioRoot.appendChild(editorModal)

  let editorNameValue = ""
  let editorHtmlValue = STARTER_CUSTOM_HTML
  let editorPreviewTimer = 0

  function setStatus(msg: string, isError = false): void {
    statusNotice = msg
    statusIsError = isError
  }

  function closeEditor(): void {
    editorOpen = false
    editingId = null
    clearTimeout(editorPreviewTimer)
    studioRoot!.classList.remove("is-editor-open")
    editorModal.textContent = ""
  }

  function openEditor(opts: { id: string | null; name: string; html: string }): void {
    editingId = opts.id
    editorNameValue = opts.name
    editorHtmlValue = opts.html
    editorOpen = true
    renderEditorModal()
    studioRoot!.classList.add("is-editor-open")
  }

  function renderEditorModal(): void {
    const zh = isZhPage()
    editorModal.textContent = ""
    editorModal.setAttribute("aria-label", zh ? "自定义 HTML 背景编辑器" : "Custom HTML Editor")

    const header = el("div", "kb-ts-editor-header")
    header.appendChild(
      el("h3", "kb-ts-editor-title", zh ? "自定义 HTML 背景编辑器" : "Custom HTML Editor"),
    )
    const closeBtn = el("button", "kb-ts-icon-btn", "×")
    closeBtn.type = "button"
    closeBtn.setAttribute("aria-label", zh ? "关闭" : "Close")
    closeBtn.addEventListener("click", closeEditor)
    header.appendChild(closeBtn)
    editorModal.appendChild(header)

    const body = el("div", "kb-ts-editor-body")

    // Left pane: form & code
    const leftPane = el("div", "kb-ts-editor-left")
    const nameLabel = el("label", "kb-ts-field-label", zh ? "背景名称" : "Background Name")
    const nameInput = el("input", "kb-ts-text-input")
    nameInput.type = "text"
    nameInput.maxLength = 60
    nameInput.value = editorNameValue
    nameInput.placeholder = zh ? "例如：深夜几何微光" : "e.g. Ambient Geometry"
    nameInput.addEventListener("input", () => {
      editorNameValue = nameInput.value
    })
    leftPane.appendChild(nameLabel)
    leftPane.appendChild(nameInput)

    const codeLabel = el(
      "label",
      "kb-ts-field-label",
      zh ? "单文件 HTML 源码（无外部资源）" : "Single-file HTML Source (offline-safe)",
    )
    const textarea = el("textarea", "kb-ts-code-input")
    textarea.spellcheck = false
    textarea.value = editorHtmlValue
    leftPane.appendChild(codeLabel)
    leftPane.appendChild(textarea)

    const warningsBox = el("div", "kb-ts-warnings")
    leftPane.appendChild(warningsBox)

    // Right pane: sandboxed live preview
    const rightPane = el("div", "kb-ts-editor-right")
    rightPane.appendChild(
      el("div", "kb-ts-field-label", zh ? "沙盒实时预览" : "Sandboxed Live Preview"),
    )
    const previewWrap = el("div", "kb-ts-preview-frame")
    const previewIframe = document.createElement("iframe")
    previewIframe.sandbox.add("allow-scripts")
    previewIframe.referrerPolicy = "no-referrer"
    previewIframe.title = "Custom Background Preview"
    previewWrap.appendChild(previewIframe)
    rightPane.appendChild(previewWrap)

    const refreshPreviewAndWarnings = () => {
      const warns = inspectCustomBackgroundHtml(editorHtmlValue)
      warningsBox.textContent = ""
      if (warns.length === 0) {
        const ok = el(
          "div",
          "kb-ts-warning-ok",
          zh ? "已通过便携背景合约检查" : "Passes portable HTML background contract checks.",
        )
        warningsBox.appendChild(ok)
      } else {
        for (const w of warns) {
          warningsBox.appendChild(el("div", "kb-ts-warning-item", `• ${w}`))
        }
      }
      const variant = getCurrentVariant()
      const payload = buildGaConfigPayload(variant, state.customAccent, state.respectReducedMotion)
      previewIframe.srcdoc = injectThemeIntoHtml(editorHtmlValue, payload)
    }

    textarea.addEventListener("input", () => {
      editorHtmlValue = textarea.value
      clearTimeout(editorPreviewTimer)
      editorPreviewTimer = window.setTimeout(refreshPreviewAndWarnings, 350)
    })

    body.appendChild(leftPane)
    body.appendChild(rightPane)
    editorModal.appendChild(body)

    const footer = el("div", "kb-ts-editor-footer")
    const dlBtn = el("button", "kb-ts-btn", zh ? "下载 .html" : "Download .html")
    dlBtn.type = "button"
    dlBtn.addEventListener("click", () => {
      const variant = getCurrentVariant()
      const payload = buildGaConfigPayload(variant, state.customAccent, state.respectReducedMotion)
      downloadHtmlFile(
        sanitizeFileName(editorNameValue || "custom-background"),
        injectThemeIntoHtml(editorHtmlValue, payload),
      )
    })

    const rightBtns = el("div", "kb-ts-footer-actions")
    const cancelBtn = el("button", "kb-ts-btn", zh ? "取消" : "Cancel")
    cancelBtn.type = "button"
    cancelBtn.addEventListener("click", closeEditor)

    const saveBtn = el("button", "kb-ts-btn kb-ts-btn-primary", zh ? "保存并应用" : "Save & Apply")
    saveBtn.type = "button"
    saveBtn.addEventListener("click", () => {
      const trimmedName = editorNameValue.trim() || (zh ? "自定义背景" : "Custom Background")
      if (!editorHtmlValue.trim()) {
        setStatus(zh ? "HTML 内容不能为空。" : "HTML source cannot be empty.", true)
        return
      }
      const byteSize = new Blob([editorHtmlValue]).size
      if (byteSize > MAX_IMPORT_BYTES) {
        setStatus(
          zh ? "HTML 文件超过 512 KB 限制。" : "HTML source exceeds the 512 KB browser limit.",
          true,
        )
        renderDrawer()
        return
      }
      const updatedAt = Date.now()
      const nextList = [...customBgs]
      let targetId = editingId
      if (targetId) {
        const idx = nextList.findIndex((b) => b.id === targetId)
        if (idx >= 0) {
          nextList[idx] = { id: targetId, name: trimmedName, html: editorHtmlValue, updatedAt }
        } else {
          nextList.unshift({ id: targetId, name: trimmedName, html: editorHtmlValue, updatedAt })
        }
      } else {
        targetId = makeUid()
        nextList.unshift({ id: targetId, name: trimmedName, html: editorHtmlValue, updatedAt })
      }
      if (!saveKbCustomBackgrounds(nextList)) {
        setStatus(
          zh
            ? "保存失败：浏览器 localStorage 空间不足。"
            : "Failed to save: browser localStorage quota exceeded.",
          true,
        )
        renderDrawer()
        return
      }
      customBgs = nextList
      state.backgroundType = "custom"
      state.backgroundId = targetId
      setStatus(zh ? `已保存并启用「${trimmedName}」。` : `Saved and applied "${trimmedName}".`)
      applyState()
      closeEditor()
      renderDrawer()
    })

    rightBtns.appendChild(cancelBtn)
    rightBtns.appendChild(saveBtn)
    footer.appendChild(dlBtn)
    footer.appendChild(rightBtns)
    editorModal.appendChild(footer)

    refreshPreviewAndWarnings()
  }

  function makeSliderRow(opts: {
    label: string
    valueText: string
    min: number
    max: number
    step: number
    value: number
    onInput: (val: number) => void
  }): HTMLDivElement {
    const row = el("div", "kb-ts-slider-row")
    const head = el("div", "kb-ts-slider-head")
    head.appendChild(el("span", "kb-ts-slider-label", opts.label))
    const valSpan = el("span", "kb-ts-slider-val", opts.valueText)
    head.appendChild(valSpan)
    const input = document.createElement("input")
    input.type = "range"
    input.className = "kb-ts-range"
    input.min = String(opts.min)
    input.max = String(opts.max)
    input.step = String(opts.step)
    input.value = String(opts.value)
    input.addEventListener("input", () => {
      const next = Number(input.value)
      opts.onInput(next)
      if (opts.step < 1) {
        valSpan.textContent = `${Math.round(next * 100)}%`
      } else {
        valSpan.textContent = `${Math.round(next)}px`
      }
    })
    row.appendChild(head)
    row.appendChild(input)
    return row
  }

  function renderPresetsTab(container: HTMLDivElement, zh: boolean): void {
    const activePreset = getPresetById(state.presetId)
    const activeVariant = activePreset.variants[mode]

    // Light / Dark Mode Switch
    const modeSection = el("div", "kb-ts-section")
    modeSection.appendChild(el("div", "kb-ts-section-title", zh ? "明暗模式" : "Color Mode"))
    const modeToggle = el("div", "kb-ts-segmented")
    for (const m of ["light", "dark"] as KbColorMode[]) {
      const btn = el(
        "button",
        `kb-ts-seg-btn${mode === m ? " is-active" : ""}`,
        m === "light" ? (zh ? "浅色" : "Light") : zh ? "深色" : "Dark",
      )
      btn.type = "button"
      btn.addEventListener("click", () => {
        if (mode === m) return
        applyState({ modeOverride: m, emitThemeChange: true })
        renderDrawer()
      })
      modeToggle.appendChild(btn)
    }
    modeSection.appendChild(modeToggle)
    container.appendChild(modeSection)

    // Preset Grid with quick search
    const presetSection = el("div", "kb-ts-section")
    presetSection.appendChild(
      el(
        "div",
        "kb-ts-section-title",
        zh
          ? `主题预设（${KB_THEME_PRESETS.length}）`
          : `Theme Presets (${KB_THEME_PRESETS.length})`,
      ),
    )
    const searchInput = document.createElement("input")
    searchInput.type = "search"
    searchInput.className = "kb-ts-text-input"
    searchInput.value = filterQuery
    searchInput.placeholder = zh ? "搜索主题名称..." : "Filter themes..."
    presetSection.appendChild(searchInput)

    const grid = el("div", "kb-ts-preset-grid")
    const renderPresetCards = () => {
      grid.textContent = ""
      const q = filterQuery.trim().toLowerCase()
      const list = q
        ? KB_THEME_PRESETS.filter(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              p.nameZh.toLowerCase().includes(q) ||
              p.id.toLowerCase().includes(q),
          )
        : KB_THEME_PRESETS
      for (const preset of list) {
        const isSelected = preset.id === state.presetId
        const pv = preset.variants[preset.defaultMode]
        const card = el("button", `kb-ts-preset-card${isSelected ? " is-active" : ""}`)
        card.type = "button"

        const swatches = el("div", "kb-ts-swatches")
        for (const hex of [pv.colors.pageBg, pv.colors.light, pv.colors.accentPrimary]) {
          const dot = el("span", "kb-ts-swatch")
          dot.style.backgroundColor = hex
          swatches.appendChild(dot)
        }
        card.appendChild(swatches)

        const meta = el("div", "kb-ts-preset-meta")
        meta.appendChild(
          el(
            "div",
            "kb-ts-preset-name",
            zh ? preset.nameZh : `${preset.name}${preset.nameZh ? ` · ${preset.nameZh}` : ""}`,
          ),
        )
        meta.appendChild(el("div", "kb-ts-preset-desc", zh ? preset.taglineZh : preset.tagline))
        card.appendChild(meta)

        card.addEventListener("click", () => {
          const v = preset.variants[preset.defaultMode]
          state = {
            ...state,
            presetId: preset.id,
            customAccent: "",
            backgroundType: preset.defaultBackgroundId ? "builtin" : "none",
            backgroundId: preset.defaultBackgroundId,
            cardOpacity: v.surface.cardOpacity,
            cardBlurPx: v.surface.cardBlurPx,
            cardRadiusPx: v.surface.cardRadiusPx,
            iframeOpacity: v.background.iframeOpacity,
            overlayOpacity: v.background.overlayOpacity,
          }
          setStatus(
            zh
              ? `已切换至「${preset.nameZh}」。`
              : `Switched to ${preset.name} (${preset.defaultMode}).`,
          )
          applyState({ modeOverride: preset.defaultMode, emitThemeChange: true })
          renderDrawer()
        })

        grid.appendChild(card)
      }
    }
    searchInput.addEventListener("input", () => {
      filterQuery = searchInput.value
      renderPresetCards()
    })
    renderPresetCards()
    presetSection.appendChild(grid)
    container.appendChild(presetSection)

    // Accent override
    const accentSection = el("div", "kb-ts-section")
    accentSection.appendChild(el("div", "kb-ts-section-title", zh ? "强调色覆盖" : "Accent Color"))
    const accentRow = el("div", "kb-ts-accent-row")
    const effectiveAccent = getEffectiveAccent(activeVariant, state.customAccent)
    const colorInput = document.createElement("input")
    colorInput.type = "color"
    colorInput.className = "kb-ts-color-picker"
    colorInput.value = effectiveAccent
    colorInput.addEventListener("input", () => {
      state.customAccent = colorInput.value
      applyState({ emitThemeChange: true })
      accentHex.textContent = colorInput.value.toUpperCase()
    })
    const accentHex = el("span", "kb-ts-accent-hex", effectiveAccent.toUpperCase())
    const resetAccent = el("button", "kb-ts-btn-ghost", zh ? "默认" : "Reset")
    resetAccent.type = "button"
    resetAccent.addEventListener("click", () => {
      state.customAccent = ""
      applyState({ emitThemeChange: true })
      renderDrawer()
    })
    accentRow.appendChild(colorInput)
    accentRow.appendChild(accentHex)
    accentRow.appendChild(resetAccent)
    accentSection.appendChild(accentRow)
    container.appendChild(accentSection)

    // Reading surface sliders
    const surfaceSection = el("div", "kb-ts-section")
    surfaceSection.appendChild(
      el("div", "kb-ts-section-title", zh ? "阅读表面质感" : "Reading Surface"),
    )
    surfaceSection.appendChild(
      makeSliderRow({
        label: zh ? "纸面不透明度" : "Card Opacity",
        valueText: `${Math.round(state.cardOpacity * 100)}%`,
        min: 0.45,
        max: 1.0,
        step: 0.01,
        value: state.cardOpacity,
        onInput: (val) => {
          state.cardOpacity = val
          applyState()
        },
      }),
    )
    surfaceSection.appendChild(
      makeSliderRow({
        label: zh ? "毛玻璃模糊" : "Backdrop Blur",
        valueText: `${Math.round(state.cardBlurPx)}px`,
        min: 0,
        max: 28,
        step: 1,
        value: state.cardBlurPx,
        onInput: (val) => {
          state.cardBlurPx = val
          applyState()
        },
      }),
    )
    surfaceSection.appendChild(
      makeSliderRow({
        label: zh ? "圆角半径" : "Corner Radius",
        valueText: `${Math.round(state.cardRadiusPx)}px`,
        min: 0,
        max: 24,
        step: 1,
        value: state.cardRadiusPx,
        onInput: (val) => {
          state.cardRadiusPx = val
          applyState()
        },
      }),
    )
    container.appendChild(surfaceSection)

    // Reset all
    const resetBtn = el(
      "button",
      "kb-ts-btn kb-ts-btn-full",
      zh ? "恢复经典默认（记忆宫殿）" : "Reset to Classic Default",
    )
    resetBtn.type = "button"
    resetBtn.addEventListener("click", () => {
      state = { ...DEFAULT_KB_THEME_STATE }
      setStatus(zh ? "已恢复默认记忆宫殿主题。" : "Reset to classic Memory Palace theme.")
      applyState({ modeOverride: "light", emitThemeChange: true })
      renderDrawer()
    })
    container.appendChild(resetBtn)
  }

  function renderBackgroundTab(container: HTMLDivElement, zh: boolean): void {
    // Live sliders & reduced motion
    const ctrlSection = el("div", "kb-ts-section")
    ctrlSection.appendChild(el("div", "kb-ts-section-title", zh ? "渲染控制" : "Live Controls"))
    ctrlSection.appendChild(
      makeSliderRow({
        label: zh ? "动画透明度" : "Animation Opacity",
        valueText: `${Math.round(state.iframeOpacity * 100)}%`,
        min: 0.1,
        max: 1.0,
        step: 0.01,
        value: state.iframeOpacity,
        onInput: (val) => {
          state.iframeOpacity = val
          applyState()
        },
      }),
    )
    ctrlSection.appendChild(
      makeSliderRow({
        label: zh ? "遮罩压暗" : "Overlay Dimming",
        valueText: `${Math.round(state.overlayOpacity * 100)}%`,
        min: 0,
        max: 0.75,
        step: 0.01,
        value: state.overlayOpacity,
        onInput: (val) => {
          state.overlayOpacity = val
          applyState()
        },
      }),
    )

    const motionLabel = el("label", "kb-ts-checkbox-row")
    const motionCb = document.createElement("input")
    motionCb.type = "checkbox"
    motionCb.checked = state.respectReducedMotion
    motionCb.addEventListener("change", () => {
      state.respectReducedMotion = motionCb.checked
      applyState()
    })
    motionLabel.appendChild(motionCb)
    motionLabel.appendChild(
      el("span", "", zh ? "遵循系统「减少动态效果」设置" : "Respect system reduced-motion setting"),
    )
    ctrlSection.appendChild(motionLabel)
    container.appendChild(ctrlSection)

    // Built-in backgrounds
    const builtinSection = el("div", "kb-ts-section")
    builtinSection.appendChild(
      el("div", "kb-ts-section-title", zh ? "内置 HTML 动画背景" : "Built-in HTML Backgrounds"),
    )

    const noneRow = el("div", `kb-ts-bg-item${state.backgroundType === "none" ? " is-active" : ""}`)
    const noneInfo = el("div", "kb-ts-bg-info")
    noneInfo.appendChild(
      el("div", "kb-ts-bg-name", zh ? "无动画（纯净静态）" : "None (Clean Static)"),
    )
    noneInfo.appendChild(
      el(
        "div",
        "kb-ts-bg-desc",
        zh ? "零动画开销，适合深度专注阅读。" : "Zero animation overhead for focused reading.",
      ),
    )
    const noneApply = el("button", "kb-ts-btn-small", zh ? "使用" : "Use")
    noneApply.type = "button"
    noneApply.addEventListener("click", () => {
      state.backgroundType = "none"
      state.backgroundId = ""
      applyState()
      renderDrawer()
    })
    noneRow.appendChild(noneInfo)
    noneRow.appendChild(noneApply)
    builtinSection.appendChild(noneRow)

    for (const bg of KB_BUILTIN_BACKGROUNDS) {
      const isActive = state.backgroundType === "builtin" && state.backgroundId === bg.id
      const row = el("div", `kb-ts-bg-item${isActive ? " is-active" : ""}`)
      const info = el("div", "kb-ts-bg-info")
      info.appendChild(
        el("div", "kb-ts-bg-name", zh ? `${bg.nameZh} · ${bg.name}` : `${bg.name} · ${bg.nameZh}`),
      )
      info.appendChild(el("div", "kb-ts-bg-desc", zh ? bg.summaryZh : bg.summary))
      row.appendChild(info)

      const actions = el("div", "kb-ts-bg-actions")
      const useBtn = el(
        "button",
        "kb-ts-btn-small",
        isActive ? (zh ? "已启用" : "On") : zh ? "启用" : "Use",
      )
      useBtn.type = "button"
      useBtn.addEventListener("click", () => {
        state.backgroundType = "builtin"
        state.backgroundId = bg.id
        applyState()
        renderDrawer()
      })

      const dlBtn = el("button", "kb-ts-btn-small", zh ? "导出" : "DL")
      dlBtn.type = "button"
      dlBtn.title = zh ? "带当前配色导出 .html" : "Download .html with active palette"
      dlBtn.addEventListener("click", async () => {
        const raw = await fetchBuiltinHtml(bg.id)
        if (!raw) {
          setStatus(zh ? "读取背景文件失败。" : "Failed to fetch background template.", true)
          renderDrawer()
          return
        }
        const payload = buildGaConfigPayload(
          getCurrentVariant(),
          state.customAccent,
          state.respectReducedMotion,
        )
        downloadHtmlFile(bg.id, injectThemeIntoHtml(raw, payload))
      })

      const forkBtn = el("button", "kb-ts-btn-small", zh ? "复刻" : "Fork")
      forkBtn.type = "button"
      forkBtn.title = zh ? "复制到自定义编辑器" : "Fork into custom HTML editor"
      forkBtn.addEventListener("click", async () => {
        const raw = await fetchBuiltinHtml(bg.id)
        if (!raw) {
          setStatus(zh ? "读取背景文件失败。" : "Failed to fetch background template.", true)
          renderDrawer()
          return
        }
        openEditor({
          id: null,
          name: `${zh ? bg.nameZh : bg.name} Copy`,
          html: raw,
        })
      })

      actions.appendChild(useBtn)
      actions.appendChild(dlBtn)
      actions.appendChild(forkBtn)
      row.appendChild(actions)
      builtinSection.appendChild(row)
    }
    container.appendChild(builtinSection)

    // Custom HTML Backgrounds
    const customSection = el("div", "kb-ts-section")
    customSection.appendChild(
      el(
        "div",
        "kb-ts-section-title",
        zh ? "自定义 HTML 背景（本地存储）" : "Custom HTML Backgrounds",
      ),
    )

    const toolbar = el("div", "kb-ts-custom-toolbar")
    const newBtn = el("button", "kb-ts-btn", zh ? "+ 新建 HTML" : "+ New HTML")
    newBtn.type = "button"
    newBtn.addEventListener("click", () => {
      openEditor({
        id: null,
        name: zh ? "我的动画背景" : "My Custom Background",
        html: STARTER_CUSTOM_HTML,
      })
    })

    const importInput = document.createElement("input")
    importInput.type = "file"
    importInput.accept = ".html,text/html"
    importInput.style.display = "none"
    importInput.addEventListener("change", async () => {
      const file = importInput.files?.[0]
      importInput.value = ""
      if (!file) return
      if (file.size > MAX_IMPORT_BYTES) {
        setStatus(
          zh ? "导入失败：文件超过 512 KB。" : "Import failed: file exceeds 512 KB limit.",
          true,
        )
        renderDrawer()
        return
      }
      try {
        const html = await file.text()
        const name = file.name.replace(/\.html?$/i, "") || (zh ? "导入背景" : "Imported Background")
        const id = makeUid()
        const nextList = [{ id, name, html, updatedAt: Date.now() }, ...customBgs]
        if (!saveKbCustomBackgrounds(nextList)) {
          setStatus(
            zh ? "保存失败：浏览器存储空间已满。" : "Import failed: localStorage quota exceeded.",
            true,
          )
          renderDrawer()
          return
        }
        customBgs = nextList
        state.backgroundType = "custom"
        state.backgroundId = id
        const warns = inspectCustomBackgroundHtml(html)
        setStatus(
          warns.length > 0
            ? zh
              ? `已导入「${name}」（含 ${warns.length} 条兼容性提示）。`
              : `Imported "${name}" (${warns.length} hint${warns.length > 1 ? "s" : ""}).`
            : zh
              ? `已导入并启用「${name}」。`
              : `Imported and applied "${name}".`,
        )
        applyState()
        renderDrawer()
      } catch {
        setStatus(zh ? "读取 HTML 文件失败。" : "Failed to read HTML file.", true)
        renderDrawer()
      }
    })

    const importBtn = el("button", "kb-ts-btn", zh ? "导入 .html" : "Import .html")
    importBtn.type = "button"
    importBtn.addEventListener("click", () => importInput.click())

    toolbar.appendChild(newBtn)
    toolbar.appendChild(importBtn)
    toolbar.appendChild(importInput)
    customSection.appendChild(toolbar)

    if (customBgs.length === 0) {
      customSection.appendChild(
        el(
          "div",
          "kb-ts-empty",
          zh
            ? "暂无自定义背景。可点击「新建 HTML」或导入符合 GA_CONFIG 规范的 .html 文件。"
            : "No custom backgrounds yet. Create one or import a portable .html file.",
        ),
      )
    } else {
      for (const item of customBgs) {
        const isActive = state.backgroundType === "custom" && state.backgroundId === item.id
        const row = el("div", `kb-ts-bg-item${isActive ? " is-active" : ""}`)
        const info = el("div", "kb-ts-bg-info")
        info.appendChild(el("div", "kb-ts-bg-name", item.name))
        info.appendChild(
          el("div", "kb-ts-bg-desc", `${Math.max(1, Math.round(item.html.length / 1024))} KB`),
        )
        row.appendChild(info)

        const actions = el("div", "kb-ts-bg-actions")
        const useBtn = el(
          "button",
          "kb-ts-btn-small",
          isActive ? (zh ? "已启用" : "On") : zh ? "启用" : "Use",
        )
        useBtn.type = "button"
        useBtn.addEventListener("click", () => {
          state.backgroundType = "custom"
          state.backgroundId = item.id
          applyState()
          renderDrawer()
        })

        const editBtn = el("button", "kb-ts-btn-small", zh ? "编辑" : "Edit")
        editBtn.type = "button"
        editBtn.addEventListener("click", () => {
          openEditor({ id: item.id, name: item.name, html: item.html })
        })

        const dlBtn = el("button", "kb-ts-btn-small", zh ? "导出" : "DL")
        dlBtn.type = "button"
        dlBtn.addEventListener("click", () => {
          const payload = buildGaConfigPayload(
            getCurrentVariant(),
            state.customAccent,
            state.respectReducedMotion,
          )
          downloadHtmlFile(sanitizeFileName(item.name), injectThemeIntoHtml(item.html, payload))
        })

        const delBtn = el("button", "kb-ts-btn-small kb-ts-btn-danger", zh ? "删除" : "Del")
        delBtn.type = "button"
        delBtn.addEventListener("click", () => {
          customBgs = customBgs.filter((b) => b.id !== item.id)
          saveKbCustomBackgrounds(customBgs)
          if (state.backgroundType === "custom" && state.backgroundId === item.id) {
            state.backgroundType = "none"
            state.backgroundId = ""
            applyState()
          }
          renderDrawer()
        })

        actions.appendChild(useBtn)
        actions.appendChild(editBtn)
        actions.appendChild(dlBtn)
        actions.appendChild(delBtn)
        row.appendChild(actions)
        customSection.appendChild(row)
      }
    }

    container.appendChild(customSection)
  }

  function renderDrawer(): void {
    const zh = isZhPage()
    drawer.textContent = ""
    drawer.setAttribute("aria-label", zh ? "主题与背景工坊" : "Theme & Background Studio")

    const header = el("div", "kb-ts-header")
    const titleWrap = el("div", "kb-ts-title-wrap")
    titleWrap.appendChild(el("div", "kb-ts-title", zh ? "主题与背景工坊" : "Theme Studio"))
    titleWrap.appendChild(
      el(
        "div",
        "kb-ts-subtitle",
        zh ? "沙盒隔离 · 支持 ThemeVault 与自定义 .html" : "Sandboxed · ThemeVault & custom .html",
      ),
    )
    const closeBtn = el("button", "kb-ts-icon-btn", "×")
    closeBtn.type = "button"
    closeBtn.setAttribute("aria-label", zh ? "关闭" : "Close")
    closeBtn.addEventListener("click", closeDrawer)
    header.appendChild(titleWrap)
    header.appendChild(closeBtn)
    drawer.appendChild(header)

    const tabs = el("div", "kb-ts-tabs")
    const presetTabBtn = el(
      "button",
      `kb-ts-tab${activeTab === "presets" ? " is-active" : ""}`,
      zh ? "主题与表面" : "Presets & Surface",
    )
    presetTabBtn.type = "button"
    presetTabBtn.addEventListener("click", () => {
      activeTab = "presets"
      renderDrawer()
    })

    const bgTabBtn = el(
      "button",
      `kb-ts-tab${activeTab === "background" ? " is-active" : ""}`,
      zh ? "HTML 背景" : "HTML Background",
    )
    bgTabBtn.type = "button"
    bgTabBtn.addEventListener("click", () => {
      activeTab = "background"
      renderDrawer()
    })

    tabs.appendChild(presetTabBtn)
    tabs.appendChild(bgTabBtn)
    drawer.appendChild(tabs)

    if (statusNotice) {
      const notice = el("div", `kb-ts-notice${statusIsError ? " is-error" : ""}`, statusNotice)
      drawer.appendChild(notice)
    }

    const content = el("div", "kb-ts-content")
    if (activeTab === "presets") {
      renderPresetsTab(content, zh)
    } else {
      renderBackgroundTab(content, zh)
    }
    drawer.appendChild(content)
  }

  function openDrawer(): void {
    drawerOpen = true
    statusNotice = ""
    renderDrawer()
    studioRoot!.classList.add("is-open")
    updateToolbarIndicators()
  }

  function closeDrawer(): void {
    drawerOpen = false
    studioRoot!.classList.remove("is-open")
    updateToolbarIndicators()
  }

  backdrop.addEventListener("click", closeDrawer)
  editorBackdrop.addEventListener("click", closeEditor)

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    if (editorOpen) {
      e.preventDefault()
      closeEditor()
    } else if (drawerOpen) {
      e.preventDefault()
      closeDrawer()
    }
  })

  // Capture-phase listener so CSS vars update BEFORE PixiJS graph.inline.ts reads them
  document.addEventListener(
    "themechange",
    (e: Event) => {
      if (suppressThemeChangeCapture) return
      const detail = (e as CustomEvent<{ theme?: KbColorMode }>).detail
      const nextMode: KbColorMode =
        detail?.theme === "dark" || detail?.theme === "light" ? detail.theme : getActiveColorMode()
      if (nextMode === mode) {
        applyKbThemeCssVars(state, mode)
        return
      }
      mode = nextMode
      applyKbThemeCssVars(state, mode)
      syncBackgroundIframe()
      if (drawerOpen) renderDrawer()
    },
    { capture: true },
  )

  document.addEventListener("readermodechange", (e: Event) => {
    const detail = (e as CustomEvent<{ mode?: "on" | "off" }>).detail
    if (detail?.mode === "on" && drawerOpen) {
      closeDrawer()
    }
  })

  // Rebind toolbar buttons after every Quartz SPA navigation
  const bindToolbarButtons = () => {
    updateToolbarIndicators()
    const onToggle = () => {
      if (drawerOpen) closeDrawer()
      else openDrawer()
    }
    for (const btn of document.getElementsByClassName("themestudio")) {
      btn.addEventListener("click", onToggle)
      if (typeof window.addCleanup === "function") {
        window.addCleanup(() => btn.removeEventListener("click", onToggle))
      }
    }
    if (drawerOpen) renderDrawer()
  }

  document.addEventListener("nav", bindToolbarButtons)

  // Initial sync on boot (toolbar listeners are attached on the initial "nav" event
  // dispatched by spa.inline.ts after window.addCleanup is initialized)
  applyKbThemeCssVars(state, mode)
  syncBackgroundIframe()
  updateToolbarIndicators()
}
