---
version: alpha
name: SoloLab
description: 面向 macOS 的 AI 编程工作台，共享浅色、深色与跟随系统外观。
colors:
  scale:
    ink-0: "#ffffff"
    ink-25: "#fcfcfd"
    ink-50: "#f3f4f7"
    ink-150: "#d9dce4"
    ink-200: "#c1c6d1"
    ink-300: "#a5adbd"
    ink-350: "#9ca4b3"
    ink-400: "#818899"
    ink-500: "#676e7d"
    ink-550: "#656b7a"
    ink-600: "#505666"
    ink-700: "#3d4250"
    ink-800: "#292c35"
    ink-850: "#22242b"
    ink-875: "#20232c"
    ink-900: "#191b22"
    ink-925: "#17181d"
    ink-950: "#121318"
    ink-a3: "#19213b08"
    ink-a5: "#19213b0d"
    ink-a9: "#19213b17"
    ink-a11: "#19213b1c"
    ink-a16: "#19213b29"
    ink-a28: "#090d1b47"
    ink-a61: "#090d1b9c"
    ink-a70: "#0b1120b3"
    ink-a80: "#0b1120cc"
    white-a4: "#ffffff0a"
    white-a6: "#ffffff0f"
    white-a8: "#ffffff14"
    white-a10: "#ffffff1a"
    white-a12: "#ffffff1f"
    white-a16: "#ffffff29"
    white-a22: "#ffffff38"
    white-a70: "#ffffffb3"
    white-a82: "#ffffffd1"
    indigo-25: "#edf1ff"
    indigo-50: "#e5eaff"
    indigo-100: "#ccd7ff"
    indigo-200: "#afc1ff"
    indigo-300: "#96acff"
    indigo-600: "#405ad3"
    indigo-700: "#3450bb"
    indigo-800: "#30469e"
    indigo-900: "#293457"
    indigo-950: "#242e50"
    indigo-975: "#111a36"
    teal-25: "#def7ef"
    teal-200: "#6ce2bc"
    teal-700: "#087054"
    teal-950: "#123b32"
    amber-25: "#fff1d9"
    amber-200: "#ffc16f"
    amber-700: "#90500a"
    amber-950: "#422f17"
    red-25: "#ffeaed"
    red-200: "#ff9da8"
    red-700: "#b22840"
    red-950: "#48232d"
    violet-25: "#f2edff"
    violet-200: "#d2baff"
    violet-600: "#6650d6"
    violet-700: "#6441ac"
    violet-950: "#34274e"
    cyan-25: "#ddf4fb"
    cyan-200: "#89dbf4"
    cyan-700: "#13647f"
    cyan-950: "#193947"
    rose-25: "#fce8f3"
    rose-200: "#ffaed8"
    rose-500: "#ee4273"
    rose-700: "#9d2160"
    rose-950: "#49243b"
    sand-25: "#f7eddd"
    sand-200: "#efc898"
    sand-700: "#735033"
    sand-950: "#3e3024"
    gold-200: "#ecd092"
    silver-200: "#d6e0f2"
    bronze-200: "#e0a47e"
    graphite-900: "#141416"
    graphite-100: "#e4e4e7"
    graphite-a20: "#0b0d1633"
  light:
    surface-base: "{colors.scale.ink-25}"
    surface-panel: "{colors.scale.ink-50}"
    surface-raised: "{colors.scale.ink-0}"
    surface-muted: "{colors.scale.ink-a5}"
    surface-faint: "{colors.scale.ink-a3}"
    surface-inverse: "{colors.scale.ink-875}"
    content-primary: "{colors.scale.ink-900}"
    content-secondary: "{colors.scale.ink-600}"
    content-tertiary: "{colors.scale.ink-550}"
    content-placeholder: "{colors.scale.ink-550}"
    content-disabled: "{colors.scale.ink-400}"
    content-waiting: "{colors.scale.ink-150}"
    content-inverse: "{colors.scale.ink-0}"
    line: "{colors.scale.ink-a16}"
    line-subtle: "{colors.scale.ink-a9}"
    line-inverse: "{colors.scale.white-a22}"
    focus: "{colors.scale.indigo-600}"
    hover: "{colors.scale.ink-a5}"
    pressed: "{colors.scale.ink-a11}"
    hover-inverse: "{colors.scale.white-a8}"
    pressed-inverse: "{colors.scale.white-a12}"
    selected: "{colors.scale.indigo-50}"
    selected-content: "{colors.scale.indigo-800}"
    action: "{colors.scale.ink-875}"
    on-action: "{colors.scale.ink-0}"
    highlight: "{colors.scale.indigo-600}"
    on-highlight: "{colors.scale.ink-0}"
    overlay: "{colors.scale.ink-a28}"
    overlay-strong: "{colors.scale.ink-a61}"
    on-overlay: "{colors.scale.ink-0}"
    status-progress: "{colors.scale.indigo-700}"
    status-progress-subtle: "{colors.scale.indigo-25}"
    status-success: "{colors.scale.teal-700}"
    status-success-subtle: "{colors.scale.teal-25}"
    status-warning: "{colors.scale.amber-700}"
    status-warning-subtle: "{colors.scale.amber-25}"
    status-error: "{colors.scale.red-700}"
    status-error-subtle: "{colors.scale.red-25}"
    surface-terminal: "{colors.scale.graphite-900}"
    content-terminal: "{colors.scale.graphite-100}"
    content-terminal-muted: "{colors.scale.ink-300}"
    terminal-hover: "{colors.scale.ink-800}"
    surface-frame: "{colors.scale.ink-0}"
    canvas-selection: "{colors.scale.violet-600}"
    canvas-guide: "{colors.scale.rose-500}"
    badge-gold: "{colors.scale.gold-200}"
    badge-silver: "{colors.scale.silver-200}"
    badge-bronze: "{colors.scale.bronze-200}"
    surface-vibrancy: "{colors.scale.white-a16}"
    content-vibrancy: "{colors.scale.ink-a80}"
    content-vibrancy-muted: "{colors.scale.ink-a70}"
    tag-purple: "{colors.scale.violet-700}"
    tag-purple-surface: "{colors.scale.violet-25}"
    tag-blue: "{colors.scale.cyan-700}"
    tag-blue-surface: "{colors.scale.cyan-25}"
    tag-mint: "{colors.scale.teal-700}"
    tag-mint-surface: "{colors.scale.teal-25}"
    tag-pink: "{colors.scale.rose-700}"
    tag-pink-surface: "{colors.scale.rose-25}"
    tag-brown: "{colors.scale.sand-700}"
    tag-brown-surface: "{colors.scale.sand-25}"
    tag-orange: "{colors.scale.amber-700}"
    tag-orange-surface: "{colors.scale.amber-25}"
  dark:
    surface-base: "{colors.scale.ink-925}"
    surface-panel: "{colors.scale.ink-950}"
    surface-raised: "{colors.scale.ink-850}"
    surface-muted: "{colors.scale.white-a8}"
    surface-faint: "{colors.scale.white-a4}"
    surface-inverse: "{colors.scale.ink-50}"
    content-primary: "{colors.scale.ink-50}"
    content-secondary: "{colors.scale.ink-200}"
    content-tertiary: "{colors.scale.ink-300}"
    content-placeholder: "{colors.scale.ink-350}"
    content-disabled: "{colors.scale.ink-500}"
    content-waiting: "{colors.scale.ink-700}"
    content-inverse: "{colors.scale.ink-950}"
    line: "{colors.scale.white-a16}"
    line-subtle: "{colors.scale.white-a10}"
    line-inverse: "{colors.scale.ink-a16}"
    focus: "{colors.scale.indigo-300}"
    hover: "{colors.scale.white-a6}"
    pressed: "{colors.scale.white-a12}"
    hover-inverse: "{colors.scale.ink-a5}"
    pressed-inverse: "{colors.scale.ink-a11}"
    selected: "{colors.scale.indigo-900}"
    selected-content: "{colors.scale.indigo-100}"
    action: "{colors.scale.ink-50}"
    on-action: "{colors.scale.ink-950}"
    highlight: "{colors.scale.indigo-200}"
    on-highlight: "{colors.scale.indigo-975}"
    overlay: "{colors.scale.ink-a61}"
    overlay-strong: "{colors.scale.ink-a80}"
    on-overlay: "{colors.scale.ink-0}"
    status-progress: "{colors.scale.indigo-200}"
    status-progress-subtle: "{colors.scale.indigo-950}"
    status-success: "{colors.scale.teal-200}"
    status-success-subtle: "{colors.scale.teal-950}"
    status-warning: "{colors.scale.amber-200}"
    status-warning-subtle: "{colors.scale.amber-950}"
    status-error: "{colors.scale.red-200}"
    status-error-subtle: "{colors.scale.red-950}"
    surface-terminal: "{colors.scale.graphite-900}"
    content-terminal: "{colors.scale.graphite-100}"
    content-terminal-muted: "{colors.scale.ink-300}"
    terminal-hover: "{colors.scale.ink-800}"
    surface-frame: "{colors.scale.ink-0}"
    canvas-selection: "{colors.scale.violet-600}"
    canvas-guide: "{colors.scale.rose-500}"
    badge-gold: "{colors.scale.gold-200}"
    badge-silver: "{colors.scale.silver-200}"
    badge-bronze: "{colors.scale.bronze-200}"
    surface-vibrancy: "{colors.scale.graphite-a20}"
    content-vibrancy: "{colors.scale.white-a82}"
    content-vibrancy-muted: "{colors.scale.white-a70}"
    tag-purple: "{colors.scale.violet-200}"
    tag-purple-surface: "{colors.scale.violet-950}"
    tag-blue: "{colors.scale.cyan-200}"
    tag-blue-surface: "{colors.scale.cyan-950}"
    tag-mint: "{colors.scale.teal-200}"
    tag-mint-surface: "{colors.scale.teal-950}"
    tag-pink: "{colors.scale.rose-200}"
    tag-pink-surface: "{colors.scale.rose-950}"
    tag-brown: "{colors.scale.sand-200}"
    tag-brown-surface: "{colors.scale.sand-950}"
    tag-orange: "{colors.scale.amber-200}"
    tag-orange-surface: "{colors.scale.amber-950}"
