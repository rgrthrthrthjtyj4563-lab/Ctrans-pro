import {
  Fragment,
  useEffect,
  useMemo,
  useState,
} from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "../../components/Button"
import { Modal } from "../../components/Modal"
import { formatCNY, remainingOfTask } from "../../context/TaskDataContext"
import { useProductNames } from "../../hooks/useProductNames"
import type { SettlementLine, Task } from "../../types"
import { SettlementReceipt } from "./TaskDetailSubViews"
import { inputStyle, td, th } from "./shared"

/** 发起结算：服务月份 + 服务专员（不随链路变化，一张结算单对应一名服务专员） */
/** 二级类目：由服务项目名派生的展示分组（原型内置映射，未匹配显示「常规服务」） */
const SETTLE_SUB_CATEGORY: Record<string, string> = {
  医院拜访: "终端拜访",
  商业拜访: "渠道拜访",
  药房拜访: "渠道拜访",
  学术推广: "学术活动",
  科室会议: "学术活动",
  // 推广侧「调查问卷」：计划份数逐级拆包执行（2026-11-20 迭代）
  调查问卷: "问卷调研",
  临床应用研究报告: "调研报告",
  区域市场分析报告: "调研报告",
  市场分析报告: "调研报告",
  问卷样本量: "问卷调研",
  分析总结: "数据分析",
  // 数据收集与报表提交服务（示例项目，D03）
  流向数据收集: "数据收集",
  月度流向报表: "报表提交",
}

interface SettleRow {
  key: string
  source: "workload" | "report"
  workloadId?: string
  reportId?: string
  specialist: string
  workGroup: string
  variety: string
  region: string
  /** 一级类目 = 服务大类（推广服务 / 报告服务两模式的载体） */
  topCategory: string
  /** 二级类目 = 服务项目分组 */
  subCategory: string
  /** 类别 = 具体服务项目 / 报告 */
  item: string
  unitPrice: number
  /** 可结算量 */
  available: number
}

function settleRowsOf(task: Task, month: string): SettleRow[] {
  const rows: SettleRow[] = []
  task.workloadAssigns.forEach((a) => {
    if (a.progress !== "已完成" || a.serviceMonth !== month) return
    const remainingQty = a.workload - (a.settledQty ?? 0)
    if (a.settledBillNo || remainingQty <= 0) return
    rows.push({
      key: a.id,
      source: "workload",
      workloadId: a.id,
      specialist: a.specialist,
      workGroup: a.workGroup || "—",
      variety: a.variety,
      region: a.region,
      topCategory: a.category,
      subCategory: SETTLE_SUB_CATEGORY[a.itemName] ?? "常规服务",
      item: a.itemName,
      unitPrice: a.workload > 0 ? a.amount / a.workload : 0,
      available: remainingQty,
    })
  })
  task.reports.forEach((r) => {
    if (r.status !== "通过" || r.settledBillNo) return
    if ((r.serviceMonth ?? r.uploadedAt.slice(0, 7)) !== month) return
    const matched =
      task.serviceItems.find(
        (it) => it.category !== "市场推广服务" && it.name === r.itemName,
      ) ?? task.serviceItems.find((it) => it.category !== "市场推广服务")
    rows.push({
      key: r.id,
      source: "report",
      reportId: r.id,
      specialist: r.uploadedBy,
      workGroup: "报告服务",
      variety: r.variety ?? task.varieties[0] ?? "",
      region: r.region ?? task.regions[0] ?? "",
      topCategory: r.category ?? matched?.category ?? "分析报告服务",
      subCategory: SETTLE_SUB_CATEGORY[r.itemName ?? ""] ?? "调研报告",
      item: r.itemName ?? r.name,
      unitPrice: matched?.unitPrice ?? 0,
      available: 1,
    })
  })
  return rows
}

/** 存在可结算明细（任务量或已通过报告）的服务月份 */
function settleableMonthsOf(task: Task): string[] {
  const months = new Set<string>()
  const rowMonths = new Set<string>()
  // 先记录真正可结算的月份，再取并集排序
  task.workloadAssigns.forEach((a) => {
    if (a.progress !== "已完成" || a.settledBillNo) return
    if (a.workload - (a.settledQty ?? 0) <= 0) return
    rowMonths.add(a.serviceMonth)
  })
  task.reports.forEach((r) => {
    if (r.status !== "通过" || r.settledBillNo) return
    rowMonths.add(r.serviceMonth ?? r.uploadedAt.slice(0, 7))
  })
  rowMonths.forEach((m) => {
    if (/^\d{4}-\d{2}$/.test(m)) months.add(m)
  })
  return [...months].sort()
}

