// @ts-ignore
import themeStudioPreScript from "./scripts/themestudio-pre.inline"
// @ts-ignore
import themeStudioScript from "./scripts/themestudio.inline"
import styles from "./styles/themestudio.scss"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { classNames } from "../util/lang"

const ThemeStudio: QuartzComponent = ({ fileData, displayClass }: QuartzComponentProps) => {
  const isZh = fileData.slug === "zh/index" || fileData.slug?.startsWith("zh/")
  const label = isZh ? "主题与背景工坊" : "Theme & Background Studio"

  return (
    <button
      type="button"
      class={classNames(displayClass, "themestudio")}
      title={label}
      aria-label={label}
      aria-expanded="false"
      aria-controls="kb-theme-studio-root"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="themestudio-icon"
        aria-hidden="true"
      >
        <path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.2c2.1 0 3.8-1.7 3.8-3.8C21 6.5 17 3 12 3z" />
        <circle cx="7.5" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
        <circle cx="10.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
        <circle cx="14.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
        <circle cx="16.8" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
      </svg>
      <span class="themestudio-dot" aria-hidden="true" />
    </button>
  )
}

ThemeStudio.beforeDOMLoaded = themeStudioPreScript
ThemeStudio.afterDOMLoaded = themeStudioScript
ThemeStudio.css = styles

export default (() => ThemeStudio) satisfies QuartzComponentConstructor