typography:
  micro: { fontSize: 10px, lineHeight: 14px }
  meta: { fontSize: 11px, lineHeight: 16px }
  caption: { fontSize: 12px, lineHeight: 16px }
  ui: { fontSize: 13px, lineHeight: 18px }
  body: { fontSize: 14px, lineHeight: 20px }
  heading: { fontSize: 15px, lineHeight: 20px, fontWeight: 600 }
  lead: { fontSize: 17px, lineHeight: 24px, fontWeight: 600 }
  title: { fontSize: 22px, lineHeight: 28px, fontWeight: 600, letterSpacing: -0.02em }
  display: { fontSize: 24px, lineHeight: 32px, fontWeight: 500, letterSpacing: -0.015em }
  metric: { fontSize: 28px, lineHeight: 32px, fontWeight: 600, letterSpacing: -0.02em }
rounded:
  mark: 2px
  tiny: 4px
  compact: 6px
  control: 8px
  item: 10px
  card: 12px
  group: 14px
  panel: 16px
  dialog: 18px
  sheet: 20px
  composer: 24px
  pill: 999px
spacing:
  step-1: 2px
  step-2: 4px
  step-3: 6px
  step-4: 8px
  step-5: 10px
  step-6: 12px
  step-7: 14px
  step-8: 16px
  step-10: 20px
  step-12: 24px
  step-18: 36px
  step-24: 48px
  step-32: 64px
  step-48: 96px
  step-64: 128px
  control-xs: 24px
  control-sm: 28px
  control-md: 32px
  control-lg: 36px
  nav-row: 34px
  conversation: calc(100cqw - 2 * var(--spacing-step-12))
  icon-sm: 14px
  icon-md: 16px
  icon-lg: 18px