function monthRangeOf(month: string): string {
  const [y, m] = month.split("-").map(Number)
  if (!y || !m) return month
  const last = new Date(y, m, 0).getDate()
  return `${month}-01 至 ${month}-${String(last).padStart(2, "0")}`
}

/* ── 生成结算单弹窗专用样式：弱化表头与网格线，对齐关系替代边框分隔 ── */
const smTh: React.CSSProperties = {
  padding: "9px 12px",
  textAlign: "left",
  fontSize: "var(--fs-12)",
  fontWeight: 500,
  color: "#667085",
  background: "#fff",
  borderBottom: "1px solid var(--color-border)",
  whiteSpace: "nowrap",
}
const smTd: React.CSSProperties = {
  padding: "11px 12px",
  fontSize: "var(--fs-13)",
  color: "var(--color-text-1)",
  borderBottom: "1px solid #F3F4F6",
  verticalAlign: "middle",
}
const monoNum: React.CSSProperties = {
  fontFamily: "'JetBrains Mono', monospace",
}

/** 结算信息条内的紧凑字段：标签与值同行 */
function SettleInfoItem({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
      <span style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>{label}</span>
      <span style={{ fontSize: "var(--fs-13)", fontWeight: 650, color: "var(--color-text-1)" }}>
        {children}
      </span>
    </div>
  )
}

