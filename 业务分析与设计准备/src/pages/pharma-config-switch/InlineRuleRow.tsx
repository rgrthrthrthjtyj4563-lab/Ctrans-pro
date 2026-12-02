/**
 * 行内即时编辑规则行（现代化组件升级版）：
 * - 数字输入统一替换为 ModernNumberStepper 一体化数字步进器
 * - 超限处理原生 <select> 统一替换为 ModernRichSelect 富语义自定义下拉组件
 * - 「不限」复选框升级为 ModernToggleSwitch 现代胶囊开关
 */
import { RotateCcw } from "lucide-react"
import { isCountRule, numberOf, type SwitchRule } from "../../data/pharmaSwitchRules"
import {
  ModernNumberStepper,
  ModernRichSelect,
  ModernToggleSwitch,
  type RichSelectOption,
} from "./ModernSwitchControls"

type Handling = "禁止提交" | "转人工审核" | "允许提交但不计费"

const HANDLING_OPTIONS: RichSelectOption[] = [
  {
    value: "禁止提交",
    label: "超限禁止提交",
    subtitle: "阻断提交，不进入审核与计费",
    tone: "danger",
  },
  {
    value: "转人工审核",
    label: "超限转人工审核",
    subtitle: "允许提交，进入人工复核队列",
    tone: "info",
  },
  {
    value: "允许提交但不计费",
    label: "超限允许但不计费",
    subtitle: "保留记录但超限部分不计费",
    tone: "brand",
  },
]

interface Props {
  base: SwitchRule
  active: SwitchRule
  current: SwitchRule
  changed: boolean
  readOnly: boolean
  highlighted?: boolean
  onChange: (next: SwitchRule) => void
  onReset: () => void
}

function unitOf(base: SwitchRule): string {
  if (base.value.includes("字")) return "字"
  if (base.value.includes("分钟")) return "分钟"
  if (base.value.includes("米")) return "米"
  if (base.value.includes("天")) return "天"
  if (base.value.includes("日")) return "日"
  if (base.value.includes("月")) return "个月"
  if (base.value.includes("份")) return "份"
  if (base.name.includes("照片")) return "张"
  return "次"
}

