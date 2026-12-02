import { Fragment, useMemo, useState } from "react"
import { RefreshCw } from "lucide-react"
import { useAcceptance } from "../../context/AcceptanceContext"
import { Tag } from "../../components/StatusTag"
import { visitRecords } from "../../data/mockData"
import { packageMonths, packageKey } from "../../data/acceptanceData"
import type { Task } from "../../types"

export function CompactValue({
  items,
  limit = 1,
}: {
  items: string[]
  limit?: number
}) {
  const [open, setOpen] = useState(false)
  const visible = items.slice(0, limit)
  const more = items.length - visible.length
  return (
    <div>
      <span>{visible.join("、") || "—"}</span>
      {more > 0 && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          style={{
            marginLeft: 6,
            border: "none",
            background: "#EBF2FE",
            color: "#2F6BCE",
            borderRadius: 10,
            padding: "1px 7px",
            cursor: "pointer",
            fontSize: "var(--fs-11)",
          }}
        >
          +{more}
        </button>
      )}
      {open && (
        <div
          style={{
            marginTop: 7,
            padding: "8px 10px",
            borderRadius: 6,
            background: "#F9FAFB",
            color: "#475467",
            fontSize: "var(--fs-12)",
            lineHeight: 1.7,
          }}
        >
          {items.join("、")}
        </div>
      )}
    </div>
  )
}

export function DetailStatus({ label }: { label: string }) {
  const color: Record<string, "default" | "brand" | "info" | "success" | "warning" | "danger"> =
    {
      执行中: "info",
      对账中: "info",
      待确认: "warning",
      待审核: "warning",
      待对账: "warning",
      已通过: "success",
      已对账: "success",
      已确认: "success",
      已完成: "success",
      待开票: "warning",
      待付款: "warning",
      已退回: "danger",
      已驳回: "danger",
      待提交: "default",
      待上传: "default",
      "—": "default",
    }
  return <Tag label={label} color={color[label] ?? "default"} />
}

type LifecycleViewId = "stage4" | "stage5" | "loop" | "stage6"

const LIFECYCLE_STEP_NAMES = [
  "药厂发包",
  "服务提供方承接",
  "任务拆解下发",
  "任务执行中",
  "结算确认",
  "结算完结",
]

const LIFECYCLE_VIEWS: {
  id: LifecycleViewId
  label: string
  stage: number
  loop?: boolean
}[] = [
  { id: "stage4", label: "阶段 4 · 执行中", stage: 4 },
  { id: "stage5", label: "阶段 5 · 第 1 次结算确认", stage: 5 },
  { id: "loop", label: "循环 · 第 2 次结算继续执行", stage: 4, loop: true },
  { id: "stage6", label: "阶段 6 · 结算完结归档", stage: 6 },
]

function taskLifecycleStage(task: Task): number {
  if (task.taskStatus === "已结算") return 6
  if (
    task.settlements.length > 0 ||
    task.opsLogs.some((log) => log.action === "发起结算" || log.action === "结算确认")
  ) {
    return 5
  }
  if (task.taskStatus === "执行中") {
    return task.workgroupSplits.length > 0 || task.workloadAssigns.length > 0 ? 4 : 3
  }
  return 2
}

function taskLifecycleTimes(task: Task): string[] {
  const day = (value?: string) => (value ? value.slice(0, 10) : "")
  const logDay = (actions: string[]) => {
    const log = task.opsLogs.find((item) => actions.includes(item.action))
    return log ? day(log.time) : ""
  }
  const t1 = logDay(["创建任务"]) || day(task.createdAt)
  const t2 = logDay(["确认任务"])
  const t3 = logDay(["分配任务量"]) || t2
  const unsettledPeriod = task.settlementPeriods.find(
    (period) =>
      !task.settlements.some(
        (bill) => bill.settlementPeriodId === period.id && bill.confirmed && !bill.voided,
      ),
  )
  const planned = [
    day(task.createdAt) || day(task.startDate),
    day(task.startDate),
    day(task.startDate),
    day(task.startDate),
    unsettledPeriod?.endDate || day(task.endDate),
    day(task.endDate),
  ]
  const actual = [t1, t2, t3, t3, logDay(["发起结算", "结算确认"]), logDay(["结算完结"])]
  return actual.map((value, index) => value || planned[index] || "")
}