export function SettleModal({
  task,
  onClose,
  onSave,
}: {
  task: Task | null
  onClose: () => void
  onSave: (input: {
    serviceMonth: string
    selections: Array<
      { workloadId: string; qty: number } | { reportId: string; qty: number }
    >
  }) => void
}) {
  const months = task ? settleableMonthsOf(task) : []
  const [month, setMonth] = useState("")
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  const [step, setStep] = useState<1 | 2>(1)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [catFilter, setCatFilter] = useState("全部")
  const [catView, setCatView] = useState<"可选" | "已选">("可选")
  const [manualOpen, setManualOpen] = useState(false)
  const [manualChecked, setManualChecked] = useState<Set<string>>(new Set())
  const [manualSpecialist, setManualSpecialist] = useState("")
  const [manualCategory, setManualCategory] = useState("")
  const [manualItem, setManualItem] = useState("")
  const madeAt = useMemo(() => new Date().toISOString().slice(0, 10), [])

  useEffect(() => {
    setMonth(months[0] ?? "")
    setStep(1)
    setQty({})
    setCatFilter("全部")
    setCatView("可选")
    setManualOpen(false)
    setManualChecked(new Set())
    setManualSpecialist("")
    setManualCategory("")
    setManualItem("")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id])

  if (!task) return null

  const rows = settleRowsOf(task, month)
  const categories = [...new Set(rows.map((r) => r.topCategory))]
  const selectedRows = rows.filter((r) => (qty[r.key] ?? 0) > 0)
  const totalAmount = selectedRows.reduce(
    (s, r) => s + Math.round(r.unitPrice * (qty[r.key] ?? 0)),
    0,
  )
  const remain = remainingOfTask(task)
  const exceeded = totalAmount > remain
  const catStats = (cat: string) => {
    const catRows = cat === "全部" ? rows : rows.filter((r) => r.topCategory === cat)
    return {
      available: catRows.length,
      selected: catRows.filter((r) => (qty[r.key] ?? 0) > 0).length,
    }
  }
  const visibleRows =
    catFilter === "全部" ? rows : rows.filter((r) => r.topCategory === catFilter)
  const catList =
    catView === "可选"
      ? categories
      : categories.filter((c) => catStats(c).selected > 0)

  const setQtyOf = (key: string, value: number, max: number) => {
    const v = Math.max(0, Math.min(max, Math.round(value)))
    setQty((prev) => ({ ...prev, [key]: Number.isNaN(v) ? 0 : v }))
  }

  const stepTwoLines = () => {
    const grouped = new Map<string, SettlementLine>()
    selectedRows.forEach((r) => {
      const lineAmount = Math.round(r.unitPrice * (qty[r.key] ?? 0))
      const key = `${r.variety}|${r.region}|${r.topCategory}|${r.item}`
      const exist = grouped.get(key)
      if (exist) {
        exist.serviceAmount += lineAmount
        exist.actualAmount += lineAmount
      } else {
        grouped.set(key, {
          id: key,
          variety: r.variety,
          region: r.region,
          serviceType: r.topCategory,
          serviceItem: r.item,
          serviceAmount: lineAmount,
          actualAmount: lineAmount,
          remark: r.source === "report" ? "对应已审核通过的报告" : "",
        })
      }
    })
    return [...grouped.values()]
  }

  const previewNo = `JS-2026-${task.taskNo.slice(-4)}-${String(
    task.settlements.length + 1,
  ).padStart(2, "0")}`

  const manualRows = rows.filter(
    (r) =>
      (!manualSpecialist || r.specialist === manualSpecialist) &&
      (!manualCategory || r.topCategory === manualCategory) &&
      (!manualItem || r.item === manualItem),
  )

  /* 紧凑步骤指示：嵌在「结算信息」标题行右侧 */
  const stepIndicator = (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      {["结算明细", "结算单预览"].map((label, i) => {
        const no = i + 1
        const active = step === no
        return (
          <Fragment key={label}>
            {i > 0 && (
              <div
                style={{
                  width: 24,
                  height: 1,
                  background: step > i ? "var(--color-brand)" : "#E5E7EB",
                }}
              />
            )}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                fontSize: "var(--fs-12)",
                fontWeight: active ? 650 : 450,
                color: active ? "var(--color-brand)" : "#98A2B3",
              }}
            >
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  lineHeight: "17px",
                  textAlign: "center",
                  fontSize: "var(--fs-11)",
                  border: `1px solid ${active ? "var(--color-brand)" : "#D1D5DB"}`,
                  background: active ? "var(--color-brand)" : "#fff",
                  color: active ? "#fff" : "#98A2B3",
                }}
              >
                {no}
              </span>
              {label}
            </div>
          </Fragment>
        )
      })}
    </div>
  )

  /* 底部固定汇总操作栏：左侧始终展示核心汇总，右侧为操作按钮 */
  const footerBar = (
    <div style={{ display: "flex", alignItems: "center", width: "100%", gap: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
        <span style={{ fontSize: "var(--fs-12)", color: "#667085" }}>
          已选项目{" "}
          <strong style={{ ...monoNum, fontSize: "var(--fs-16)", fontWeight: 700, color: "var(--color-text-1)" }}>
            {selectedRows.length}
          </strong>{" "}
          项
        </span>
        <span style={{ fontSize: "var(--fs-12)", color: "#667085" }}>
          本次结算金额{" "}
          <strong style={{ ...monoNum, fontSize: "var(--fs-16)", fontWeight: 700, color: exceeded ? "#C73A3A" : "var(--color-brand)" }}>
            {formatCNY(totalAmount)}
          </strong>
        </span>
        <span style={{ fontSize: "var(--fs-12)", color: "#667085" }}>
          剩余可结算{" "}
          <strong style={{ ...monoNum, fontSize: "var(--fs-14)", fontWeight: 650, color: "var(--color-text-1)" }}>
            {formatCNY(remain)}
          </strong>
        </span>
        {exceeded && (
          <span style={{ fontSize: "var(--fs-12)", color: "#C73A3A" }}>
            超出剩余可结算金额，无法生成
          </span>
        )}
      </div>
      <div style={{ marginLeft: "auto", display: "flex", gap: 10, flexShrink: 0 }}>
        {step === 1 ? (
          <>
            <Button variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={selectedRows.length === 0}
              onClick={() => setStep(2)}
            >
              下一步
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={() => setStep(1)}>
              上一步
            </Button>
            <Button
              variant="primary"
              disabled={exceeded}
              onClick={() =>
                onSave({
                  serviceMonth: month,
                  selections: selectedRows.map((r) =>
                    r.source === "workload"
                      ? { workloadId: r.workloadId!, qty: qty[r.key] ?? 0 }
                      : { reportId: r.reportId!, qty: 1 },
                  ),
                })
              }
            >
              生成结算单
            </Button>
          </>
        )}
      </div>
    </div>
  )

  if (months.length === 0)
    return (
      <Modal open={!!task} title="生成结算单" onClose={onClose} width={860}
        footer={<Button variant="outline" onClick={onClose}>关闭</Button>}>
        <div style={{ fontSize: "var(--fs-13)", color: "#667085" }}>
          当前没有可结算明细：推广服务需要已审核且未结算的任务量；报告服务需要已审核通过且未结算的报告。
        </div>
      </Modal>
    )

  return (
    <Modal
      open={!!task}
      title="生成结算单"
      onClose={onClose}
      width={1120}
      footer={footerBar}
    >
      {/* ── ① 结算信息：一行紧凑呈现，结算月份为唯一交互项 ── */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <span style={{ fontSize: "var(--fs-14)", fontWeight: 650, color: "var(--color-text-1)" }}>
          结算信息
        </span>
        <span style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>
          切换结算月份将重新选择明细
        </span>
        <div style={{ marginLeft: "auto" }}>{stepIndicator}</div>
      </div>
      <div
        style={{
          background: "#F9FAFB",
          borderRadius: 10,
          padding: "11px 16px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 28,
          rowGap: 8,
        }}
      >
        <SettleInfoItem label="结算月份">
          <select
            value={month}
            onChange={(e) => {
              setMonth(e.target.value)
              setQty({})
              setCatFilter("全部")
              setManualChecked(new Set())
            }}
            style={{
              height: 26,
              padding: "0 6px",
              fontSize: "var(--fs-13)",
              fontWeight: 650,
              color: "var(--color-text-1)",
              background: "#fff",
              cursor: "pointer",
              border: "1px solid var(--color-border)",
              borderRadius: 6,
              outline: "none",
              fontFamily: "inherit",
            }}
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </SettleInfoItem>
        <SettleInfoItem label="服务周期">{monthRangeOf(month)}</SettleInfoItem>
        <SettleInfoItem label="结算品种">{task.varieties.map(productNames.of).join("、")}</SettleInfoItem>
        <SettleInfoItem label="制单时间">{madeAt}</SettleInfoItem>
        <SettleInfoItem label="对账单号">
          <span style={{ fontWeight: 450, color: "#98A2B3" }}>生成后自动带出</span>
        </SettleInfoItem>
      </div>

      {step === 1 ? (
        <>
          {/* ── ② 结算项目：页面核心，勾选明细并填写本次结算量 ── */}
          <div style={{ marginTop: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: "var(--fs-14)", fontWeight: 650, color: "var(--color-text-1)" }}>
                结算项目
              </span>
              <span style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>
                可结算 {rows.length} 条 · 勾选即按最大可结算量填入
              </span>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = { ...qty }
                    visibleRows.forEach((r) => (next[r.key] = r.available))
                    setQty(next)
                  }}
                >
                  一键选满可结算
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setQty({})}>
                  一键清空
                </Button>
              </div>
            </div>

            {/* 类目筛选 chips + 可选/已选切换（原左侧类目栏并入此行） */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              {["全部", ...catList].map((cat) => {
                const stats = catStats(cat)
                const active = catFilter === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter(cat)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 12px",
                      borderRadius: 999,
                      cursor: "pointer",
                      fontSize: "var(--fs-12)",
                      fontWeight: active ? 650 : 450,
                      border: `1px solid ${active ? "var(--color-brand)" : "var(--color-border)"}`,
                      background: active ? "var(--color-brand-subtle)" : "#fff",
                      color: active ? "var(--color-brand)" : "#667085",
                    }}
                  >
                    {cat}
                    <span
                      style={{
                        ...monoNum,
                        fontSize: "var(--fs-11)",
                        color: active ? "var(--color-brand)" : "#98A2B3",
                      }}
                    >
                      {stats.selected > 0 ? `${stats.selected}/${stats.available}` : stats.available}
                    </span>
                  </button>
                )
              })}
              <div
                style={{
                  marginLeft: "auto",
                  display: "flex",
                  border: "1px solid var(--color-border)",
                  borderRadius: 6,
                  overflow: "hidden",
                }}
              >
                {(["可选", "已选"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setCatView(v)}
                    style={{
                      padding: "3px 10px",
                      fontSize: "var(--fs-12)",
                      cursor: "pointer",
                      border: "none",
                      background: catView === v ? "var(--color-brand-subtle)" : "#fff",
                      color: catView === v ? "var(--color-brand)" : "#667085",
                      fontWeight: catView === v ? 650 : 450,
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                border: "1px solid var(--color-border)",
                borderRadius: 10,
                overflow: "hidden",
                background: "#fff",
              }}
            >
              <table
                className="settle-table row-click"
                style={{ width: "100%", borderCollapse: "collapse" }}
              >
                <thead>
                  <tr>
                    <th style={{ ...smTh, width: 36 }} />
                    <th style={smTh}>一级类目</th>
                    <th style={smTh}>二级类目</th>
                    <th style={smTh}>类别</th>
                    <th style={{ ...smTh, textAlign: "right" }}>可结算金额</th>
                    <th style={{ ...smTh, textAlign: "right" }}>可结算量</th>
                    <th style={{ ...smTh, textAlign: "right", width: 120 }}>本次结算量</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => {
                    const rowQty = qty[r.key] ?? 0
                    const picked = rowQty > 0
                    return (
                      <tr
                        key={r.key}
                        className={picked ? "picked" : undefined}
                        title={`${r.specialist} · ${r.workGroup} · ${productNames.of(r.variety)} · ${r.region}`}
                        onClick={() => setQtyOf(r.key, picked ? 0 : r.available, r.available)}
                        style={{ background: picked ? "var(--color-brand-subtle)" : undefined }}
                      >
                        <td style={{ ...smTd, width: 36 }}>
                          <input
                            type="checkbox"
                            checked={picked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setQtyOf(r.key, e.target.checked ? r.available : 0, r.available)
                            }
                            style={{
                              accentColor: "var(--color-brand)",
                              cursor: "pointer",
                              width: 15,
                              height: 15,
                            }}
                          />
                        </td>
                        <td style={smTd}>{r.topCategory}</td>
                        <td style={{ ...smTd, color: "#667085" }}>{r.subCategory}</td>
                        <td style={{ ...smTd, fontWeight: 550 }}>{r.item}</td>
                        <td
                          style={{
                            ...smTd,
                            ...monoNum,
                            textAlign: "right",
                            fontWeight: 650,
                            color: picked ? "var(--color-brand)" : "var(--color-text-1)",
                          }}
                        >
                          {formatCNY(Math.round(r.unitPrice * r.available))}
                        </td>
                        <td
                          style={{
                            ...smTd,
                            ...monoNum,
                            textAlign: "right",
                            color: "#667085",
                          }}
                        >
                          {r.available}
                        </td>
                        <td
                          style={{ ...smTd, textAlign: "right" }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={0}
                            max={r.available}
                            value={rowQty}
                            onChange={(e) => setQtyOf(r.key, Number(e.target.value), r.available)}
                            style={{
                              ...inputStyle,
                              width: 84,
                              height: 30,
                              textAlign: "right",
                              fontFamily: "'JetBrains Mono', monospace",
                            }}
                          />
                        </td>
                      </tr>
                    )
                  })}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          ...smTd,
                          textAlign: "center",
                          color: "#98A2B3",
                          padding: "28px 12px",
                        }}
                      >
                        {catFilter === "全部"
                          ? "该服务月份暂无可结算明细"
                          : `「${catFilter}」类目下暂无可结算明细`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── ③ 明细调整（可选）：默认收起，人工按专员维度批量勾选回填 ── */}
          <div
            style={{
              marginTop: 16,
              border: "1px solid var(--color-border)",
              borderRadius: 10,
              overflow: "hidden",
              background: "#fff",
            }}
          >
            <button
              type="button"
              aria-expanded={manualOpen}
              onClick={() => setManualOpen((v) => !v)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "11px 14px",
                cursor: "pointer",
                textAlign: "left",
                border: "none",
                background: manualOpen ? "#F9FAFB" : "transparent",
              }}
            >
              <ChevronDown
                size={14}
                color="#98A2B3"
                style={{
                  transition: "transform 150ms",
                  transform: manualOpen ? "rotate(180deg)" : "none",
                }}
              />
              <span style={{ fontSize: "var(--fs-13)", fontWeight: 650, color: "var(--color-text-1)" }}>
                明细调整（可选）
              </span>
              <span style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>
                默认无需处理；展开后按服务专员/类目筛选，勾选明细并回填至结算项目
              </span>
              {manualChecked.size > 0 && (
                <span
                  style={{
                    marginLeft: "auto",
                    fontSize: "var(--fs-12)",
                    fontWeight: 600,
                    color: "var(--color-brand)",
                  }}
                >
                  已勾 {manualChecked.size} 条
                </span>
              )}
            </button>
            {manualOpen && (
              <div style={{ borderTop: "1px solid #F3F4F6", padding: "12px 14px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                    flexWrap: "wrap",
                    marginBottom: 10,
                  }}
                >
                  {[
                    {
                      label: "服务专员",
                      value: manualSpecialist,
                      set: setManualSpecialist,
                      options: [...new Set(rows.map((r) => r.specialist))],
                    },
                    {
                      label: "一级类目",
                      value: manualCategory,
                      set: setManualCategory,
                      options: categories,
                    },
                    {
                      label: "服务项目",
                      value: manualItem,
                      set: setManualItem,
                      options: [...new Set(rows.map((r) => r.item))],
                    },
                  ].map((f) => (
                    <label
                      key={f.label}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: "var(--fs-12)",
                        color: "#667085",
                      }}
                    >
                      {f.label}
                      <select
                        value={f.value}
                        onChange={(e) => f.set(e.target.value)}
                        style={{ ...inputStyle, width: 150, height: 30, fontSize: "var(--fs-12)" }}
                      >
                        <option value="">全部</option>
                        {f.options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <table
                  className="settle-table"
                  style={{ width: "100%", borderCollapse: "collapse" }}
                >
                  <thead>
                    <tr>
                      {["", "二级类目", "类别", "服务专员", "品种", "金额"].map((h) => (
                        <th
                          key={h}
                          style={
                            h === "金额"
                              ? { ...smTh, textAlign: "right" }
                              : { ...smTh, ...(h === "" ? { width: 36 } : {}) }
                          }
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {manualRows.map((r) => {
                      const picked = manualChecked.has(r.key)
                      return (
                        <tr
                          key={r.key}
                          className={picked ? "picked" : undefined}
                          style={{
                            background: picked ? "var(--color-brand-subtle)" : undefined,
                          }}
                        >
                          <td style={{ ...smTd, width: 36 }}>
                            <input
                              type="checkbox"
                              checked={picked}
                              onChange={(e) =>
                                setManualChecked((prev) => {
                                  const next = new Set(prev)
                                  if (e.target.checked) next.add(r.key)
                                  else next.delete(r.key)
                                  return next
                                })
                              }
                              style={{
                                accentColor: "var(--color-brand)",
                                cursor: "pointer",
                                width: 15,
                                height: 15,
                              }}
                            />
                          </td>
                          <td style={smTd}>{r.subCategory}</td>
                          <td style={smTd}>{r.item}</td>
                          <td style={smTd}>{r.specialist}</td>
                          <td style={smTd}>{productNames.of(r.variety)}</td>
                          <td
                            style={{
                              ...smTd,
                              ...monoNum,
                              textAlign: "right",
                              fontWeight: 650,
                            }}
                          >
                            {formatCNY(Math.round(r.unitPrice * r.available))}
                          </td>
                        </tr>
                      )
                    })}
                    {manualRows.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          style={{
                            ...smTd,
                            textAlign: "center",
                            color: "#98A2B3",
                            padding: "24px 12px",
                          }}
                        >
                          没有符合条件的明细
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div style={{ display: "flex", alignItems: "center", marginTop: 10 }}>
                  <span style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>
                    回填后，勾选明细的「本次结算量」将置为其最大可结算量
                  </span>
                  <Button
                    variant="soft"
                    size="sm"
                    style={{ marginLeft: "auto" }}
                    disabled={manualChecked.size === 0}
                    onClick={() => {
                      const next = { ...qty }
                      manualChecked.forEach((key) => {
                        const row = rows.find((r) => r.key === key)
                        if (row) next[key] = row.available
                      })
                      setQty(next)
                      setCatFilter("全部")
                      setManualOpen(false)
                      setManualChecked(new Set())
                    }}
                  >
                    用勾选的数据回填至表格
                  </Button>
                </div>
              </div>
            )}
          </div>

          <style>{`
            .settle-table tbody tr:not(.picked):hover { background: #F9FAFB; }
            .settle-table tbody tr:last-child td { border-bottom: none; }
            .row-click tbody tr { cursor: pointer; }
            .row-click td input[type="number"] { cursor: text; }
          `}</style>
        </>
      ) : (
        <SettlementReceipt
          task={task}
          bill={{
            id: "settle-preview",
            no: previewNo,
            period: month,
            amount: totalAmount,
            status: "对账中",
            createdAt: madeAt,
            lines: stepTwoLines(),
          }}
          isSales={false}
          onConfirm={() => {}}
        />
      )}
    </Modal>
  )
}
