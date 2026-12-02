import { reconStatusDisplay, taskStatusDisplay } from "../../constants"
import type {
  NavFocus,
  NavigateFn,
  Role,
  Task,
  WorkloadAssign,
} from "../../types"
import type { ToastMessage } from "../../components/Toast"

export interface Props {
  addToast: (msg: Omit<ToastMessage, "id">) => void
  currentRole?: Role
  navFocus?: NavFocus
  navigate: NavigateFn
}

export const PAGE_SIZE = 10
export const inputStyle: React.CSSProperties = {
  width: "100%",
  height: 36,
  padding: "0 10px",
  fontSize: "var(--fs-13)",
  border: "1px solid var(--color-border)",
  borderRadius: 6,
  outline: "none",
  fontFamily: "inherit",
}
export const th: React.CSSProperties = {
  padding: "10px 12px",
  textAlign: "left",
  fontSize: "var(--fs-12)",
  fontWeight: 600,
  color: "#9CA3AF",
  background: "#F9FAFB",
  borderBottom: "1px solid var(--color-border)",
  whiteSpace: "nowrap",
}
export const td: React.CSSProperties = {
  padding: "12px",
  fontSize: "var(--fs-13)",
  color: "var(--color-text-1)",
  borderBottom: "1px solid #F3F4F6",
  verticalAlign: "top",
}

export type DetailTab = "plan" | "exec" | "settle" | "log" | "report"

export type PersonalAllocationRow = Pick<WorkloadAssign, "id" | "specialist" | "itemName" | "workload" | "progress"> & {
  category?: string
  amount?: number
  done?: number
  completedAt?: string
  /** 演示兜底行可缺省；真实任务量行必有 */
  variety?: string
  region?: string
  /** A11 接手留痕：原经办人 / 操作人 / 时间 */
  takenOverFrom?: string
  takenOverBy?: string
  takenOverAt?: string
}

export const MAIN_STATUS_COLOR: Record<string, "warning" | "brand" | "danger" | "success" | "default"> =
  {
    待服务提供方确认: "warning",
    执行中: "brand",
    待药厂处理: "danger",
    已结算: "success",
    已撤销: "default",
  }

// 列表任务状态页签（原型：prototypes/task-execution-status-tabs.html 方案 A）：
// 替代筛选栏中的任务状态下拉；计数徽标与表格共用同一过滤口径
export const STATUS_TABS: {
  value: string
  label: string
  tone: "brand" | "warning" | "success" | "neutral"
}[] = [
  { value: "", label: "全部任务", tone: "brand" },
  { value: "待确认", label: "待确认", tone: "warning" },
  { value: "执行中", label: "执行中", tone: "brand" },
  { value: "已结算", label: "已结算", tone: "success" },
  { value: "已撤销", label: "已撤销", tone: "neutral" },
]

// 页签语义色：走全局 token，色彩主题切换不漂移；「已撤销」中性灰无对应 token
export const STATUS_TAB_TONE: Record<
  "brand" | "warning" | "success" | "neutral",
  { fg: string; bg: string }
> = {
  brand: { fg: "var(--color-brand)", bg: "var(--color-brand-subtle)" },
  warning: { fg: "var(--color-warning-fg)", bg: "var(--color-warning-bg)" },
  success: { fg: "var(--color-success-fg)", bg: "var(--color-success-bg)" },
  neutral: { fg: "#475467", bg: "#F2F4F7" },
}

// 任务状态 / 对账状态的列展示口径抽到 constants（taskStatusDisplay /
// reconStatusDisplay），与工作台任务交付概览共用同一份实现。

/** 待审核报告数：行内动态提示与页签角标共用同一口径 */
export function pendingReportCount(task: Task): number {
  return task.reports.filter((r) => r.status === "待审核").length
}

export function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label style={{ display: "block" }}>
      <div
        style={{
          fontSize: "var(--fs-12)",
          color: "#667085",
          marginBottom: 6,
          fontWeight: 500,
        }}
      >
        {label}
      </div>
      {children}
    </label>
  )
}

// ─── 创建任务：对齐现网表单（任务名称自动 + 服务地区单选 + 三张服务表混合填写） ───

export interface PriceRow {
  category: string
  name: string
  unitPrice: number
  unit: string
}