export function TaskLifecycleBar({ task }: { task: Task }) {
  const { config: acceptConfig, packages: acceptPackages } = useAcceptance()
  const realStage = useMemo(() => taskLifecycleStage(task), [task])
  const times = useMemo(() => taskLifecycleTimes(task), [task])
  // 成果验收部门确认节点：任务有材料包时插在「任务执行中」与「结算确认」之间（X 部门确认——X 部门确认）
  const acceptNodes = useMemo(() => {
    const months = packageMonths(
      visitRecords.filter(r => r.taskId === task.id),
      task.reports,
    )
    const month = months[0]
    if (!month) return []
    const pkg = acceptPackages[packageKey(task.id, month)]
    const monthPromos = visitRecords.filter(r => r.taskId === task.id && r.visitDate.slice(0, 7) === month)
    const monthReports = task.reports.filter(r => (r.serviceMonth ?? "") === month)
    const states = [...monthPromos.map(r => pkg?.items[r.id]), ...monthReports.map(r => pkg?.items[r.id])]
    if (!states.length) return []
    const levels = acceptConfig.levels
    // 当前级 = 待决条目的最小下一级（整改中不阻塞级推进）；无待决 = 各级本轮均已审毕
    const currentLevel =
      states.reduce<number | null>((acc, s) => {
        if (!s || s.rectifying || s.passedLevels >= levels) return acc
        const need = s.passedLevels + 1
        return acc === null || need < acc ? need : acc
      }, null)
    const allPassed = states.every(s => s && !s.rectifying && s.passedLevels >= levels)
    return Array.from({ length: levels }, (_, i) => i + 1).map(lv => ({
      label: acceptConfig.levels <= 1 ? "成果验收" : `${acceptConfig.departments[lv - 1] ?? "—"}验收`,
      state: (allPassed || (currentLevel !== null && lv < currentLevel)
        ? "done"
        : currentLevel === lv
          ? "current"
          : currentLevel === null
            ? "done"
            : "future") as "done" | "current" | "future",
      level: lv,
    }))
  }, [task.id, task.reports, acceptPackages, acceptConfig])
  const [viewId, setViewId] = useState<LifecycleViewId | null>(() =>
    realStage >= 4
      ? (LIFECYCLE_VIEWS.find((view) => view.stage === realStage && !view.loop)?.id ?? null)
      : null,
  )
  const activeView = LIFECYCLE_VIEWS.find((view) => view.id === viewId)
  const activeStage = activeView ? activeView.stage : realStage
  const loopBadge = Boolean(activeView?.loop)
  // 结算确认等待中的当前节点用琥珀黄（等待/审核语义），执行与完结阶段用品牌绿
  const amberCurrent = activeStage === 5

  return (
    <div
      style={{
        border: "1px solid var(--color-border)",
        borderRadius: 8,
        background: "var(--color-surface)",
        padding: "12px 16px 16px",
        marginBottom: 16,
      }}
    >
      <style>{`@keyframes taskLifecyclePulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.8;transform:scale(1.08)}}`}</style>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: 12,
          borderBottom: "1px solid var(--color-border)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "var(--color-brand)",
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: "var(--fs-12)",
              fontWeight: 600,
              letterSpacing: "0.08em",
              color: "var(--color-text-3)",
            }}
          >
            业务生命周期状态模拟
          </span>
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 2,
            padding: 3,
            background: "var(--color-canvas)",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
          }}
        >
          {LIFECYCLE_VIEWS.map((view) => {
            const active = viewId === view.id
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => setViewId(view.id)}
                style={{
                  border: "none",
                  cursor: "pointer",
                  padding: "5px 10px",
                  borderRadius: 6,
                  fontSize: "var(--fs-12)",
                  background: active ? "var(--color-surface)" : "transparent",
                  color: active ? "var(--color-brand)" : "var(--color-text-2)",
                  fontWeight: active ? 650 : 500,
                  boxShadow: active ? "0 1px 3px rgba(16, 24, 40, 0.12)" : "none",
                }}
              >
                {view.label}
              </button>
            )
          })}
        </div>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${6 + acceptNodes.length}, minmax(0, 1fr))`,
          gap: 4,
          padding: "20px 8px 0",
        }}
      >
        {LIFECYCLE_STEP_NAMES.map((name, index) => {
          const stepNo = index + 1
          const displayNo = acceptNodes.length ? (index <= 2 ? index + 1 : index) : stepNo
          const done = stepNo < activeStage
          const current = stepNo === activeStage
          const date = times[index]
          return (
            <Fragment key={name}>
            {index === 3 && acceptNodes.length > 0 ? (
              acceptNodes.map(node => (
                <div
                  key={`${node.label}${node.level}`}
                  style={{
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    textAlign: "center",
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      left: "50%",
                      top: 15,
                      width: "100%",
                      height: 2,
                      background: node.state !== "future" ? "var(--color-brand)" : "var(--color-border)",
                    }}
                  />
                  <span
                    style={{
                      position: "relative",
                      zIndex: 1,
                      width: 32,
                      height: 32,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "var(--fs-12)",
                      fontWeight: 700,
                      ...(node.state === "done"
                        ? { background: "var(--color-brand)", color: "#fff" }
                        : node.state === "current"
                          ? {
                              background: "var(--color-brand)",
                              color: "#fff",
                              boxShadow: "0 0 0 4px var(--color-brand-subtle)",
                              animation: "taskLifecyclePulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                            }
                          : {
                              background: "var(--color-table-stripe)",
                              border: "1px solid var(--color-border)",
                              color: "var(--color-text-3)",
                            }),
                    }}
                  >
                    {node.state === "done" ? "✓" : node.level}
                  </span>
                  <div
                    style={{
                      position: "relative",
                      zIndex: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      marginTop: 10,
                    }}
                  >
                    <span
                      style={{
                        fontSize: "var(--fs-12)",
                        fontWeight: node.state === "current" ? 650 : 500,
                        color:
                          node.state === "current"
                            ? "var(--color-brand)"
                            : node.state === "done"
                              ? "var(--color-text-1)"
                              : "var(--color-text-3)",
                      }}
                    >
                      {node.label}
                    </span>
                    {node.state === "current" && (
                      <span
                        style={{
                          background: "var(--color-brand-subtle)",
                          color: "var(--color-brand)",
                          fontSize: "var(--fs-10)",
                          fontWeight: 500,
                          padding: "1px 6px",
                          borderRadius: 4,
                          whiteSpace: "nowrap",
                        }}
                      >
                        待验收
                      </span>
                    )}
                  </div>
                  {node.state !== "current" && (
                    <span style={{ marginTop: 3, fontSize: "var(--fs-11)", color: "var(--color-text-3)" }}>
                      {node.state === "done" ? "已通过" : `第 ${node.level} 级`}
                    </span>
                  )}
                </div>
              ))
            ) : (
            <div
              style={{
                position: "relative",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
              }}
            >
              {stepNo < LIFECYCLE_STEP_NAMES.length && (
                <span
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: 15,
                    width: "100%",
                    height: 2,
                    background:
                      stepNo < activeStage ? "var(--color-brand)" : "var(--color-border)",
                  }}
                />
              )}
              <span
                style={{
                  position: "relative",
                  zIndex: 1,
                  width: 32,
                  height: 32,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "var(--fs-12)",
                  fontWeight: 700,
                  ...(done
                    ? { background: "var(--color-brand)", color: "#fff" }
                    : current
                      ? {
                          background: amberCurrent ? "#F59E0B" : "var(--color-brand)",
                          color: "#fff",
                          boxShadow: amberCurrent
                            ? "0 0 0 4px rgba(245, 158, 11, 0.2)"
                            : "0 0 0 4px var(--color-brand-subtle)",
                          animation:
                            "taskLifecyclePulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                        }
                      : {
                          background: "var(--color-table-stripe)",
                          border: "1px solid var(--color-border)",
                          color: "var(--color-text-3)",
                        }),
                }}
              >
                {done ? (
                  "✓"
                ) : current && loopBadge ? (
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    {stepNo}
                    <RefreshCw size={11} strokeWidth={2.5} />
                  </span>
                ) : (
                  stepNo
                )}
              </span>
              <div
                style={{
                  position: "relative",
                  zIndex: 1,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  marginTop: 10,
                }}
              >
                <span
                  style={{
                    fontSize: "var(--fs-12)",
                    fontWeight: current ? 650 : 500,
                    color: current
                      ? amberCurrent
                        ? "var(--color-warning-fg)"
                        : "var(--color-brand)"
                      : done
                        ? "var(--color-text-1)"
                        : "var(--color-text-3)",
                  }}
                >
                  {displayNo}. {name}
                </span>
                {current && (
                  <span
                    style={{
                      background: amberCurrent
                        ? "var(--color-warning-bg)"
                        : "var(--color-brand-subtle)",
                      color: amberCurrent ? "var(--color-warning-fg)" : "var(--color-brand)",
                      fontSize: "var(--fs-10)",
                      fontWeight: 500,
                      padding: "1px 6px",
                      borderRadius: 4,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {loopBadge ? "第2期循环" : "当前"}
                  </span>
                )}
              </div>
              {!current && (
                <span
                  style={{
                    marginTop: 3,
                    fontSize: "var(--fs-11)",
                    color: "var(--color-text-3)",
                  }}
                >
                  {date || "—"}
                </span>
              )}
            </div>
            )}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}
