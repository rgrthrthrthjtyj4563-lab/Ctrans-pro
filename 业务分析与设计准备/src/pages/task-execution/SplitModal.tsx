import { useEffect, useState } from "react"
import { Button } from "../../components/Button"
import { Tag } from "../../components/StatusTag"
import { Modal } from "../../components/Modal"
import { formatCNY } from "../../context/TaskDataContext"
import { workGroupMembers, SERVICE_DAILY_CAPACITY } from "../../data/mockData"
import { useProductNames } from "../../hooks/useProductNames"
import type { ServiceItem, Task, WorkgroupSplit } from "../../types"
import type { ToastMessage } from "../../components/Toast"
import { Banner, ChipSelect, inputStyle, td, th } from "./shared"

type GroupDraft = {
  workGroup: string
  varieties: string[]
  regions: string[]
  qty: Record<string, number>
  /** 组总金额输入值（用于反推次数） */ target?: string
  /** 折算说明（灰色小字提示） */ note?: string
}

function daysOfPeriod(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`).getTime()
  const e = new Date(`${end}T00:00:00`).getTime()
  const d = Math.round((e - s) / 86400000) + 1
  return Number.isFinite(d) && d > 0 ? d : 1
}

/** 日均速率整量化：≥1 向上取整为「N 单位/天」；<1 表述为「每 N 日 1 单位」，不出现小数 */
function fmtRate(n: number, unit: string, suffix = "/天"): string {
  if (!Number.isFinite(n) || n <= 0) return "—"
  if (n >= 1) return `${Math.ceil(n)} ${unit}${suffix}`
  return `每 ${Math.ceil(1 / n)} 日 1 ${unit}`
}

/** 人力数：保留 1 位小数，整数不带小数；不足 0.1 人按「＜0.1 人」显示 */
function fmtPersons(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "—"
  const r = Math.round(n * 10) / 10
  if (r === 0) return "＜0.1 人"
  return Number.isInteger(r) ? `${r} 人` : `${r.toFixed(1)} 人`
}

/** 工作量测算：把分配的业务次数按推广时段折算成「需要多少名专员」，与组内实际人数对比给出人力饱和度（专员形态按单人测算） */
function WorkloadForecast({
  task,
  group,
  days,
  memberCount,
  memberText,
}: {
  task: Task
  group: GroupDraft
  days: number
  memberCount?: number
  memberText?: string
}) {
  const members = memberCount ?? workGroupMembers[group.workGroup] ?? 0
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  const rows = task.serviceItems
    .filter(
      (i) =>
        group.varieties.includes(i.variety) && group.regions.includes(i.region),
    )
    .filter((i) => (Number(group.qty[i.id]) || 0) > 0)
    .map((i) => {
      const qty = Number(group.qty[i.id]) || 0
      const daily = qty / days
      const base = SERVICE_DAILY_CAPACITY[i.name]
      const need = base ? daily / base : null
      return { item: i, qty, daily, base, need }
    })
  if (rows.length === 0) {
    return (
      <div
        style={{
          marginTop: 10,
          padding: "10px 12px",
          borderRadius: 6,
          background: "#F9FAFB",
          fontSize: "var(--fs-12)",
          color: "#98A2B3",
        }}
      >
        分配业务次数后显示工作量测算。
      </div>
    )
  }
  const needTotal = rows.reduce((s, r) => s + (r.need ?? 0), 0)
  const missingBase = rows.some((r) => !r.base)
  const saturation = members > 0 ? needTotal / members : 0
  const pct = Math.round(saturation * 100)
  const level = saturation >= 1 ? "over" : saturation >= 0.6 ? "ok" : "low"
  const levelMeta = {
    over: { color: "#C73A3A", bg: "#FEECEC" },
    ok: { color: "#1F7A4D", bg: "#EDF9F3" },
    low: { color: "#B45309", bg: "#FEF6E7" },
  }[level]
  return (
    <div
      style={{
        marginTop: 10,
        border: "1px solid var(--color-border)",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "9px 12px",
          background: "#F9FAFB",
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          fontSize: "var(--fs-12)",
          color: "#475467",
        }}
      >
        <strong style={{ color: "var(--color-text-1)" }}>工作量测算</strong>
        <span>
          推广时段 {days} 天（按整段自然日折算） ·{" "}
          {memberText ?? `${group.workGroup} ${members} 名专员`}
        </span>
      </div>
      <div style={{ padding: "10px 12px", background: levelMeta.bg }}>
        <span
          style={{
            fontSize: "var(--fs-14)",
            fontWeight: 700,
            color: levelMeta.color,
            fontFamily: "'JetBrains Mono', monospace",
          }}
        >
          约需 {fmtPersons(needTotal)} · 人力饱和度 {pct}%
          {missingBase ? "（部分业务未配置基准，未计入）" : ""}
        </span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {[
              "服务项目",
              "分配次数",
              "每天需完成",
              "需要人力",
              "单人日基准",
            ].map((h) => (
              <th key={h} style={{ ...th, borderBottom: "1px solid #F3F4F6" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.item.id}>
              <td style={{ ...td, padding: "8px 12px" }}>
                {r.item.name}
                <span
                  style={{
                    color: "#98A2B3",
                    marginLeft: 6,
                    fontSize: "var(--fs-11)",
                  }}
                >
                  {productNames.of(r.item.variety)} · {r.item.region}
                </span>
              </td>
              <td
                style={{
                  ...td,
                  padding: "8px 12px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {r.qty} {r.item.unit}
              </td>
              <td
                style={{
                  ...td,
                  padding: "8px 12px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {fmtRate(r.daily, r.item.unit)}
              </td>
              <td
                style={{
                  ...td,
                  padding: "8px 12px",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 650,
                }}
              >
                {r.need == null ? "未配置基准" : fmtPersons(r.need)}
              </td>
              <td style={{ ...td, padding: "8px 12px", color: "#667085" }}>
                {r.base ? fmtRate(r.base, r.item.unit, "/日") : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SplitModal({
  task,
  mode = "group",
  targets,
  onClose,
  onSave,
  addToast,
  /** group = 四级链按工作组拆分；specialist = 三级链直接分配服务专员 */
  /** 拆包强约束：仅列出的已授权对象可选（2026-11 工作组下线：无组长拦截概念） */
}: {
  task: Task | null
  mode?: "group" | "specialist"
  targets: string[]
  onClose: () => void
  onSave: (rows: Omit<WorkgroupSplit, "id">[]) => void
  addToast: (msg: Omit<ToastMessage, "id">) => void
}) {
  const isSpecialist = mode === "specialist"
  const targetWord = isSpecialist ? "服务专员" : "工作组"
  const [groups, setGroups] = useState<GroupDraft[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  useEffect(() => {
    if (!task) {
      setGroups([])
      setActive(null)
      return
    }
    const byGroup = new Map<string, GroupDraft>()
    task.workgroupSplits.forEach((s) => {
      const g = byGroup.get(s.workGroup) ?? {
        workGroup: s.workGroup,
        varieties: [],
        regions: [],
        qty: {},
      }
      if (!g.varieties.includes(s.variety)) g.varieties.push(s.variety)
      if (!g.regions.includes(s.region)) g.regions.push(s.region)
      const plan = task.serviceItems.find(
        (i) =>
          i.variety === s.variety &&
          i.region === s.region &&
          i.name === s.itemName &&
          i.unitPrice === s.unitPrice,
      )
      if (plan) g.qty[plan.id] = (Number(g.qty[plan.id]) || 0) + s.qty
      byGroup.set(s.workGroup, g)
    })
    setGroups([...byGroup.values()])
    setActive(null)
  }, [task])
  if (!task) return null

  const planOf = (id: string) => task.serviceItems.find((i) => i.id === id)
  const groupAmount = (g: GroupDraft) =>
    Object.entries(g.qty).reduce((sum, [id, q]) => {
      const p = planOf(id)
      return sum + (p ? p.unitPrice * (Number(q) || 0) : 0)
    }, 0)
  const total = groups.reduce((s, g) => s + groupAmount(g), 0)
  const remain = task.planAmount - total
  const days = daysOfPeriod(task.startDate, task.endDate)
  const othersQty = (list: GroupDraft[], planId: string, self: string) =>
    list.reduce(
      (s, g) => (g.workGroup === self ? s : s + (Number(g.qty[planId]) || 0)),
      0,
    )
  const usedByOthers = (id: string, self: string) => othersQty(groups, id, self)
  /** 本组可分配区间：下限 = 可用业务最低单价；上限 = min(剩余次数容量金额, 计划总金额 − 其他组已拆金额) */
  const boundsOf = (g: GroupDraft) => {
    const caps = task.serviceItems
      .filter(
        (it) =>
          g.varieties.includes(it.variety) && g.regions.includes(it.region),
      )
      .map((it) => ({
        price: it.unitPrice,
        cap: it.qty - othersQty(groups, it.id, g.workGroup),
      }))
      .filter((x) => x.cap > 0)
    if (caps.length === 0) return { min: 0, max: 0, hasCapacity: false }
    const othersTotal = groups
      .filter((x) => x.workGroup !== g.workGroup)
      .reduce((s, x) => s + groupAmount(x), 0)
    const min = Math.min(...caps.map((x) => x.price))
    const max = Math.max(
      min,
      Math.min(
        caps.reduce((s, x) => s + x.cap * x.price, 0),
        Math.max(0, task.planAmount - othersTotal),
      ),
    )
    return { min, max, hasCapacity: true }
  }

  const activeGroup =
    groups.find((g) => g.workGroup === active) ?? groups[0] ?? null
  const gi = activeGroup ? groups.indexOf(activeGroup) : -1
  const unassigned = groups
    .filter((g) => groupAmount(g) <= 0)
    .map((g) => g.workGroup)
  const filteredGroups = targets.filter((wg) => wg.includes(search.trim()))

  const toggleGroup = (wg: string) =>
    setGroups((prev) =>
      prev.some((g) => g.workGroup === wg)
        ? prev.filter((g) => g.workGroup !== wg)
        : [
            ...prev,
            {
              workGroup: wg,
              varieties: [...task.varieties],
              regions: [...task.regions],
              qty: {},
            },
          ],
    )
  const patchDims = (idx: number, part: Partial<GroupDraft>) =>
    setGroups((prev) =>
      prev.map((g, i) => {
        if (i !== idx) return g
        const next = { ...g, ...part }
        const qty = Object.fromEntries(
          Object.entries(next.qty).filter(([id]) => {
            const p = planOf(id)
            return (
              p &&
              next.varieties.includes(p.variety) &&
              next.regions.includes(p.region)
            )
          }),
        )
        return { ...next, qty, target: "", note: "" }
      }),
    )
  const setQty = (idx: number, planId: string, value: number) =>
    setGroups((prev) =>
      prev.map((g, i) =>
        i === idx
          ? {
              ...g,
              qty: { ...g.qty, [planId]: Math.max(0, Math.floor(value || 0)) },
              target: "",
              note: "",
            }
          : g,
      ),
    )
  /** 输入组总金额：先钳制到可分配区间，再按各业务计划金额占比反推次数（取整）；调整行为用小字说明，不再静默 */
  const applyGroupAmount = (idx: number, input: number) =>
    setGroups((prev) =>
      prev.map((g, i) => {
        if (i !== idx) return g
        const caps = task.serviceItems
          .filter(
            (it) =>
              g.varieties.includes(it.variety) && g.regions.includes(it.region),
          )
          .map((it) => ({
            it,
            cap: it.qty - othersQty(prev, it.id, g.workGroup),
          }))
          .filter((x) => x.cap > 0)
        if (caps.length === 0)
          return {
            ...g,
            qty: {},
            target: "",
            note: "本组范围内各业务剩余次数已被其他组占满",
          }
        const amountOf = (list: GroupDraft[]) =>
          list.reduce(
            (s, x) =>
              s +
              Object.entries(x.qty).reduce((sum, [id, q]) => {
                const p = planOf(id)
                return sum + (p ? p.unitPrice * (Number(q) || 0) : 0)
              }, 0),
            0,
          )
        const min = Math.min(...caps.map((x) => x.it.unitPrice))
        const othersTotal = amountOf(
          prev.filter((x) => x.workGroup !== g.workGroup),
        )
        const max = Math.max(
          min,
          Math.min(
            caps.reduce((s, x) => s + x.cap * x.it.unitPrice, 0),
            Math.max(0, task.planAmount - othersTotal),
          ),
        )
        const notes: string[] = []
        let target = input
        if (input < min) {
          notes.push(
            `￥${input.toLocaleString()} 不足以分配任何业务（最低单价 ${formatCNY(min)}），已按 ${formatCNY(min)} 折算`,
          )
          target = min
        } else if (input > max) {
          notes.push(`最多还可分配 ${formatCNY(max)}，已按上限折算`)
          target = max
        }
        const planSum = caps.reduce((s, x) => s + x.it.amount, 0)
        const qty: Record<string, number> = {}
        let rest = target
        const fracs: { id: string; frac: number; cap: number; price: number }[] =
          []
        caps.forEach(({ it, cap }) => {
          const share =
            planSum > 0 ? (target * it.amount) / planSum : target / caps.length
          const raw = share / it.unitPrice
          const q = Math.min(cap, Math.floor(raw))
          if (q > 0) {
            qty[it.id] = q
            rest -= q * it.unitPrice
          }
          fracs.push({
            id: it.id,
            frac: raw - Math.floor(raw),
            cap,
            price: it.unitPrice,
          })
        })
        fracs.sort((a, b) => b.frac - a.frac)
        fracs.forEach((f) => {
          const cur = qty[f.id] ?? 0
          if (rest >= f.price && cur < f.cap) {
            qty[f.id] = cur + 1
            rest -= f.price
          }
        })
        const actual = Object.entries(qty).reduce((s, [id, q]) => {
          const p = planOf(id)
          return s + (p ? p.unitPrice * (Number(q) || 0) : 0)
        }, 0)
        if (actual !== target) {
          notes.push(
            `输入 ${formatCNY(target)}，次数须为整数，已按 ${formatCNY(actual)} 折算（${
              actual < target ? "少" : "多"
            } ${formatCNY(Math.abs(target - actual))}）`,
          )
        }
        // 输入框始终归位为系统实际采用的金额，保证输入值与分配合计一致
        return { ...g, qty, target: String(actual), note: notes.join("；") }
      }),
    )
  const flatten = (): Omit<WorkgroupSplit, "id">[] =>
    groups.flatMap((g) =>
      Object.entries(g.qty)
        .map(([id, q]) => ({ plan: planOf(id), qty: Number(q) || 0 }))
        .filter(
          (x): x is { plan: ServiceItem; qty: number } => !!x.plan && x.qty > 0,
        )
        .map((x) => ({
          workGroup: g.workGroup,
          variety: x.plan.variety,
          region: x.plan.region,
          category: x.plan.category,
          itemName: x.plan.name,
          unitPrice: x.plan.unitPrice,
          qty: x.qty,
          amount: x.plan.unitPrice * x.qty,
        })),
    )

  return (
    <Modal
      open={!!task}
      title="分配任务量给服务专员"
      onClose={onClose}
      width={1240}
      footer={
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 18,
              fontSize: "var(--fs-12)",
              color: "#667085",
              flexWrap: "wrap",
            }}
          >
            <span>
              总拆分金额{" "}
              <strong
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: "var(--fs-14)",
                }}
              >
                {formatCNY(total)}
              </strong>
            </span>
            <span>
              计划总金额{" "}
              <strong
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: "var(--fs-14)",
                }}
              >
                {formatCNY(task.planAmount)}
              </strong>
            </span>
            <span>
              剩余可拆金额{" "}
              <strong
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: "var(--fs-14)",
                  color: remain < 0 ? "#C73A3A" : "var(--color-brand)",
                }}
              >
                {formatCNY(remain)}
              </strong>
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (groups.length === 0) {
                  addToast({
                    type: "warning",
                    title: `请先选择${targetWord}`,
                    description: `在左侧勾选需要承接任务量的${targetWord}`,
                  })
                  return
                }
                if (unassigned.length > 0) {
                  addToast({
                    type: "error",
                    title: `存在未分配的${targetWord}`,
                    description: `请为「${unassigned.join("、")}」分配业务次数，或取消勾选`,
                  })
                  return
                }
                onSave(flatten())
              }}
            >
              保存
            </Button>
          </div>
        </div>
      }
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "12px 16px",
          borderRadius: 8,
          marginBottom: 14,
          border: `1px solid ${remain < 0 ? "#FECACA" : "var(--color-border)"}`,
          background: remain < 0 ? "#FEECEC" : "var(--color-brand-subtle)",
        }}
      >
        <div>
          <div
            style={{
              fontSize: "var(--fs-12)",
              color: remain < 0 ? "#C73A3A" : "#667085",
            }}
          >
            剩余可拆金额
          </div>
          <div
            style={{
              fontSize: "var(--fs-18)",
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              color: remain < 0 ? "#C73A3A" : "var(--color-brand)",
            }}
          >
            {formatCNY(remain)}
          </div>
        </div>
        <div
          style={{
            fontSize: "var(--fs-12)",
            color: "#667085",
            lineHeight: 1.9,
            textAlign: "right",
          }}
        >
          <div>
            计划总金额 {formatCNY(task.planAmount)} · 已拆分 {formatCNY(total)}
            {remain < 0 ? " · 已超出计划总金额，请下调次数" : ""}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, alignItems: "stretch" }}>
        <div
          style={{
            width: 272,
            flexShrink: 0,
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            display: "flex",
            flexDirection: "column",
            maxHeight: 480,
          }}
        >
          <div
            style={{
              padding: "10px 12px",
              borderBottom: "1px solid var(--color-border)",
            }}
          >
            <div
              style={{
                fontSize: "var(--fs-13)",
                fontWeight: 650,
                marginBottom: 8,
              }}
            >
              选择{targetWord}（可多选）
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`搜索${targetWord}`}
              style={{ ...inputStyle, height: 30 }}
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginTop: 8,
                fontSize: "var(--fs-12)",
                color: "#667085",
              }}
            >
              <span>
                已选 {groups.length} / {targets.length}
              </span>
              <span style={{ display: "flex", gap: 10 }}>
                <button
                  type="button"
                  onClick={() =>
                    setGroups((prev) => {
                      const has = new Set(prev.map((g) => g.workGroup))
                      return [
                        ...prev,
                        ...filteredGroups
                          .filter((wg) => !has.has(wg))
                          .map((wg) => ({
                            workGroup: wg,
                            varieties: [...task.varieties],
                            regions: [...task.regions],
                            qty: {},
                          })),
                      ]
                    })
                  }
                  style={{
                    border: "none",
                    background: "none",
                    color: "var(--color-brand)",
                    cursor: "pointer",
                    padding: 0,
                    fontSize: "var(--fs-12)",
                  }}
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={() => setGroups([])}
                  style={{
                    border: "none",
                    background: "none",
                    color: "#667085",
                    cursor: "pointer",
                    padding: 0,
                    fontSize: "var(--fs-12)",
                  }}
                >
                  清空
                </button>
              </span>
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            {filteredGroups.map((wg) => {
              const g = groups.find((x) => x.workGroup === wg)
              const on = !!g
              const amt = g ? groupAmount(g) : 0
              const isEmpty = on && amt <= 0
              const isActive = activeGroup?.workGroup === wg
              return (
                <div
                  key={wg}
                  onClick={() => on && setActive(wg)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "9px 12px",
                    cursor: on ? "pointer" : "default",
                    background: isActive
                      ? "var(--color-brand-subtle)"
                      : undefined,
                    borderBottom: "1px solid #F3F4F6",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={wg}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleGroup(wg)}
                    style={{ flexShrink: 0 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "var(--fs-13)",
                        fontWeight: isActive ? 650 : 500,
                        color: isEmpty ? "#C73A3A" : "var(--color-text-1)",
                      }}
                    >
                      {wg}
                    </div>
                    <div style={{ fontSize: "var(--fs-11)", color: "#98A2B3" }}>
                      {isSpecialist
                        ? "服务专员"
                        : `${workGroupMembers[wg] ?? 0} 位专员`}
                      {on ? ` · ${formatCNY(amt)}` : ""}
                    </div>
                  </div>
                  {isEmpty && <Tag label="未分配" color="danger" />}
                </div>
              )
            })}
            {filteredGroups.length === 0 && (
              <div
                style={{
                  padding: 14,
                  fontSize: "var(--fs-12)",
                  color: "#98A2B3",
                }}
              >
                {targets.length === 0
                  ? "该品种·区域尚无授权对象，请先在 品种授权 → 服务提供方授权 中完成授权"
                  : `没有匹配的${targetWord}`}
              </div>
            )}
            {targets.length === 0 && filteredGroups.length === 0 && (
              <div style={{ padding: "0 12px 12px" }}>
                <Banner color="warning">
                  拆包强约束：仅已获得本任务品种·区域授权的{targetWord}
                  可承接任务量。
                </Banner>
              </div>
            )}
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          {!activeGroup ? (
            <div
              style={{
                padding: "48px 0",
                textAlign: "center",
                color: "#98A2B3",
                fontSize: "var(--fs-13)",
                border: "1px dashed var(--color-border)",
                borderRadius: 8,
              }}
            >
              请先在左侧勾选{targetWord}
            </div>
          ) : (
            <div
              style={{
                border: "1px solid var(--color-border)",
                borderRadius: 8,
                padding: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  marginBottom: 12,
                  flexWrap: "wrap",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <strong style={{ fontSize: "var(--fs-14)" }}>
                    {activeGroup.workGroup}
                  </strong>
                  <span style={{ fontSize: "var(--fs-12)", color: "#667085" }}>
                    分项金额合计{" "}
                    <strong
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        color: "var(--color-brand)",
                      }}
                    >
                      {formatCNY(groupAmount(activeGroup))}
                    </strong>
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={activeGroup.target ?? ""}
                    placeholder="输入本组总金额，自动折算次数"
                    onChange={(e) =>
                      setGroups((prev) =>
                        prev.map((x, i) =>
                          i === gi ? { ...x, target: e.target.value } : x,
                        ),
                      )
                    }
                    onBlur={(e) => {
                      const v = Math.floor(Number(e.target.value) || 0)
                      if (v > 0) applyGroupAmount(gi, v)
                      else
                        setGroups((prev) =>
                          prev.map((x, i) =>
                            i === gi ? { ...x, target: "", note: "" } : x,
                          ),
                        )
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter")
                        (e.target as HTMLInputElement).blur()
                    }}
                    style={{ ...inputStyle, width: 216, height: 30 }}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setGroups((prev) => prev.filter((_, i) => i !== gi))
                  }
                >
                  移除
                </Button>
              </div>

              {(() => {
                const b = boundsOf(activeGroup)
                return (
                  <div
                    style={{
                      fontSize: "var(--fs-12)",
                      color: activeGroup.note ? "#B45309" : "#98A2B3",
                      marginBottom: 10,
                      lineHeight: 1.6,
                    }}
                  >
                    可分配区间：
                    {b.hasCapacity
                      ? `${formatCNY(b.min)} ~ ${formatCNY(b.max)}`
                      : "无可分配容量（各业务剩余次数已被其他组占满）"}
                    {activeGroup.note ? ` · ${activeGroup.note}` : ""}
                  </div>
                )
              })()}

              {groupAmount(activeGroup) <= 0 && (
                <div style={{ marginBottom: 12 }}>
                  <Banner color="warning">
                    已勾选「{activeGroup.workGroup}
                    」但未分配业务次数，请分配或取消勾选。
                  </Banner>
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 16,
                  marginBottom: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: "var(--fs-12)",
                      color: "#9CA3AF",
                      marginBottom: 6,
                    }}
                  >
                    品种
                  </div>
                  <ChipSelect
                    options={task.varieties}
                    labelOf={productNames.of}
                    value={activeGroup.varieties}
                    onChange={(v) => patchDims(gi, { varieties: v })}
                  />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: "var(--fs-12)",
                      color: "#9CA3AF",
                      marginBottom: 6,
                    }}
                  >
                    地区
                  </div>
                  <ChipSelect
                    options={task.regions}
                    value={activeGroup.regions}
                    onChange={(v) => patchDims(gi, { regions: v })}
                  />
                </div>
              </div>

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {[
                      "品种",
                      "地区",
                      "服务项目",
                      "单价",
                      "计划次数",
                      "剩余可分配",
                      "次数",
                      "分项金额",
                    ].map((h) => (
                      <th
                        key={h}
                        style={{
                          ...th,
                          textAlign: [
                            "单价",
                            "计划次数",
                            "剩余可分配",
                            "次数",
                            "分项金额",
                          ].includes(h)
                            ? "right"
                            : "left",
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const rows = task.serviceItems.filter(
                      (i) =>
                        activeGroup.varieties.includes(i.variety) &&
                        activeGroup.regions.includes(i.region),
                    )
                    if (rows.length === 0)
                      return (
                        <tr>
                          <td colSpan={8} style={{ ...td, color: "#9CA3AF" }}>
                            请勾选品种与地区以载入业务明细
                          </td>
                        </tr>
                      )
                    return (
                      <>
                        {rows.map((item) => {
                          const others = usedByOthers(
                            item.id,
                            activeGroup.workGroup,
                          )
                          const left = item.qty - others
                          const qty = Number(activeGroup.qty[item.id]) || 0
                          const over = qty > left
                          return (
                            <tr key={item.id}>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  fontSize: "var(--fs-12)",
                                }}
                              >
                                {productNames.of(item.variety)}
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  fontSize: "var(--fs-12)",
                                }}
                              >
                                {item.region}
                              </td>
                              <td style={{ ...td, padding: "8px 10px" }}>
                                {item.name}
                                {item.questionnaire && (
                                  <span
                                    style={{
                                      display: "block",
                                      marginTop: 2,
                                      fontSize: "var(--fs-11)",
                                      color: "#98A2B3",
                                    }}
                                  >
                                    问卷 {item.questionnaire.code} · 题目 V
                                    {item.questionnaire.version} · 创建时锁定
                                  </span>
                                )}
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "'JetBrains Mono', monospace",
                                  color: "#667085",
                                }}
                              >
                                {formatCNY(item.unitPrice)}
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "'JetBrains Mono', monospace",
                                }}
                              >
                                {item.qty} {item.unit}
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "'JetBrains Mono', monospace",
                                  color: left <= 0 ? "#C73A3A" : "#667085",
                                }}
                              >
                                {left}
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "4px 6px",
                                  textAlign: "right",
                                }}
                              >
                                <input
                                  type="number"
                                  min={0}
                                  value={qty === 0 ? "" : qty}
                                  onChange={(e) =>
                                    setQty(gi, item.id, Number(e.target.value))
                                  }
                                  style={{
                                    ...inputStyle,
                                    height: 30,
                                    width: 78,
                                    textAlign: "right",
                                    fontFamily: "'JetBrains Mono', monospace",
                                    borderColor: over
                                      ? "#C73A3A"
                                      : "var(--color-border)",
                                  }}
                                />
                              </td>
                              <td
                                style={{
                                  ...td,
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "'JetBrains Mono', monospace",
                                  fontWeight: 650,
                                  color: over
                                    ? "#C73A3A"
                                    : "var(--color-text-1)",
                                }}
                              >
                                {formatCNY(item.unitPrice * qty)}
                              </td>
                            </tr>
                          )
                        })}
                        <tr style={{ background: "#F9FAFB" }}>
                          <td
                            colSpan={7}
                            style={{
                              ...td,
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "#667085",
                            }}
                          >
                            {activeGroup.workGroup} 小计
                          </td>
                          <td
                            style={{
                              ...td,
                              padding: "8px 10px",
                              textAlign: "right",
                              fontFamily: "'JetBrains Mono', monospace",
                              fontWeight: 700,
                              color: "var(--color-brand)",
                            }}
                          >
                            {formatCNY(groupAmount(activeGroup))}
                          </td>
                        </tr>
                      </>
                    )
                  })()}
                </tbody>
              </table>

              <WorkloadForecast
                task={task}
                group={activeGroup}
                days={days}
                memberCount={
                  isSpecialist ? 1 : workGroupMembers[activeGroup.workGroup]
                }
                memberText={
                  isSpecialist
                    ? `${activeGroup.workGroup} · 按 1 名专员单人日基准测算`
                    : undefined
                }
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