export function ChipSelect({
  options,
  value,
  onChange,
  placeholder,
  labelOf,
}: {
  options: string[]
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
  /** 选项文字（品种统一显示名）；值仍是 options 里的名称 */
  labelOf?: (v: string) => string
}) {
  const text = (v: string) => labelOf?.(v) ?? v
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.length === 0 ? (
        <span style={{ fontSize: "var(--fs-12)", color: "#9CA3AF" }}>
          {placeholder || "无可选项"}
        </span>
      ) : (
        options.map((opt) => {
          const on = value.includes(opt)
          return (
            <button
              key={opt}
              type="button"
              title={opt === text(opt) ? undefined : opt}
              onClick={() =>
                onChange(on ? value.filter((x) => x !== opt) : [...value, opt])
              }
              style={{
                padding: "4px 10px",
                borderRadius: 16,
                fontSize: "var(--fs-12)",
                cursor: "pointer",
                border: on
                  ? "1px solid var(--color-brand)"
                  : "1px solid var(--color-border)",
                background: on ? "var(--color-brand-subtle)" : "#fff",
                color: on ? "var(--color-brand)" : "#344054",
              }}
            >
              {text(opt)}
            </button>
          )
        })
      )}
    </div>
  )
}

/**
 * 结算明细行「调价浮动」徽标：差额 + 百分比，调增红 / 调减绿 / 持平灰。
 * 颜色不是唯一信息载体：文字始终带 +/−/持平。
 */
export function SettleDeltaBadge({
  applied,
  actual,
}: {
  applied: number
  actual: number
}) {
  const diff = actual - applied
  const style: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    padding: "1px 6px",
    borderRadius: 4,
    fontSize: "var(--fs-12)",
    fontFamily: "var(--font-mono)",
    whiteSpace: "nowrap",
  }
  if (diff === 0 || applied <= 0)
    return (
      <span style={{ ...style, background: "#F1F5F9", color: "#64748B" }}>
        持平
      </span>
    )
  const pct = Math.round((Math.abs(diff) / applied) * 100)
  const up = diff > 0
  return (
    <span
      style={{
        ...style,
        background: up ? "var(--color-danger-bg)" : "var(--color-success-bg)",
        color: up ? "var(--color-danger-fg)" : "var(--color-success-fg)",
      }}
    >
      {up ? "+" : "−"}
      {Math.abs(diff).toLocaleString("zh-CN")}（{up ? "+" : "−"}
      {pct}%）
    </span>
  )
}

/** 结算明细统一列头：确认弹窗与结算回执共用，保证「预览 → 确认 → 回执」一张脸 */
export const SETTLE_LINE_HEADINGS = [
  "#",
  "推广品种",
  "服务类别",
  "服务项目",
  "申请金额",
  "实际结算金额",
  "调价浮动",
  "调整原因及说明",
] as const

/** 单行金额区间（该行申请金额的 50%—150%，四舍五入取整） */
export function settleLineRange(serviceAmount: number): { min: number; max: number } {
  return {
    min: Math.round(serviceAmount * 0.5),
    max: Math.round(serviceAmount * 1.5),
  }
}

export function Section({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <section
      style={{
        border: "1px solid var(--color-border)",
        borderRadius: 8,
        padding: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <div
          style={{
            fontSize: "var(--fs-13)",
            fontWeight: 650,
            color: "var(--color-text-1)",
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div style={{ fontSize: "var(--fs-12)", color: "#667085" }}>
            {subtitle}
          </div>
        )}
      </div>
      {children}
    </section>
  )
}

export function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div
        style={{ fontSize: "var(--fs-12)", color: "#9CA3AF", marginBottom: 4 }}
      >
        {label}
      </div>
      <div style={{ fontSize: "var(--fs-13)", color: "var(--color-text-1)" }}>
        {value}
      </div>
    </div>
  )
}

export function Banner({
  color,
  children,
}: {
  color: "danger" | "warning" | "info"
  children: React.ReactNode
}) {
  const map = {
    danger: { bg: "#FEECEC", bd: "#FECACA", fg: "#C73A3A" },
    warning: { bg: "#FEF3E2", bd: "#FDE68A", fg: "#C77A16" },
    info: { bg: "#EBF2FE", bd: "#BFDBFE", fg: "#2F6BCE" },
  }[color]
  return (
    <div
      style={{
        padding: "10px 12px",
        background: map.bg,
        border: `1px solid ${map.bd}`,
        borderRadius: 6,
        fontSize: "var(--fs-13)",
        color: map.fg,
        marginBottom: 8,
      }}
    >
      {children}
    </div>
  )
}

export function patch<T>(list: T[], idx: number, part: Partial<T>): T[] {
  return list.map((item, i) => (i === idx ? { ...item, ...part } : item))
}