motion:
  feedback: { duration: 120ms, timingFunction: "ease-out" }
  toggle: { duration: 150ms, timingFunction: "ease-out" }
  disclose: { duration: 180ms, timingFunction: "ease-out" }
  pane: { duration: 220ms, timingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }
  meter: { duration: 320ms, timingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }
  loading: { duration: 1200ms, timingFunction: "ease-in-out" }
x-sololab:
  sources: [packages/ui/src, apps/desktop/src]
  componentDirs: [packages/ui/src/ui]
  gallery: apps/desktop/src/kitchen-sink
  externalVariables: [spacing, "radix-*", "shiki-*", "tw-*"]
  colorTolerance: { lightness: 0.02, chroma: 0.02, hue: 10, gray: 0.02 }
  fonts:
    sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Inter", "Noto Sans SC", sans-serif
    mono: '"SF Mono", ui-monospace, Menlo, Monaco, "JetBrains Mono", Consolas, monospace'
  layers:
    dropdown: 250
    drawer: 150
    modal: 200
    tooltip: 300
    toast: 400
  shadows:
    light:
      control: 0 1px 2px rgb(20 27 52 / 0.06), 0 1px 1px rgb(20 27 52 / 0.03)
      panel: 0 2px 5px -2px rgb(20 27 52 / 0.06), 0 6px 18px -6px rgb(20 27 52 / 0.08)
      floating: 0 2px 6px -2px rgb(20 27 52 / 0.12), 0 12px 32px -8px rgb(20 27 52 / 0.18)
      overlay: 0 4px 12px -4px rgb(20 27 52 / 0.12), 0 24px 72px -12px rgb(20 27 52 / 0.23)
    dark:
      control: inset 0 1px 0 rgb(255 255 255 / 0.04), 0 1px 2px rgb(0 0 0 / 0.24)
      panel: inset 0 1px 0 rgb(255 255 255 / 0.04), 0 6px 16px -4px rgb(0 0 0 / 0.24)
      floating: 0 2px 6px -2px rgb(0 0 0 / 0.32), 0 12px 36px -8px rgb(0 0 0 / 0.52)
      overlay: 0 4px 12px -4px rgb(0 0 0 / 0.32), 0 24px 80px -12px rgb(0 0 0 / 0.64)
  native:
    bgBase: surface-base
    bgElevated: surface-panel
    bgSubtle: surface-muted
    bgHover: hover
    bgPress: pressed
    bgRaised: surface-raised
    action: action
    textPrimary: content-primary
    textSecondary: content-secondary
    textTertiary: content-tertiary
    onAction: on-action
    borderDefault: line
    borderSubtle: line-subtle
    statusSuccess: status-success
    statusWarning: status-warning
    statusError: status-error
    codeBg: surface-muted
  nativeMetrics:
    fontMeta: text-meta
    fontCaption: text-caption
    fontUI: text-ui
    fontBody: text-body
    radiusControl: radius-control
    radiusPanel: radius-panel
    toggleDuration: transition-duration-toggle
    discloseDuration: transition-duration-disclose
    paneDuration: transition-duration-pane
  preview:
    - surface-base
    - surface-panel
    - surface-raised
    - content-primary
    - content-tertiary
    - line
    - highlight
    - selected
    - selected-content
  contrast:
    - { text: [content-primary, content-secondary, content-tertiary, content-placeholder, status-progress, status-success, status-warning, status-error], surfaces: [surface-base, surface-panel, surface-raised], minimum: 4.5 }
    - { text: [content-inverse], surfaces: [surface-inverse], minimum: 4.5 }
    - { text: [on-action], surfaces: [action], minimum: 4.5 }
    - { text: [on-highlight], surfaces: [highlight], minimum: 4.5 }
    - { text: [selected-content], surfaces: [selected], minimum: 4.5 }
    - { text: [badge-gold, badge-silver, badge-bronze], surfaces: [surface-terminal], minimum: 4.5 }
    - { text: [content-terminal], surfaces: [surface-terminal], minimum: 4.5 }
    - { text: [content-terminal-muted], surfaces: [surface-terminal], minimum: 4.5 }
    - { text: [on-overlay], surfaces: [canvas-selection], minimum: 4.5 }
    - { text: [status-progress], surfaces: [status-progress-subtle], minimum: 4.5 }
    - { text: [status-success], surfaces: [status-success-subtle], minimum: 4.5 }
    - { text: [status-warning], surfaces: [status-warning-subtle], minimum: 4.5 }
    - { text: [status-error], surfaces: [status-error-subtle], minimum: 4.5 }
    - { text: [tag-purple], surfaces: [tag-purple-surface], minimum: 4.5 }
    - { text: [tag-blue], surfaces: [tag-blue-surface], minimum: 4.5 }
    - { text: [tag-mint], surfaces: [tag-mint-surface], minimum: 4.5 }
    - { text: [tag-pink], surfaces: [tag-pink-surface], minimum: 4.5 }
    - { text: [tag-brown], surfaces: [tag-brown-surface], minimum: 4.5 }
    - { text: [tag-orange], surfaces: [tag-orange-surface], minimum: 4.5 }
  deprecated:
    oreo-bg-base: color-surface-base
    oreo-bg-elevated: color-surface-panel
    oreo-bg-surface: color-surface-raised
    oreo-bg-subtle: color-surface-muted
    oreo-bg-dismiss: color-surface-faint
    oreo-bg-inverse: color-surface-inverse
    oreo-text-primary: color-content-primary
    oreo-text-secondary: color-content-secondary
    oreo-text-tertiary: color-content-tertiary
    oreo-text-placeholder: color-content-placeholder
    oreo-text-disabled: color-content-disabled
    oreo-text-waiting: color-content-waiting
    oreo-text-on-inverse: color-content-inverse
    oreo-border-default: color-line
    oreo-border-subtle: color-line-subtle
    oreo-border-focus: color-focus
    oreo-border-inverse: color-line-inverse
    oreo-interaction-hover: color-hover
    oreo-interaction-press: color-pressed
    oreo-interaction-hover-inverse: color-hover-inverse
    oreo-interaction-press-inverse: color-pressed-inverse
    oreo-overlay-strong: color-overlay-strong
    oreo-overlay-subtle: color-overlay
    oreo-palette-white: color-surface-frame
    oreo-bg-press: color-pressed
    oreo-status-progress: color-status-progress
    oreo-status-progress-subtle: color-status-progress-subtle
    oreo-status-success: color-status-success
    oreo-status-success-subtle: color-status-success-subtle
    oreo-status-warning: color-status-warning
    oreo-status-warning-subtle: color-status-warning-subtle
    oreo-status-error: color-status-error
    oreo-status-error-subtle: color-status-error-subtle
    oreo-palette-purple-bg: color-tag-purple-surface
    oreo-palette-purple-text: color-tag-purple
    oreo-palette-blue-bg: color-tag-blue-surface
    oreo-palette-blue-text: color-tag-blue
    oreo-palette-mint-bg: color-tag-mint-surface
    oreo-palette-mint-text: color-tag-mint
    oreo-palette-orange-bg: color-tag-orange-surface
    oreo-palette-orange-text: color-tag-orange
    oreo-palette-pink-bg: color-tag-pink-surface
    oreo-palette-pink-text: color-tag-pink
    oreo-palette-brown-bg: color-tag-brown-surface
    oreo-palette-brown-text: color-tag-brown
    oreo-radius-tiny: radius-tiny
    oreo-radius-control: radius-control
    oreo-radius-card-sm: radius-card
    oreo-radius-card-md: radius-panel
    oreo-radius-card-lg: radius-sheet
    oreo-radius-container: radius-composer
    oreo-radius-capsule: radius-pill
    oreo-shadow-default: shadow-control
    oreo-shadow-active: shadow-panel
    oreo-shadow-floating: shadow-floating
    oreo-shadow-overlay: shadow-overlay
    oreo-space-1: spacing-step-1
    oreo-space-2: spacing-step-2
    oreo-space-3: spacing-step-3
    oreo-space-4: spacing-step-4
    oreo-space-5: spacing-step-5
    oreo-space-6: spacing-step-6
    oreo-space-7: spacing-step-7
    oreo-space-8: spacing-step-8
    oreo-space-10: spacing-step-10
    oreo-space-12: spacing-step-12
    oreo-space-18: spacing-step-18
    oreo-space-24: spacing-step-24
    oreo-space-32: spacing-step-32
    oreo-space-48: spacing-step-48
    oreo-space-64: spacing-step-64
    background: color-surface-base
    foreground: color-content-primary
    card: color-surface-raised
    card-foreground: color-content-primary
    popover: color-surface-raised
    popover-foreground: color-content-primary
    primary: color-action
    primary-foreground: color-on-action
    secondary: color-surface-panel
    secondary-foreground: color-content-primary
    muted: color-surface-panel
    muted-foreground: color-content-secondary
    accent: color-surface-muted
    accent-foreground: color-content-primary
    destructive: color-status-error
    destructive-foreground: color-on-action
    border: color-line-subtle
    input: color-line
    ring: color-focus
    font-ui-sans: font-sans
    font-ui-mono: font-mono
    radius: radius-control
    radius-md: radius-control
    color-background: color-surface-base
    color-foreground: color-content-primary
    color-card: color-surface-raised
    color-card-foreground: color-content-primary
    color-popover: color-surface-raised
    color-popover-foreground: color-content-primary
    color-primary: color-action
    color-primary-foreground: color-on-action
    color-secondary: color-surface-panel
    color-secondary-foreground: color-content-primary
    color-muted: color-surface-panel
    color-muted-foreground: color-content-secondary
    color-accent: color-surface-muted
    color-accent-foreground: color-content-primary
    color-destructive: color-status-error
    color-destructive-foreground: color-on-action
    color-border: color-line-subtle
    color-input: color-line
    color-ring: color-focus
    color-oreo-base: color-surface-base
    color-oreo-elevated: color-surface-panel
    color-oreo-surface: color-surface-raised
    color-oreo-subtle: color-surface-muted
    color-oreo-dismiss: color-surface-faint
    color-oreo-inverse: color-surface-inverse
    color-oreo-primary: color-content-primary
    color-oreo-secondary: color-content-secondary
    color-oreo-tertiary: color-content-tertiary
    color-oreo-placeholder: color-content-placeholder
    color-oreo-disabled: color-content-disabled
    color-oreo-waiting: color-content-waiting
    color-oreo-on-inverse: color-content-inverse
    color-oreo-border: color-line
    color-oreo-border-subtle: color-line-subtle
    color-oreo-border-focus: color-focus
    color-oreo-border-inverse: color-line-inverse
    color-oreo-hover: color-hover
    color-oreo-press: color-pressed
    color-palette-purple-bg: color-tag-purple-surface
    color-palette-purple-text: color-tag-purple
    color-palette-blue-bg: color-tag-blue-surface
    color-palette-blue-text: color-tag-blue
    color-palette-mint-bg: color-tag-mint-surface
    color-palette-mint-text: color-tag-mint
    color-palette-pink-bg: color-tag-pink-surface
    color-palette-pink-text: color-tag-pink
    color-palette-brown-bg: color-tag-brown-surface
    color-palette-brown-text: color-tag-brown
    color-palette-orange-bg: color-tag-orange-surface
    color-palette-orange-text: color-tag-orange
    radius-oreo-tiny: radius-tiny
    radius-oreo-control: radius-control
    radius-oreo-card-sm: radius-card
    radius-oreo-card-md: radius-panel
    radius-oreo-card-lg: radius-sheet
    radius-oreo-container: radius-composer
    radius-oreo-capsule: radius-pill
    shadow-oreo-default: shadow-control
    shadow-oreo-active: shadow-panel
    shadow-oreo-floating: shadow-floating
    shadow-oreo-overlay: shadow-overlay
    radius-sm: radius-tiny
    radius-lg: radius-card
    radius-xl: radius-panel
    color-status-info: color-status-progress
