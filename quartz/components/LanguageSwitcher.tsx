import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { FullSlug, resolveRelative } from "../util/path"
import { classNames } from "../util/lang"

const LanguageSwitcher: QuartzComponent = ({
  fileData,
  allFiles,
  displayClass,
}: QuartzComponentProps) => {
  const currentSlug = fileData.slug as FullSlug | undefined
  if (!currentSlug || currentSlug === "404" || currentSlug.startsWith("tags/")) {
    return null
  }

  const isZh = currentSlug === "zh/index" || currentSlug.startsWith("zh/")
  let targetSlug: FullSlug
  if (isZh) {
    targetSlug = (currentSlug === "zh/index" ? "index" : currentSlug.slice(3)) as FullSlug
  } else {
    targetSlug = (currentSlug === "index" ? "zh/index" : `zh/${currentSlug}`) as FullSlug
  }

  const exists = allFiles.some((f) => f.slug === targetSlug)
  if (!exists) {
    return null
  }

  const href = resolveRelative(currentSlug, targetSlug)
  const label = isZh ? "EN" : "中文"
  const tooltip = isZh ? "Switch to English" : "切换到简体中文"

  return (
    <a
      href={href}
      class={classNames(displayClass, "lang-switcher", "internal")}
      title={tooltip}
      aria-label={tooltip}
    >
      {label}
    </a>
  )
}

LanguageSwitcher.css = `
.lang-switcher {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 0.55rem;
  border-radius: 6px;
  border: 1px solid var(--lightgray);
  background-color: transparent;
  color: var(--darkgray);
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.lang-switcher:hover {
  background-color: var(--highlight);
  color: var(--secondary);
  border-color: var(--secondary);
}
`

export default (() => LanguageSwitcher) satisfies QuartzComponentConstructor