export function InlineRuleRow({
  base,
  active,
  current,
  changed,
  readOnly,
  highlighted,
  onChange,
  onReset,
}: Props) {
  const count = isCountRule(base)
  const material = /照片|拜访反馈/.test(base.name) || /^(必填|选填)$/.test(base.value)
  const method = base.name === "可用拜访方式"
  const toggle = /^(开启|关闭)$/.test(base.value)
  const photo = base.name.includes("照片")
  const unit = unitOf(base)

  const unlimited = current.value.includes("不限")
  const numVal =
    Number.isFinite(numberOf(current.value)) && numberOf(current.value) > 0
      ? numberOf(current.value)
      : Number.isFinite(numberOf(base.value)) && numberOf(base.value) > 0
        ? numberOf(base.value)
        : 1

  const materialChoice = current.value.startsWith("必填")
    ? "必填"
    : current.value === "选填"
      ? "选填"
      : "不启用"

  const handling: Handling = current.result.includes("不计费")
    ? "允许提交但不计费"
    : current.result.includes("人工")
      ? "转人工审核"
      : "禁止提交"

  const maxDay = base.name === "本月业务填报截止" ? 28 : 999

  const emitCount = (nextUnlimited: boolean, nextNum: number, nextHandling: Handling) => {
    const safeN = Math.max(1, Math.min(maxDay, Math.floor(nextNum) || 1))
    const value = nextUnlimited
      ? "不限制"
      : base.value.includes("不限")
        ? `最多${safeN}${unit}`
        : base.value.replace(/\d+/, String(safeN))
    const result = nextUnlimited ? "不触发次数限制" : `超限${nextHandling}`
    onChange({ ...base, value, result })
  }

  const emitMaterial = (nextChoice: string, nextNum: number) => {
    const safeN = Math.max(1, Math.floor(nextNum) || 1)
    const value =
      nextChoice !== "必填"
        ? nextChoice
        : photo
          ? `必填${base.value.includes("各") ? "各" : ""}${safeN}张`
          : base.name === "拜访反馈"
            ? `必填 · 至少${safeN}字`
            : "必填"
    const result =
      nextChoice === "必填"
        ? "不满足禁止提交"
        : nextChoice === "选填"
          ? "不影响提交"
          : "隐藏填写入口"
    onChange({ ...base, value, result })
  }

  const emitNumberOnly = (nextNum: number) => {
    const safeN = Math.max(1, Math.min(maxDay, Math.floor(nextNum) || 1))
    const value = base.value.replace(/\d+/, String(safeN))
    onChange({ ...base, value, result: current.result })
  }

  const emitToggle = (nextVal: "开启" | "关闭") => {
    const result = nextVal === "关闭" ? "报告中脱敏" : "报告中实名展示"
    onChange({ ...base, value: nextVal, result })
  }

  const emitMethod = (nextVal: string) => {
    onChange({ ...base, value: nextVal, result: base.result })
  }

  const durationPresets = base.name === "最短拜访时长" ? [10, 15, 30] : undefined

  return (
    <div
      id={`switch-row-${base.name}`}
      className={`pcs-inline-row${changed ? " is-dirty" : ""}${highlighted ? " is-hit" : ""}`}
    >
      <div className="pcs-inline-meta">
        <div className="pcs-inline-title">
          <span>{base.name}</span>
          {changed && <span className="pcs-dirty-pill">待发布</span>}
        </div>
        <div className="pcs-inline-desc">
          <span>{current.result}</span>
          {changed && (
            <span className="pcs-diff-origin">
              生效值：{active.value}
              {active.result !== current.result ? `（${active.result}）` : ""}
              {" → "}草稿：{current.value}
            </span>
          )}
        </div>
      </div>

      <div className="pcs-inline-controls">
        {method && (
          <div className="pcs-segmented" role="group" aria-label={base.name}>
            {["上门、网络", "上门", "网络"].map((opt) => (
              <button
                key={opt}
                type="button"
                className={current.value === opt ? "active" : ""}
                disabled={readOnly}
                onClick={() => emitMethod(opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        )}

        {toggle && (
          <ModernToggleSwitch
            checked={current.value === "开启"}
            label={current.value === "开启" ? "已开启" : "已关闭"}
            disabled={readOnly}
            ariaLabel={base.name}
            onChange={(on) => emitToggle(on ? "开启" : "关闭")}
          />
        )}

        {material && (
          <>
            <div className="pcs-segmented" role="group" aria-label={base.name}>
              {["必填", "选填", "不启用"].map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={materialChoice === opt ? "active" : ""}
                  disabled={readOnly}
                  onClick={() => emitMaterial(opt, numVal)}
                >
                  {opt}
                </button>
              ))}
            </div>
            {materialChoice === "必填" && (photo || base.name === "拜访反馈") && (
              <ModernNumberStepper
                value={numVal}
                min={1}
                max={photo ? 20 : 500}
                step={base.name === "拜访反馈" ? 10 : 1}
                unit={photo ? "张" : "字"}
                disabled={readOnly}
                ariaLabel={`${base.name}数量`}
                onChange={(nextN) => emitMaterial("必填", nextN)}
              />
            )}
          </>
        )}

        {count && (
          <>
            <ModernToggleSwitch
              checked={unlimited}
              label="不限"
              disabled={readOnly}
              ariaLabel={`${base.name}不限开关`}
              onChange={(nextUnl) => emitCount(nextUnl, numVal, handling)}
            />
            {!unlimited && (
              <>
                <ModernNumberStepper
                  value={numVal}
                  min={1}
                  max={999}
                  unit={unit}
                  disabled={readOnly}
                  ariaLabel={`${base.name}上限`}
                  onChange={(nextN) => emitCount(false, nextN, handling)}
                />
                <ModernRichSelect
                  value={handling}
                  menuTitle="选择超限后处理逻辑"
                  options={HANDLING_OPTIONS}
                  disabled={readOnly}
                  ariaLabel={`${base.name}超限处理`}
                  minWidth={168}
                  onChange={(nextH) => emitCount(false, numVal, nextH as Handling)}
                />
              </>
            )}
          </>
        )}

        {!method && !toggle && !material && !count && (
          <ModernNumberStepper
            value={numVal}
            min={1}
            max={maxDay}
            prefix={
              base.name === "本月业务填报截止"
                ? "次月"
                : base.name === "补录范围"
                  ? "近"
                  : undefined
            }
            presets={durationPresets}
            presetSuffix="m"
            unit={unit}
            disabled={readOnly}
            ariaLabel={base.name}
            onChange={emitNumberOnly}
          />
        )}

        {changed && !readOnly && (
          <button
            type="button"
            className="pcs-reset-btn"
            title="撤销本项草稿修改"
            aria-label={`撤销${base.name}修改`}
            onClick={onReset}
          >
            <RotateCcw size={13} />
          </button>
        )}
      </div>
    </div>
  )
}