---

# SoloLab

## Overview
SoloLab 是 macOS 上的编程工作台。会话承担阅读，侧栏承担定位，检查器承载并排操作。墨灰主操作与靛蓝选择状态各有分工。
更改上方 YAML 后执行 `pnpm ds:theme`。生成的 CSS、类名合并配置和截图翻译窗、听写浮窗的原生样式共用这份定义。
`colors.scale` 只保存色阶。组件按用途引用相同的浅深色角色。旧 Oreo 和 shadcn 名称见 `x-sololab.deprecated`，映射值是去掉 `--` 的新变量名。

## Colors
文字使用 `text-*`，底色使用 `bg-*`，边界使用 `border-*`。常规文字和表意状态在对应背景上至少达到 4.5∶1。
- **surface-base**　主工作区底色，用于会话和设置页面。
- **surface-panel**　较低层级，用于侧栏、工具区和代码块。
- **surface-raised**　独立表面，用于卡片、输入框、菜单、弹窗和关闭状态的开关滑块。
- **surface-muted**　低强调填充，用于次按钮、分段底板和行内代码。
- **surface-faint**　轻微层次，用于折叠区和表格交替行。
- **surface-inverse**　反色浮层，用于工具提示和反色计数。
- **content-primary**　主要信息，用于标题、正文和已填写内容。
- **content-secondary**　说明文字，用于路径、解释和次要图标。
- **content-tertiary**　次要信息，用于时间、分组、辅助计数和待执行步骤。开关关闭时也用作轨道底色。
- **content-placeholder**　尚未填写时的输入提示，用于搜索和消息编辑器。
- **content-disabled**　不可操作状态，用于禁用项的文字和图标。
- **content-waiting**　等待占位，用于加载中的轮廓。
- **content-inverse**　反色表面上的文字，用于工具提示。
- **line**　控件边界，用于输入框和描边按钮。
- **line-subtle**　低强调分隔，用于列表行、侧栏和卡片。
- **line-inverse**　反色表面边缘，用于提示浮层。
- **focus**　焦点指示，用于键盘导航和编辑中的输入框。
- **hover**　悬停反馈，用于可操作行和工具按钮。
- **pressed**　按压反馈，用于鼠标按下及表格单元格选择。
- **hover-inverse**　反色悬停反馈，用于主操作内部。
- **pressed-inverse**　反色按压反馈，用于主操作内部。
- **selected**　持续选中底色，用于当前会话和设置导航。
- **selected-content**　持续选中的文字和图标，用于已选项。
- **action**　主操作填充，用于发送、添加和保存按钮。
- **on-action**　主操作前景，用于按钮标签和图标。
- **highlight**　强调填充，用于开关开启、录音和当前工具。
- **on-highlight**　强调色上的前景，用于已选工具的图标。
- **overlay**　窗口遮罩，用于模态对话框后的内容。
- **overlay-strong**　图像遮罩，用于附件放大和移除操作。
- **on-overlay**　遮罩前景，用于深色图片遮罩上的图标。
- **status-progress**　进行中，用于流式响应、运行状态和进度。
- **status-progress-subtle**　进度背景，用于运行标记和提示条。
- **status-success**　成功，用于已完成的执行、配额和新增行。
- **status-success-subtle**　成功背景，用于新增行和就绪标记。
- **status-warning**　需要留意，用于等待授权和配额偏低。
- **status-warning-subtle**　警示背景，用于待确认操作和提醒。
- **status-error**　错误和危险操作，用于失败提示、删除行和撤销更改。
- **status-error-subtle**　错误背景，用于出错提示和危险按钮。
- **surface-terminal**　固定深色工作面，用于终端模拟器和命令输出。
- **content-terminal**　终端前景，用于命令正文和光标。
- **content-terminal-muted**　终端辅助前景，用于路径、状态和工具。
- **terminal-hover**　终端内的悬停反馈，用于复制和清空操作。
- **surface-frame**　固定底板，用于独立 HTML 画板和图标衬底。
- **canvas-selection**　画板选区，用于轮廓和尺寸标签。
- **canvas-guide**　对齐辅助，用于拖动画板时的吸附线。
- **badge-gold**　金色订阅徽章，用于高阶套餐的名称和反光。
- **badge-silver**　银色订阅徽章，用于中阶套餐的名称和反光。
- **badge-bronze**　铜色订阅徽章，用于基础套餐的名称和反光。
- **surface-vibrancy**　系统半透明底色，用于 macOS 窗口侧栏。
- **content-vibrancy**　半透明前景，用于系统侧栏文字。
- **content-vibrancy-muted**　半透明辅助前景，用于系统侧栏元数据。
- **tag-purple**　紫色标签前景，用于对应 Badge 的文字与图标。
- **tag-purple-surface**　紫色标签衬底，与同一标签的前景配对。
- **tag-blue**　模型标签前景，用于对应 Badge 的文字与图标。
- **tag-blue-surface**　模型标签衬底，与同一标签的前景配对。
- **tag-mint**　就绪标签前景，用于对应 Badge 的文字与图标。
- **tag-mint-surface**　就绪标签衬底，与同一标签的前景配对。
- **tag-pink**　粉色标签前景，用于对应 Badge 的文字与图标。
- **tag-pink-surface**　粉色标签衬底，与同一标签的前景配对。
- **tag-brown**　棕色标签前景，用于对应 Badge 的文字与图标。
- **tag-brown-surface**　棕色标签衬底，与同一标签的前景配对。
- **tag-orange**　待配置标签前景，用于对应 Badge 的文字与图标。
- **tag-orange-surface**　待配置标签衬底，与同一标签的前景配对。

