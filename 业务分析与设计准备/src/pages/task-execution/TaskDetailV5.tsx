import { providerDisplayText } from "../../utils/providerTerminology"
import { Fragment, useMemo, useState } from "react"
import { Button } from "../../components/Button"
import { AcceptanceTab } from "../../components/AcceptanceTab"
import { useAcceptance } from "../../context/AcceptanceContext"
import { Tag } from "../../components/StatusTag"
import { Modal } from "../../components/Modal"
import {
  chainLevelOfTask,
  formatCNY,
  remainingOfTask,
  useTaskData,
} from "../../context/TaskDataContext"
import { usePermission } from "../../context/PermissionContext"
import { useProductNames } from "../../hooks/useProductNames"
import { membershipsOfUser, membershipActive } from "../../data/cooperationModel"
import { useCooperationRevision } from "../../hooks/useServingBizScope"
import { isPharmaCoopStopped, StoppedCoopDetailBanner } from "../../components/ProviderCoopNotice"
import { reconStatusDisplay, taskStatusDisplay } from "../../constants"
import { validBills } from "../../domain/taskV4"
import { chainPathLabel } from "../../domain/taskV4"
import type {
  NavigateFn,
  ReportFile,
  ServiceItem,
  SettlementLine,
  Task,
  WorkgroupSplit,
  WorkloadAssign,
} from "../../types"
import { CompactValue, DetailStatus, TaskLifecycleBar } from "./TaskDetailChrome"
import { PersonalAllocationDetail, SettlementReceipt } from "./TaskDetailSubViews"
import {
  Info,
  Section,
  td,
  th,
  type DetailTab,
  type PersonalAllocationRow,
} from "./shared"

