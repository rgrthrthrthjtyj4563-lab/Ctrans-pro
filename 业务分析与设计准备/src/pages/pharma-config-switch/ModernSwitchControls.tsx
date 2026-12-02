/**
 * 药厂配置开关 · Stitch 像素级现代化控件集合：
 * - ModernToggleSwitch：支持「主开关大滑块 (primary, 44x24)」与「内嵌白框不限胶囊 (pill, 28x16)」两种规格
 * - ModernNumberStepper：白框圆角步进器（- [数值 单位] +）+ 快捷时长预设胶囊（10m / 15m / 30m）
 * - ModernRichSelect：基于 AnchoredPopover 的富语义自定义下拉（#176B5B 聚焦边框 + 浅绿高亮项 + 对勾）
 * - ModernMultiTagSelect：内嵌灰底圆角框包裹深绿标签芯片 + 虚线「+ 选择类型」按钮
 */
import { useEffect, useId, useRef, useState } from "react"
import { Check, ChevronDown, Minus, Plus, X } from "lucide-react"
import { AnchoredPopover } from "../../components/AnchoredPopover"

export type SelectTone = "brand" | "danger" | "warning" | "info" | "neutral"

export interface RichSelectOption {
  value: string
  label: string
  subtitle?: string
  tone?: SelectTone
}

/** 现代胶囊开关：variant="pill" 用于带白框的「不限」小开关；variant="primary" 用于行尾大号主开关 */
export function ModernToggleSwitch({
  checked,
  label,
  variant = "primary",
  disabled,
  ariaLabel,
  onChange,
}: {
  checked: boolean
  label?: string
  variant?: "primary" | "pill"
  disabled?: boolean
  ariaLabel: string
  onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <label
      className={`pcs-modern-switch is-${variant}${disabled ? " is-disabled" : ""}`}
      htmlFor={id}
    >
      {label && <span className="pcs-modern-switch-label">{label}</span>}
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="pcs-visually-hidden"
        checked={checked}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className={`pcs-modern-switch-track${checked ? " is-on" : ""}`} aria-hidden="true">
        <span className="pcs-modern-switch-thumb" />
      </span>
    </label>
  )
}

/** 一体化数字步进器（对齐 Stitch `- 2 次 +` / `- 15 分钟 +`） */
export function ModernNumberStepper({
  value,
  min = 1,
  max = 999,
  step = 1,
  unit,
  prefix,
  presets,
  presetSuffix,
  dirtyHighlight,
  disabled,
  ariaLabel,
  onChange,
}: {
  value: number
  min?: number
  max?: number
  step?: number
  unit: string
  prefix?: string
  presets?: number[]
  presetSuffix?: string
  dirtyHighlight?: boolean
  disabled?: boolean
  ariaLabel: string
  onChange: (next: number) => void
}) {
  const [draft, setDraft] = useState(String(value))

  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)))

  const commitDraft = () => {
    const parsed = Number(draft.trim())
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const next = clamp(parsed)
    setDraft(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <div className="pcs-stepper-group">
      {presets && presets.length > 0 && (
        <div className="pcs-preset-pills" role="group" aria-label={`${ariaLabel}快捷预设`}>
          {presets.map((p) => {
            const active = value === p
            return (
              <button
                key={p}
                type="button"
                disabled={disabled}
                className={`pcs-preset-pill${active ? " is-active" : ""}`}
                onClick={() => onChange(p)}
              >
                {p}
                {presetSuffix ?? "m"}
              </button>
            )
          })}
        </div>
      )}

      <div className={`pcs-stepper${dirtyHighlight ? " is-dirty-border" : ""}${disabled ? " is-disabled" : ""}`}>
        <button
          type="button"
          className="pcs-stepper-btn"
          disabled={disabled || value <= min}
          aria-label={`减少${ariaLabel}`}
          onClick={() => onChange(clamp(value - step))}
        >
          <Minus size={13} />
        </button>

        <div className="pcs-stepper-center">
          {prefix && <span className="pcs-stepper-prefix">{prefix}</span>}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            disabled={disabled}
            value={draft}
            aria-label={ariaLabel}
            onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === "Enter") {
                e.preventDefault()
                commitDraft()
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                onChange(clamp(value + step))
              } else if (e.key === "ArrowDown") {
                e.preventDefault()
                onChange(clamp(value - step))
              }
            }}
          />
          <span className="pcs-stepper-unit">{unit}</span>
        </div>

        <button
          type="button"
          className="pcs-stepper-btn"
          disabled={disabled || value >= max}
          aria-label={`增加${ariaLabel}`}
          onClick={() => onChange(clamp(value + step))}
        >
          <Plus size={13} />
        </button>
      </div>
    </div>
  )
}