## Typography
- **sans**　系统字体显示中文和界面标签。常规 400、操作 500、标题 600、紧凑指标 700。
- **mono**　终端、代码、标识符和快捷键使用等宽字体。数值对齐使用 `tabular-nums`。
- **text-micro**　密集标记，用于调试级别和短徽章。
- **text-meta**　上下文信息，用于时间、文件大小和统计附注。
- **text-caption**　辅助文案，用于说明、快捷键和小号控件。
- **text-ui**　标准界面文字，用于导航、菜单、输入和按钮。
- **text-body**　阅读正文，用于消息、编辑区和问题选项。
- **text-heading**　局部标题，用于弹窗与权限确认。
- **text-lead**　重点数据，用于托盘汇总和套餐。
- **text-title**　页面标题，用于设置和用量统计。
- **text-display**　空态标题，用于新聊天的引导语。
- **text-metric**　核心指标，用于剩余配额。

## Layout
- **step**　按 2px 递增的精细间距。Tailwind 以 4px 为一单位，`gap-1.5` 为 6px。图标间隔 4–8px，行内边距 8–12px，面板留白 16–24px。
- **control-xs / sm / md / lg**　密集操作、工具栏、普通按钮和大号表单分别高 24、28、32、36px。
- **conversation**　会话列宽按滚动前的外层宽度计算，两侧各留 24px，保持消息与输入框对齐。
- **nav-row**　主导航行高 34px。侧栏支持调整宽度，标题栏保留 macOS 窗口控件与拖拽区域。
- **icon-sm / md / lg**　Lucide 操作图标采用 14、16、18px。相同操作复用图标，纯图标按钮提供可访问名称。