export function TaskDetailV5({
  task,
  tab,
  onTab,
  onClose,
  isSales,
  isProvider,
  onReview,
  onConfirmBill,
  onStartSettle,
  onConfirmTask,
  onUploadReport,
  onReuploadReport,
  onPreviewReport,
  reviewerName,
  addToast,
  onNavigate,
}: {
  task: Task
  tab: DetailTab
  onTab: (tab: DetailTab) => void
  onClose: () => void
  isSales: boolean
  isProvider: boolean
  onReview: () => void
  onConfirmBill: () => void
  onStartSettle?: () => void
  onConfirmTask?: () => void
  onUploadReport?: () => void
  onReuploadReport?: (report: ReportFile) => void
  onPreviewReport?: (report: ReportFile) => void
  reviewerName?: string
  addToast?: (msg: { type: "success" | "error" | "info" | "warning"; title: string; description?: string }) => void
  onNavigate?: NavigateFn
}) {
  const [allocationWorkGroup, setAllocationWorkGroup] = useState<string | null>(
    null,
  )
  // 结算单直接弹窗：只记单据 id，弹窗内容每次渲染从 displayBills 派生（确认/驳回后自动刷新）
  const [receiptBillId, setReceiptBillId] = useState<string | null>(null)
  // ── A11 在途旧单接手/改派（2026-11 §2）：服务商管理员转移失效经办人的未办待办 ──
  const { takeoverWorkload } = useTaskData()
  const { principal, users } = usePermission()
  const coopRevision = useCooperationRevision()
  const taskPharmaStopped = useMemo(() => {
    void coopRevision
    if (!isProvider || principal.realm !== "TENANT") return false
    return isPharmaCoopStopped(principal.tenantId, { pharmaName: task.holderPharma })
  }, [isProvider, principal, task.holderPharma, coopRevision])
  // 品种名称统一口径：详情里的品种显示「完整通用名（商品名）」；数据里的品种键不变
  const productNames = useProductNames()
  /** 本服务商有效成员名单：接手候选 + 经办人失效判定（冻结/离职/移除后即失效） */
  const providerActiveSpecialists = useMemo(() => {
    const names: string[] = []
    for (const u of users) {
      if (
        membershipsOfUser(u.id).some(
          (m) => m.tenantName === task.provider && membershipActive(m),
        )
      )
        names.push(u.name)
    }
    return names
  }, [users, task.provider])
  function handleTakeover(assignId: string, targetSpecialist: string) {
    const r = takeoverWorkload({
      taskId: task.id,
      assignId,
      targetSpecialist,
      operator: principal.name,
    })
    if (!r.ok) {
      addToast?.({ type: "error", title: "接手/改派失败", description: r.error })
      return
    }
    addToast?.({
      type: "success",
      title: "待办已转移",
      description: `已交给「${targetSpecialist}」办理；仅转移未办工作，已提交成果、历史组名与已审金额保留，不重复计量。`,
    })
  }
  const remain = remainingOfTask(task)
  const pendingUploadReports = task.reports.filter(
    (r) => r.status === "待上传",
  ).length
  const pendingReviewReports = task.reports.filter(
    (r) => r.status === "待审核",
  ).length
  const baseSplits = task.workgroupSplits.length
    ? task.workgroupSplits
    : (() => {
        // demo 兜底：按任务计划明细重造新结构拆分（工作组 × 品种 × 地区 × 业务）
        const demoGroups = ["工作组一", "工作组二", "工作组三"]
        return task.serviceItems.map((item, index) => ({
          id: `${task.id}-demo-${index + 1}`,
          workGroup: demoGroups[index % demoGroups.length],
          variety: item.variety,
          region: item.region,
          category: item.category,
          itemName: item.name,
          unitPrice: item.unitPrice,
          qty: item.qty,
          amount: item.amount,
        }))
      })()
  const periods = task.settlementPeriods.length
    ? task.settlementPeriods
    : [
        {
          id: `${task.id}-period-1`,
          name: "2026年8月",
          startDate: task.startDate,
          endDate: task.endDate,
        },
      ]
  // 操作记录 = 任务日志 + 成果验收批次混排（时间倒序；验收条目带级数·部门与驳回明细）
  const acceptancePackages = useAcceptance().packages
  const mergedLogRows = useMemo(() => {
    const ops = task.opsLogs.map((log) => ({
      id: log.id,
      time: log.time,
      operator: log.operator,
      role: log.role,
      action: log.action,
      detail: log.detail,
      acceptance: false,
    }))
    const batches = Object.values(acceptancePackages)
      .filter((p) => p.taskId === task.id)
      .flatMap((p) =>
        p.batches.map((b) => ({
          id: b.id,
          time: b.time,
          operator: b.reviewer,
          role: b.department === "成果验收" ? "成果验收" : `第 ${b.level} 级 · ${b.department}`,
          action: "成果验收",
          detail:
            `通过 ${b.passedCount} 条 / 驳回 ${b.rejectedCount} 条` +
            (b.rejections.length
              ? `；驳回：${b.rejections.map((rj) => `${rj.itemName}（${rj.reason}）`).join("；")}`
              : "") +
            (b.batchComment ? `；批次意见：${b.batchComment}` : ""),
          acceptance: true,
        })),
      )
    return [...ops, ...batches].sort((a, b) => b.time.localeCompare(a.time))
  }, [task.opsLogs, task.id, acceptancePackages])
  const tabs: { id: DetailTab; label: string; badge?: number }[] = [
    { id: "plan", label: "任务计划" },
    { id: "exec", label: "任务拆解" },
    {
      id: "report",
      label: "成果与验收",
      // 服务商关注待上传，药厂关注待验收
      badge: isProvider ? pendingUploadReports : pendingReviewReports,
    },
    { id: "settle", label: "结算周期与结算单" },
    { id: "log", label: "操作记录" },
  ]
  const splitWorkloads = (
    split: typeof baseSplits[number],
  ): PersonalAllocationRow[] => {
    const rows = task.workloadAssigns.filter(
      (row) => row.workGroup === split.workGroup,
    )
    return rows.length
      ? rows.map((row) => ({
          ...row,
          done: row.progress === "已完成" ? row.workload : 0,
        }))
      : [
          {
            id: `${split.id}-work-1`,
            specialist: "李四",
            itemName: "医院拜访",
            category: "市场推广服务",
            workload: 60,
            amount: Math.round(split.amount * 0.4),
            done: 42,
            progress: "未完成",
            completedAt: "2026-08-22 17:40",
          },
          {
            id: `${split.id}-work-2`,
            specialist: "李四",
            itemName: "区域市场分析报告",
            category: "分析报告服务",
            workload: 4,
            amount: Math.round(split.amount * 0.1),
            done: 3,
            progress: "未完成",
            completedAt: "2026-08-23 09:10",
          },
          {
            id: `${split.id}-work-3`,
            specialist: "王晨",
            itemName: "商业拜访",
            category: "市场推广服务",
            workload: 20,
            amount: Math.round(split.amount * 0.25),
            done: 16,
            progress: "未完成",
            completedAt: "2026-08-21 15:20",
          },
          {
            id: `${split.id}-work-4`,
            specialist: "赵敏",
            itemName: "药房拜访",
            category: "市场推广服务",
            workload: 80,
            amount: Math.round(split.amount * 0.25),
            done: 80,
            progress: "已完成",
            completedAt: "2026-08-19 18:00",
          },
        ]
  }
  const allocationSplit =
    baseSplits.find((split) => split.workGroup === allocationWorkGroup) ?? null
  const allocationRows = allocationSplit ? splitWorkloads(allocationSplit) : []
  const threeLevel = chainLevelOfTask(task) === "三级链"
  // 三级链：任务量直挂专员（无工作组层），拆解页签按专员聚合
  const specialistGroups = task.workloadAssigns
    .reduce<{ specialist: string; amount: number; rows: WorkloadAssign[] }[]>(
      (acc, a) => {
        const g = acc.find((x) => x.specialist === a.specialist)
        if (g) {
          g.amount += a.amount
          g.rows.push(a)
        } else
          acc.push({ specialist: a.specialist, amount: a.amount, rows: [a] })
        return acc
      },
      [],
    )
    .map((g) => ({
      ...g,
      varieties: [...new Set(g.rows.map((r) => r.variety))],
      regions: [...new Set(g.rows.map((r) => r.region))],
      done: g.rows.filter((r) => r.progress === "已完成").length,
      review: g.rows.filter((r) => r.progress === "待审核").length,
      todo: g.rows.filter((r) => r.progress === "未完成").length,
    }))
  const execGroups = baseSplits
    .reduce<{
      workGroup: string
      splits: WorkgroupSplit[]
      amount: number
      varieties: string[]
      regions: string[]
    }[]>((acc, s) => {
      const g = acc.find((x) => x.workGroup === s.workGroup)
      if (g) {
        g.splits.push(s)
        g.amount += s.amount
      } else
        acc.push({
          workGroup: s.workGroup,
          splits: [s],
          amount: s.amount,
          varieties: [s.variety],
          regions: [s.region],
        })
      return acc
    }, [])
    .map((g) => ({
      ...g,
      varieties: [...new Set(g.splits.map((s) => s.variety))],
      regions: [...new Set(g.splits.map((s) => s.region))],
    }))
  type SettleBillRow = {
    id: string
    no: string
    period: string
    amount: number
    status: string
    createdAt: string
    lines: SettlementLine[]
  }
  // 结算单行：仅真实结算单（演示假单机制已移除，空周期在页签内以「未发起」呈现）
  const displayBills: SettleBillRow[] = periods.flatMap((period) =>
    task.settlements
      .filter((bill) => bill.settlementPeriodId === period.id)
      .map((bill) => ({
        id: bill.id,
        no: bill.billNo,
        period: period.name,
        amount: bill.finalAmount,
        status: bill.voided ? "已驳回" : bill.confirmed ? "已确认" : "对账中",
        createdAt: bill.madeAt,
        lines: bill.lines,
      })),
  )
  // 结算单弹窗内容按 id 实时派生：确认 / 驳回后状态与金额自动刷新
  const receiptBill =
    receiptBillId === null
      ? null
      : displayBills.find((bill) => bill.id === receiptBillId) ?? null
  const businessAreas = ([
    { key: "promo", title: "市场推广服务", category: "市场推广服务" },
    {
      key: "analysis",
      title: "调研与报告一体化服务 · 分析报告服务",
      category: "分析报告服务",
    },
    {
      key: "surveyReport",
      title: "调研与报告一体化服务 · 调研问卷与分析服务",
      category: "问卷调研与分析服务",
    },
    {
      key: "dataReport",
      title: "调研与报告一体化服务 · 数据收集与报表提交服务",
      category: "数据收集与报表提交服务",
    },
  ] as const).map((area) => {
    const items = task.serviceItems.filter(
      (item) => item.category === area.category,
    )
    const grouped = new Map<string, {
      key: string
      name: string
      unit: string
      unitPrice: number
      qty: number
      amount: number
      details: ServiceItem[]
    }>()
    items.forEach((item) => {
      const key = `${item.name}|${item.unitPrice}|${item.unit}`
      const current = grouped.get(key) ?? {
        key,
        name: item.name,
        unit: item.unit,
        unitPrice: item.unitPrice,
        qty: 0,
        amount: 0,
        details: [],
      }
      current.qty += item.qty
      current.amount += item.amount
      current.details.push(item)
      grouped.set(key, current)
    })
    const rows = [...grouped.values()].map((row) => {
      const related = task.workloadAssigns.filter(
        (workload) =>
          workload.category === area.category && workload.itemName === row.name,
      )
      const completed = related
        .filter((workload) => workload.progress === "已完成")
        .reduce((sum, workload) => sum + workload.workload, 0)
      const settled = validBills(task)
        .flatMap((bill) => bill.lines)
        .filter(
          (line) =>
            line.serviceType === area.category && line.serviceItem === row.name,
        )
        .reduce((sum, line) => sum + line.actualAmount, 0)
      return {
        ...row,
        completed,
        settled,
        status:
          completed >= row.qty && row.qty > 0
            ? "已完成"
            : completed > 0
              ? "执行中"
              : "未开始",
      }
    })
    const quantity = rows.reduce((sum, row) => sum + row.qty, 0)
    const completed = rows.reduce((sum, row) => sum + row.completed, 0)
    return {
      ...area,
      rows,
      amount: rows.reduce((sum, row) => sum + row.amount, 0),
      quantity,
      completed,
    }
  }).filter((area) => area.rows.length > 0)

  return (
    <>
    <Modal
      open
      title={allocationSplit ? "个人分配任务明细" : `任务详情 · ${task.taskNo}`}
      onClose={onClose}
      width={1180}
      footer={
        <div
          style={{
            display: "flex",
            gap: 8,
            justifyContent: "flex-end",
            alignItems: "center",
          }}
        >
          {onConfirmTask && task.taskStatus === "待确认" && (
            <span
              style={{
                marginRight: "auto",
                fontSize: "var(--fs-12)",
                color: "#667085",
              }}
            >
              确认后任务进入执行中，任务计划与价目表快照将锁定
            </span>
          )}
          {onConfirmTask && task.taskStatus === "待确认" ? (
            <>
              <Button variant="outline" onClick={onClose}>
                取消
              </Button>
              <Button variant="primary" onClick={onConfirmTask}>
                确认任务
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>
              关闭
            </Button>
          )}
        </div>
      }
    >
      {allocationSplit ? (
        <PersonalAllocationDetail
          split={allocationSplit}
          task={task}
          rows={allocationRows}
          onBack={() => setAllocationWorkGroup(null)}
          canTakeover={isProvider}
          operatorName={principal.name}
          activeSpecialists={providerActiveSpecialists}
          onTakeover={handleTakeover}
        />
      ) : (
        <>
          {taskPharmaStopped && <StoppedCoopDetailBanner pharmaName={task.holderPharma ?? "该药厂"} />}
          <TaskLifecycleBar task={task} />
          <div
            style={{
              display: "flex",
              gap: 0,
              borderBottom: "1px solid var(--color-border)",
              marginBottom: 16,
            }}
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onTab(item.id)}
                style={{
                  position: "relative",
                  padding: "10px 15px",
                  border: "none",
                  borderBottom:
                    tab === item.id
                      ? "2px solid var(--color-brand)"
                      : "2px solid transparent",
                  background: "none",
                  color: tab === item.id ? "var(--color-brand)" : "#667085",
                  fontWeight: tab === item.id ? 650 : 500,
                  cursor: "pointer",
                }}
              >
                {item.label}
                {item.badge ? (
                  <span
                    style={{
                      marginLeft: 5,
                      minWidth: 17,
                      height: 17,
                      lineHeight: "17px",
                      display: "inline-block",
                      borderRadius: 9,
                      background: "#FEECEC",
                      color: "#C73A3A",
                      fontSize: "var(--fs-11)",
                    }}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {tab === "plan" && (
            <>
              <Section title="任务计划">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: 10,
                  }}
                >
                  <Info label="任务编号" value={task.taskNo} />
                  <Info
                    label="品种"
                    value={<CompactValue items={task.varieties.map(productNames.of)} />}
                  />
                  <Info label="服务提供方" value={task.provider} />
                  <Info
                    label="服务地区"
                    value={<CompactValue items={task.regions} limit={2} />}
                  />
                  <Info
                    label="推广时间"
                    value={`${task.startDate} ~ ${task.endDate}`}
                  />
                  <Info
                    label="任务状态"
                    value={
                      <DetailStatus
                        label={taskStatusDisplay(task.taskStatus, task.reconStatus).label}
                      />
                    }
                  />
                  <Info
                    label="对账状态"
                    value={
                      <DetailStatus label={reconStatusDisplay(task.reconStatus).label} />
                    }
                  />
                  <Info
                    label="预算金额"
                    value={
                      <strong
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      >
                        {formatCNY(task.planAmount)}
                      </strong>
                    }
                  />
                  <Info
                    label="已结算金额"
                    value={
                      <strong
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          color: "var(--color-brand)",
                        }}
                      >
                        {formatCNY(task.settledAmount)}
                      </strong>
                    }
                  />
                  <Info
                    label="剩余可结算金额"
                    value={
                      <strong
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          color: remain > 0 ? "#2F6BCE" : "var(--color-brand)",
                        }}
                      >
                        {formatCNY(remain)}
                      </strong>
                    }
                  />
                  <Info
                    label="创建人 / 创建时间"
                    value={`${task.createdBy} · ${task.createdAt}`}
                  />
                  <Info label="金额关系" value="剩余 = 预算 − 已结算" />
                  <Info
                    label="执行链"
                    value={
                      <span>
                        <Tag
                          label={chainLevelOfTask(task)}
                          color={threeLevel ? "info" : "brand"}
                        />{" "}
                        <span
                          style={{ fontSize: "var(--fs-12)", color: "#667085" }}
                        >
                          {chainPathLabel(task.chainSnapshot)}（创建时锁定）
                        </span>
                      </span>
                    }
                  />
                </div>
              </Section>
              {(task.questionnaireSnapshots?.length ?? 0) > 0 && (
                <>
                  <div style={{ height: 12 }} />
                  <Section
                    title="问卷计价快照"
                    subtitle="创建任务时锁定 · 之后修改问卷归属或价目不影响本任务"
                  >
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        tableLayout: "fixed",
                      }}
                    >
                      <thead>
                        <tr>
                          {[
                            "问卷",
                            "品种",
                            "计价方案",
                            "题目版本",
                            "对公单价",
                            "对私单价",
                          ].map((heading) => (
                            <th
                              key={heading}
                              style={
                                heading.includes("单价")
                                  ? { ...th, textAlign: "right" }
                                  : th
                              }
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {task.questionnaireSnapshots!.map((s) => (
                          <tr key={`${s.code}-${s.variety}`}>
                            <td style={td}>
                              <strong>{s.name}</strong>
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "var(--fs-11)",
                                  color: "#98A2B3",
                                }}
                              >
                                {s.code} · 填写对象 {s.audience} ·{" "}
                                {s.questions.length} 道题
                              </span>
                            </td>
                            <td style={td}>{productNames.of(s.variety)}</td>
                            <td style={td}>
                              {s.schemeName}
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "var(--fs-11)",
                                  color: "#98A2B3",
                                }}
                              >
                                按「{s.audience}」档位取价
                              </span>
                            </td>
                            <td style={td}>
                              V{s.version}
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "var(--fs-11)",
                                  color: "#98A2B3",
                                }}
                              >
                                {s.versionCreatedAt}
                              </span>
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                              }}
                            >
                              {formatCNY(s.prices.pub)}/份
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                                color: "#667085",
                              }}
                            >
                              {s.prices.priv === null
                                ? "—"
                                : `${formatCNY(s.prices.priv)}/份`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Section>
                </>
              )}
              <div style={{ height: 12 }} />
              {businessAreas.map((area) => (
                <div key={area.key} style={{ marginTop: 12 }}>
                  <Section
                    title={area.title}
                    subtitle={`分项金额 ${formatCNY(area.amount)}`}
                  >
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        tableLayout: "fixed",
                      }}
                    >
                      <thead>
                        <tr>
                          {[
                            "服务项目",
                            "标准单价",
                            "计划数量",
                            "计划金额",
                            "已完成数量",
                            "已结算金额",
                          ].map((heading) => (
                            <th
                              key={heading}
                              style={
                                heading.includes("金额") ||
                                heading.includes("数量")
                                  ? { ...th, textAlign: "right" }
                                  : th
                              }
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {area.rows.map((row) => (
                          <tr key={row.key}>
                            <td style={td}>
                              <strong>{row.name}</strong>
                            </td>
                            <td style={td}>
                              {formatCNY(row.unitPrice)}/{row.unit}
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                              }}
                            >
                              {row.qty}
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                                fontWeight: 650,
                              }}
                            >
                              {formatCNY(row.amount)}
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                              }}
                            >
                              {row.completed}
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                              }}
                            >
                              {formatCNY(row.settled)}
                            </td>
                          </tr>
                        ))}
                        {!area.rows.length && (
                          <tr>
                            <td colSpan={6} style={td}>
                              该服务模式暂无业务明细
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </Section>
                </div>
              ))}
            </>
          )}

          {tab === "exec" &&
            (threeLevel ? (
              <Section
                title="任务分配"
                subtitle="三级链任务：工作量由服务提供方直接分配给服务专员（不经工作组，不适用工作组组长承接规则）"
              >
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {["服务专员", "品种", "地区", "金额合计", "执行进度"].map(
                        (heading) => (
                          <th
                            key={heading}
                            style={
                              heading.includes("金额")
                                ? { ...th, textAlign: "right" }
                                : th
                            }
                          >
                            {heading}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {specialistGroups.map((g) => (
                      <tr key={g.specialist}>
                        <td style={td}>
                          <strong>{g.specialist}</strong>
                          <div
                            style={{
                              fontSize: "var(--fs-11)",
                              color: "#98A2B3",
                              marginTop: 2,
                            }}
                          >
                            {g.rows.length} 条任务量
                          </div>
                        </td>
                        <td style={td}>
                          <CompactValue items={g.varieties.map(productNames.of)} />
                        </td>
                        <td style={td}>
                          <CompactValue items={g.regions} />
                        </td>
                        <td
                          style={{
                            ...td,
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono', monospace",
                            fontWeight: 650,
                          }}
                        >
                          {formatCNY(g.amount)}
                        </td>
                        <td style={td}>
                          <Tag
                            label={`已完成 ${g.done} / 待审核 ${g.review} / 未完成 ${g.todo}`}
                            color={
                              g.done === g.rows.length
                                ? "success"
                                : g.review > 0
                                  ? "warning"
                                  : "default"
                            }
                          />
                        </td>
                      </tr>
                    ))}
                    {!specialistGroups.length && (
                      <tr>
                        <td colSpan={5} style={td}>
                          尚未分配任务量
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Section>
            ) : (
              <Section title="任务拆解" subtitle="按工作组聚合展示拆解记录">
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {["工作组", "品种", "地区", "金额合计", "操作"].map(
                        (heading) => (
                          <th
                            key={heading}
                            style={
                              heading.includes("金额")
                                ? { ...th, textAlign: "right" }
                                : th
                            }
                          >
                            {heading}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {execGroups.map((group) => {
                      return (
                        <Fragment key={group.workGroup}>
                          <tr>
                            <td style={td}>
                              <strong>{group.workGroup}</strong>
                              <div
                                style={{
                                  fontSize: "var(--fs-11)",
                                  color: "#98A2B3",
                                  marginTop: 2,
                                }}
                              >
                                {group.splits.length} 条业务明细
                              </div>
                            </td>
                            <td style={td}>
                              <CompactValue items={group.varieties.map(productNames.of)} />
                            </td>
                            <td style={td}>
                              <CompactValue items={group.regions} />
                            </td>
                            <td
                              style={{
                                ...td,
                                textAlign: "right",
                                fontFamily: "'JetBrains Mono', monospace",
                                fontWeight: 650,
                              }}
                            >
                              {formatCNY(group.amount)}
                            </td>
                            <td style={td}>
                              <div
                                style={{
                                  display: "flex",
                                  flexWrap: "wrap",
                                  gap: 6,
                                }}
                              >
                                <Button
                                  variant="soft"
                                  size="sm"
                                  onClick={() =>
                                    setAllocationWorkGroup(group.workGroup)
                                  }
                                >
                                  个人分配任务明细
                                </Button>
                              </div>
                            </td>
                          </tr>
                        </Fragment>
                      )
                    })}
                    {!execGroups.length && (
                      <tr>
                        <td colSpan={5} style={td}>
                          尚未拆分任务包
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Section>
            ))}

          {tab === "report" && (
            <AcceptanceTab
              task={task}
              isSales={isSales}
              isProvider={isProvider}
              reviewerName={reviewerName ?? "—"}
              navigate={onNavigate}
              addToast={addToast ?? (() => {})}
              onPreviewReport={onPreviewReport}
              onUploadReport={
                isProvider && task.taskStatus === "执行中" ? onUploadReport : undefined
              }
              onGoSettle={() => onTab("settle")}
            />
          )}

          {tab === "settle" && (
            <Section
              title="结算周期与结算单"
              subtitle="结算单按周期平铺，点击「查看结算单」直接打开单据"
            >
              {periods.map((period) => {
                const bills = displayBills.filter(
                  (bill) => bill.period === period.name,
                )
                const due = Math.round(task.planAmount / periods.length)
                const settled = bills
                  .filter((bill) => ["已确认", "已完成"].includes(bill.status))
                  .reduce((sum, bill) => sum + bill.amount, 0)
                return (
                  <div
                    key={period.id}
                    style={{
                      border: "1px solid var(--color-border)",
                      borderRadius: 8,
                      overflow: "hidden",
                      background: "#fff",
                      marginBottom: 16,
                    }}
                  >
                    {/* 周期分组头：时间段为主标识，月份降为小字；小计随真实结算单汇总 */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "10px 16px",
                        background: "#F8FAFC",
                        borderBottom: bills.length
                          ? "1px solid var(--color-border)"
                          : undefined,
                      }}
                    >
                      <strong style={{ fontSize: "var(--fs-13)" }}>
                        {period.startDate} ~ {period.endDate}
                      </strong>
                      <span style={{ fontSize: "var(--fs-11)", color: "#98A2B3" }}>
                        {period.name}
                      </span>
                      <span
                        style={{
                          marginLeft: "auto",
                          display: "flex",
                          alignItems: "center",
                          gap: 14,
                          fontSize: "var(--fs-12)",
                          color: "#667085",
                        }}
                      >
                        <span>
                          应结算
                          <span
                            className="font-mono-nums"
                            style={{ marginLeft: 4, color: "#1F2937", fontWeight: 600 }}
                          >
                            {formatCNY(due)}
                          </span>
                        </span>
                        <span>
                          已结算
                          <span
                            className="font-mono-nums"
                            style={{ marginLeft: 4, color: "#1F2937", fontWeight: 600 }}
                          >
                            {formatCNY(Math.min(due, settled))}
                          </span>
                        </span>
                        <span>
                          待结算
                          <span
                            className="font-mono-nums"
                            style={{ marginLeft: 4, color: due - settled > 0 ? "#C77A16" : "#1F2937", fontWeight: 600 }}
                          >
                            {formatCNY(Math.max(0, due - settled))}
                          </span>
                        </span>
                      </span>
                    </div>
                    {bills.length ? (
                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead>
                          <tr>
                            {["结算单编号", "结算金额", "对账状态", "创建时间", "操作"].map(
                              (heading) => (
                                <th
                                  key={heading}
                                  style={
                                    heading.includes("金额")
                                      ? { ...th, textAlign: "right" }
                                      : th
                                  }
                                >
                                  {heading}
                                </th>
                              ),
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {bills.map((bill) => (
                            <tr key={bill.id}>
                              <td style={{ ...td, fontWeight: 600 }}>{bill.no}</td>
                              <td
                                className="font-mono-nums"
                                style={{ ...td, textAlign: "right", fontWeight: 650 }}
                              >
                                {formatCNY(bill.amount)}
                              </td>
                              <td style={td}>
                                <DetailStatus label={bill.status} />
                              </td>
                              <td style={td}>{bill.createdAt}</td>
                              <td style={td}>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setReceiptBillId(bill.id)}
                                >
                                  查看结算单
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "12px 16px",
                          fontSize: "var(--fs-13)",
                          color: "#98A2B3",
                        }}
                      >
                        未发起结算
                        {isProvider && task.taskStatus === "执行中" && onStartSettle && (
                          <Button variant="outline" size="sm" onClick={onStartSettle}>
                            去发起结算
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </Section>
          )}

          {tab === "log" && (
            <Section title="操作记录" subtitle="任务操作日志与成果验收批次混排，按时间倒序">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["时间", "操作人", "角色", "动作", "说明"].map(
                      (heading) => (
                        <th key={heading} style={th}>
                          {heading}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {mergedLogRows.map((row) =>
                    row.acceptance ? (
                      <tr key={row.id} style={{ background: "#F7FBF9" }}>
                        <td style={{ ...td, whiteSpace: "nowrap", borderLeft: "3px solid var(--color-brand)" }}>{row.time}</td>
                        <td style={td}>{row.operator}</td>
                        <td style={td}>{providerDisplayText(row.role)}</td>
                        <td style={td}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Tag label="验收" color="brand" />
                            {row.action}
                          </span>
                        </td>
                        <td style={{ ...td, color: "#374151" }}>{row.detail}</td>
                      </tr>
                    ) : (
                      <tr key={row.id}>
                        <td style={td}>{row.time}</td>
                        <td style={td}>{row.operator}</td>
                        <td style={td}>{providerDisplayText(row.role)}</td>
                        <td style={td}>{row.action}</td>
                        <td style={td}>{row.detail}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </Section>
          )}
        </>
      )}
    </Modal>
      {/* 结算单弹窗：平铺行点「查看结算单」直接打开，不再下钻展开；内容随任务数据实时派生 */}
      {receiptBill && (
        <Modal
          open
          title={`结算单 · ${receiptBill.no}`}
          onClose={() => setReceiptBillId(null)}
          width={960}
        >
          <SettlementReceipt
            task={task}
            bill={receiptBill}
            isSales={isSales}
            onConfirm={onConfirmBill}
          />
        </Modal>
      )}
    </>
  )
}