/** 富语义自定义下拉菜单（对齐 Stitch 展开态白底圆角卡片 + 浅绿高亮选项） */
export function ModernRichSelect({
  value,
  options,
  menuTitle,
  dirtyHighlight,
  disabled,
  ariaLabel,
  minWidth = 175,
  onChange,
}: {
  value: string
  options: RichSelectOption[]
  menuTitle?: string
  dirtyHighlight?: boolean
  disabled?: boolean
  ariaLabel: string
  minWidth?: number
  onChange: (nextValue: string) => void
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const selected = options.find((o) => o.value === value) ?? options[0]
  const tone = selected?.tone ?? "brand"

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        style={{ minWidth }}
        className={`pcs-rich-select-trigger${open ? " is-open" : ""}${dirtyHighlight ? " is-dirty-border" : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`pcs-tone-dot is-${tone}`} aria-hidden="true" />
        <span className="pcs-rich-select-label">{selected?.label ?? value}</span>
        <ChevronDown size={14} className="pcs-rich-select-chevron" aria-hidden="true" />
      </button>

      {open && !disabled && (
        <AnchoredPopover anchorRef={triggerRef} onClose={() => setOpen(false)} maxHeight={320}>
          <div className="pcs-rich-select-menu" role="listbox" aria-label={ariaLabel}>
            {menuTitle && <div className="pcs-rich-select-head">{menuTitle}</div>}
            {options.map((opt) => {
              const isSelected = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`pcs-rich-option${isSelected ? " is-selected" : ""}`}
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                >
                  <span className="pcs-rich-option-body">
                    <span className="pcs-rich-option-title">{opt.label}</span>
                    {opt.subtitle && <span className="pcs-rich-option-sub">{opt.subtitle}</span>}
                  </span>
                  {isSelected && <Check size={15} className="pcs-rich-option-check" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </AnchoredPopover>
      )}
    </>
  )
}

/** 现代化多选标签框（对齐 Stitch 灰底内嵌容器 + 深绿标签芯片 + 虚线选择类型按钮） */
export function ModernMultiTagSelect({
  selected,
  options,
  placeholder = "选择类型",
  disabled,
  ariaLabel,
  onChange,
}: {
  selected: string[]
  options: readonly string[]
  placeholder?: string
  disabled?: boolean
  ariaLabel: string
  onChange: (next: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const toggleItem = (item: string) => {
    if (selected.includes(item)) {
      if (selected.length <= 1) return
      onChange(selected.filter((x) => x !== item))
    } else {
      onChange([...selected, item])
    }
  }

  return (
    <div className="pcs-multi-tag-box">
      {selected.map((item) => (
        <span key={item} className="pcs-tag-chip">
          <span>{item}</span>
          {!disabled && selected.length > 1 && (
            <button
              type="button"
              className="pcs-tag-chip-remove"
              aria-label={`移除${item}`}
              onClick={() => toggleItem(item)}
            >
              <X size={11} />
            </button>
          )}
        </span>
      ))}

      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`pcs-tag-add-btn${open ? " is-open" : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Plus size={12} aria-hidden="true" />
        <span>{placeholder}</span>
      </button>

      {open && !disabled && (
        <AnchoredPopover anchorRef={triggerRef} onClose={() => setOpen(false)} maxHeight={280}>
          <div className="pcs-rich-select-menu" role="listbox" aria-multiselectable="true" aria-label={ariaLabel}>
            <div className="pcs-rich-select-head">勾选需触发备案校验的拜访类型（至少保留 1 项）</div>
            {options.map((opt) => {
              const checked = selected.includes(opt)
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  className={`pcs-rich-option${checked ? " is-selected" : ""}`}
                  onClick={() => toggleItem(opt)}
                >
                  <span className={`pcs-check-box${checked ? " is-checked" : ""}`} aria-hidden="true">
                    {checked && <Check size={11} />}
                  </span>
                  <span className="pcs-rich-option-body">
                    <span className="pcs-rich-option-title">{opt}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </AnchoredPopover>
      )}
    </div>
  )
}