## Elevation & Depth
- **shadow-control**　小幅浮起的按钮和分段选项。
- **shadow-panel**　独立表面，例如输入区和用量摘要。
- **shadow-floating**　浮于内容的菜单和画布工具条。
- **shadow-overlay**　阻断背景交互的模态对话框。
- **layers**　从侧抽屉、模态框到菜单、工具提示和短通知依次抬高。菜单可从模态框内打开。

## Shapes
- **rounded-mark**　用于图表小格与浮层箭头。
- **rounded-tiny**　用于小图标、快捷键与行内代码。
- **rounded-compact**　用于紧凑工具按钮。
- **rounded-control**　用于通常大小的按钮和输入框。
- **rounded-item**　用于菜单项与分段选择底板。
- **rounded-card**　用于小卡片与浮动工具组。
- **rounded-group**　用于审批卡和快捷操作。
- **rounded-panel**　用于面板、菜单与提示条。
- **rounded-dialog**　用于模态对话框。
- **rounded-sheet**　用于大容器。
- **rounded-composer**　用于消息输入区。
- **rounded-pill**　用于胶囊、圆形按钮与进度条。

## Motion
遵循系统的减少动态效果和降低透明度选项。键盘焦点立即可见。开关和已选筛选项在悬停时仅强调边缘，选中底色保持不变。减少动效时保留状态和进度说明。
- **feedback**　用于悬停、焦点和按压反馈。
- **toggle**　用于分段切换、菜单与淡出。
- **disclose**　用于展开详情和弹窗入场。
- **pane**　用于侧栏和窗口内容平移。
- **meter**　用于用量与进度条的数值变化。
- **loading**　用于流式指示与等待占位。

