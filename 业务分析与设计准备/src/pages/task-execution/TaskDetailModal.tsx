import { hasPromoItems, progressCountOf, remainingOfTask } from "../../context/TaskDataContext"
import type { NavigateFn, ReportFile, Task } from "../../types"
import { TaskDetailV5 } from "./TaskDetailV5"
import type { DetailTab } from "./shared"

// ─── 任务详情：固定步骤条 + 页签 ───

function stepStateOf(
  task: Task,
): {
  steps: { label: string; owner: string; status: "done" | "current" | "todo" }[]
  currentLabel: string
} {
  const promo = hasPromoItems(task)
  const assigns = task.workloadAssigns
  const { done, review, todo } = progressCountOf(task)
  const remain = remainingOfTask(task)
  const reportPassed = task.reports.some((r) => r.status === "通过")

  const confirm: "done" | "current" | "todo" =
    task.taskStatus === "待确认"
      ? "current"
      : task.taskStatus === "已撤销"
        ? "todo"
        : "done"
  const assign: "done" | "current" | "todo" =
    task.taskStatus === "待确认" || task.taskStatus === "已撤销"
      ? "todo"
      : !promo || assigns.length > 0 || task.taskStatus === "已结算"
        ? "done"
        : "current"
  const execute: "done" | "current" | "todo" =
    assign !== "done"
      ? "todo"
      : task.taskStatus === "已结算"
        ? "done"
        : promo
          ? review + todo === 0 && (done > 0 || task.settlements.length > 0)
            ? "done"
            : "current"
          : reportPassed
            ? "done"
            : "current"
  const settle: "done" | "current" | "todo" =
    task.taskStatus === "已结算"
      ? "done"
      : task.reconStatus === "对账中"
        ? "current"
        : execute !== "done"
          ? "todo"
          : remain > 0
            ? "current"
            : "done"

  const steps = [
    { label: "发包", owner: "药厂", status: "done" as const },
    { label: "确认", owner: "服务提供方", status: confirm },
    {
      label: "执行分配",
      owner: promo ? "服务提供方 / 工作组" : "—",
      status: assign,
    },
    {
      label: "执行完成",
      owner: promo ? "服务专员" : "服务提供方",
      status: execute,
    },
    {
      label: "结算",
      owner:
        settle === "current" && task.reconStatus === "对账中"
          ? "药厂"
          : "服务提供方 → 药厂",
      status: settle,
    },
  ]
  const currentStep = steps.find((s) => s.status === "current")
  return {
    steps,
    currentLabel: currentStep
      ? `当前卡点：${currentStep.label}（${currentStep.owner}）`
      : task.taskStatus === "已撤销"
        ? "任务已撤销"
        : "全部步骤已完成",
  }
}

export function TaskDetailModal({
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
  task: Task | null
  tab: DetailTab
  onTab: (t: DetailTab) => void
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
  if (!task) return null
  return (
    <TaskDetailV5
      task={task}
      tab={tab}
      onTab={onTab}
      onClose={onClose}
      isSales={isSales}
      isProvider={isProvider}
      onReview={onReview}
      onConfirmBill={onConfirmBill}
      onStartSettle={onStartSettle}
      onConfirmTask={onConfirmTask}
      onUploadReport={onUploadReport}
      onReuploadReport={onReuploadReport}
      onPreviewReport={onPreviewReport}
      reviewerName={reviewerName ?? "—"}
      addToast={addToast ?? (() => {})}
      onNavigate={onNavigate}
    />
  )
}