## Voice & Content Strategy
用具体动词写操作，错误信息说明失败的动作和下一步。保留 CLI、ACP、Token 和提供方的正式名称。状态同时提供文字或图标。

## Components
开发环境访问 `/kitchen-sink` 查看各角色和组件。以展示页中的真实控件检查所有主题及窄窗，新增控件须有可操作的示例。
共享控件位于 `packages/ui/src/ui`。各模块旁的 `*.meta.ts` 记录主组件和复合部件、示例、替代关系及可调整范围。
调用方的 `className`、`style` 只调整外边距、宽度和弹性布局。控件外观由 `variant`、`size`、`fieldSize` 和状态属性决定。定位、内边距、分隔和背景放到外层容器。
`packages/ui/src/ai-elements`、`packages/ui/src/components` 和 `apps/desktop/src` 组合这些控件。业务数据、存储与宿主能力由调用方管理。
- **操作**　Button 执行动作，Chip 切换筛选，NavigationItem 切换侧栏位置，ActionMenu 显示操作列表。
- **输入**　Input 输入单行内容，SearchField 过滤列表，Textarea 编辑多行内容，Switch 切换独立开关。
- **选择**　SegmentedControl 展示互斥设置，NativeSelect 使用系统列表，Select 支持富内容，Tabs 切换面板。
- **设置**　SettingsGroup 包含 SettingRow，用 htmlFor 关联标签和表单控件。
- **反馈**　Badge 标识状态，Alert 说明异常，Progress 展示进度，Sparkline 浏览连续数据，Dialog 承载需要回应的任务。
