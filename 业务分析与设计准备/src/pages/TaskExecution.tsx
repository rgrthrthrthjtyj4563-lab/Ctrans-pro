import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  Bell,
  Plus,
  Eye,
  ShieldOff,
} from "lucide-react"
import { PageHeader } from "../components/PageHeader"
import { FilterBar } from "../components/FilterBar"
import { Button } from "../components/Button"
import { useAcceptance } from "../context/AcceptanceContext"
import { useAcceptanceReviewer } from "../hooks/useAcceptanceReviewer"
import { Tag } from "../components/StatusTag"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { BatchCreateTaskPage } from "../components/BatchCreateTaskPage"
import { EmptyState } from "../components/EmptyState"
import { Pagination } from "../components/Pagination"
import {
  chainLevelOfTask,
  displayStatusOf,
  formatCNY,
  formatCoverage,
  hasPromoItems,
  progressCountOf,
  remainingOfTask,
  useTaskData,
} from "../context/TaskDataContext"
import { usePermission } from "../context/PermissionContext"
import { membershipsOfUser, membershipActive } from "../data/cooperationModel"
import { NO_BIZ_SCOPE_TITLE, noBizScopeDescription, useServingScope } from "../hooks/useServingBizScope"
import {
  NO_REGION_SCOPE_DESCRIPTION,
  NO_REGION_SCOPE_TITLE,
  usePharmaRegionScope,
} from "../hooks/usePharmaRegionScope"
import { RECON_STATUS_OPTIONS, reconStatusDisplay, taskStatusDisplay } from "../constants"
import {
  canCompleteSettlement,
  canRollbackComplete,
  canUnconfirmProvider,
  latestValidBill,
} from "../domain/taskV4"
import { providers } from "../data/mockData"
import { useProductNames, varietyNameOptions } from "../hooks/useProductNames"
import { pendingLevelOf } from "../data/acceptanceData"
import type { ReportFile, Task } from "../types"
import {
  PAGE_SIZE,
  STATUS_TABS,
  STATUS_TAB_TONE,
  pendingReportCount,
  td,
  th,
  type DetailTab,
  type Props,
} from "./task-execution/shared"
import { TaskDetailModal } from "./task-execution/TaskDetailModal"
import { SplitModal } from "./task-execution/SplitModal"
import { SettleModal } from "./task-execution/SettleModal"
import { ConfirmBillModal } from "./task-execution/ConfirmBillModal"
import {
  AttachmentPreviewModal,
  HistoryModal,
  ReportUploadModal,
  ReviewModal,
  VoucherModal,
} from "./task-execution/AuxiliaryModals"

export { TaskDetailModal } from "./task-execution/TaskDetailModal"
export type { DetailTab } from "./task-execution/shared"

export function TaskExecution({
  addToast,
  currentRole,
  navFocus,
  navigate,
}: Props) {
  const ctx = useTaskData()
  const { principal } = usePermission()
  // 品种名称统一口径：列表 / 筛选用「完整通用名（商品名）」显示；任务数据的品种键不变
  const names = useProductNames()
  const { config: acceptCfg, packageOf: acceptPkgOf, reviewBatch: acceptReviewBatch } = useAcceptance()
  const acceptReviewer = useAcceptanceReviewer()
  // 2026-11 工作组体系下线：不再存在「无有效组长禁止下派」拦截——
  // 服务商内部承接直接面向服务商管理员、部门负责人或直达服务专员。
  const {
    tasks,
    varieties,
    revokeTask,
    confirmTask,
    unconfirmProvider,
    splitToSpecialists,
    authorizedSubTargets,
    uploadReport,
    reuploadReport,
    reviewReport,
    startSettlement,
    confirmSettlement,
    completeSettlement,
    uploadPaymentVoucher,
    rollbackStartSettlement,
    rollbackConfirmSettlement,
    rollbackCompleteSettlement,
  } = ctx

  // 按钮与数据分支口径（2026-09-15）：按租户类型 + 当前角色页面权限判定，
  // 不再使用旧角色名称字符串硬编码
  const { can: canAction, users } = usePermission()
  const isProvider = principal.realm === 'TENANT' && principal.tenantKind === 'provider'
  const isSales = principal.realm === 'TENANT' && principal.tenantKind === 'pharma' && canAction('task-dispatch', 'edit')
  // 本服务商有效成员（§2 合资格人员）：四级链在途旧单直达分派与接手/改派共用同一候选口径
  const providerActiveSpecialists = useMemo(() => {
    if (principal.realm !== 'TENANT') return []
    return users
      .filter((u) =>
        membershipsOfUser(u.id).some(
          (m) => m.tenantId === principal.tenantId && membershipActive(m),
        ),
      )
      .map((u) => u.name)
  }, [principal, users])

  const [filters, setFilters] = useState<Record<string, string>>({})
  const [applied, setApplied] = useState<Record<string, string>>({})
  // 任务状态页签："" = 全部；与筛选栏其余条件叠加生效
  const [statusTab, setStatusTab] = useState<string>("")
  const [page, setPage] = useState(1)
  const [highlightId, setHighlightId] = useState<string | undefined>(
    navFocus?.taskId,
  )
  // navFocus 跨页签定位：仅在 taskId 变化的那一拍切页签，tasks 后续更新不回抢用户所选页签
  const syncedFocusId = useRef<string | undefined>(undefined)

  const [createOpen, setCreateOpen] = useState(false)
  const [detail, setDetail] = useState<Task | null>(null)
  const [tab, setTab] = useState<DetailTab>("plan")

  const [revokeTarget, setRevokeTarget] = useState<Task | null>(null)
  const [unconfirmTarget, setUnconfirmTarget] = useState<Task | null>(null)
  const [completeTarget, setCompleteTarget] = useState<Task | null>(null)
  const [rollbackStartTarget, setRollbackStartTarget] = useState<Task | null>(
    null,
  )
  const [rollbackConfirmTarget, setRollbackConfirmTarget] =
    useState<Task | null>(null)
  const [rollbackCompleteTarget, setRollbackCompleteTarget] =
    useState<Task | null>(null)
  const [splitTask, setSplitTask] = useState<Task | null>(null)
  const [settleTask, setSettleTask] = useState<Task | null>(null)
  const [confirmBillTask, setConfirmBillTask] = useState<Task | null>(null)
  const [historyTask, setHistoryTask] = useState<Task | null>(null)
  const [voucherTask, setVoucherTask] = useState<Task | null>(null)
  const [reportUploadTask, setReportUploadTask] = useState<Task | null>(null)
  const [uploadEditing, setUploadEditing] = useState<ReportFile | null>(null)
  const [reviewTask, setReviewTask] = useState<Task | null>(null)
  // 附件在线预览：记 taskId+reportId，渲染时从最新 tasks 解析，保证预览的是当前版本
  const [previewRef, setPreviewRef] = useState<{
    taskId: string
    reportId: string
  } | null>(null)
  const previewReport = previewRef
    ? (tasks
        .find((t) => t.id === previewRef.taskId)
        ?.reports.find((r) => r.id === previewRef.reportId) ?? null)
    : null

  useEffect(() => {
    if (navFocus?.taskId) {
      setHighlightId(navFocus.taskId)
      const t = tasks.find((x) => x.id === navFocus.taskId)
      if (t && syncedFocusId.current !== navFocus.taskId) {
        syncedFocusId.current = navFocus.taskId
        // 定位任务可能不在当前页签内：切到其所属状态页签并回到第 1 页，保证高亮行可见
        setStatusTab(t.taskStatus)
        setPage(1)
      }
      // 直开详情也必须过会话范围（区域/业务范围）：不能通过链接绕过可见性（2026-10-27 §五.2）
      if (t && taskInSessionScope(t)) setDetail(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navFocus?.taskId, tasks])

  const live = (t: Task | null) =>
    t ? (tasks.find((x) => x.id === t.id) ?? t) : null

  // 统一过滤口径（P0-C）：服务商 = 当前服务商 + 当前服务药厂 + 已授权品种 + 派生区域，
  // 范围失效默认拒绝；药厂会话 = 本厂任务（一次会话只操作一家药厂数据）
  const {
    denied,
    scope,
    isProviderSession,
    isPharmaSession,
    canCreateNewBiz,
    canFinishInflight,
    isReadOnlyArchive,
    matchesProviderRow,
    matchesPharmaRow,
  } = useServingScope()
  // 药厂区域范围（2026-10-27 整改 §4 阶段 2）：叠加在会话口径之上；非药厂会话恒 true
  const regionScope = usePharmaRegionScope()
  const taskInSessionScope = (t: Task) => {
    const inBizScope = isProviderSession
      ? matchesProviderRow({ provider: t.provider, holderPharma: t.holderPharma, varieties: t.varieties, regions: t.regions })
      : isPharmaSession
        ? matchesPharmaRow(t)
        : true
    // D3 任务级：任务 regions 命中成员任一省即整单可见，明细不单独过滤
    return inBizScope && regionScope.matchesRow({ regions: t.regions, taskId: t.id })
  }
  // 会话口径 + 除任务状态外的筛选（任务状态改由页签承担）；
  // 页签计数与表格列表共用这一份清单，保证各页签计数之和 = 「全部任务」总数
  const scopeFiltered = useMemo(() => {
    return tasks.filter((t) => {
      // 会话口径：服务商四要素 / 药厂本厂任务（范围失效时恒 false，默认拒绝）
      if (!taskInSessionScope(t)) return false
      if (applied.reconStatus && t.reconStatus !== applied.reconStatus)
        return false
      if (applied.variety && !t.varieties.includes(applied.variety))
        return false
      if (applied.provider && t.provider !== applied.provider) return false
      if (applied.startDate && t.endDate < applied.startDate) return false
      if (applied.endDate && t.startDate > applied.endDate) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, applied, denied, isProviderSession, isPharmaSession, matchesProviderRow, matchesPharmaRow, regionScope.matchesRow])

  const statusTabCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const t of scopeFiltered)
      counts[t.taskStatus] = (counts[t.taskStatus] ?? 0) + 1
    return counts
  }, [scopeFiltered])

  const visible = useMemo(() => {
    const list = statusTab
      ? scopeFiltered.filter((t) => t.taskStatus === statusTab)
      : scopeFiltered
    // 有待审核报告的任务默认排最前，其余保持原顺序（稳定排序）
    return [
      ...list.filter((t) => pendingReportCount(t) > 0),
      ...list.filter((t) => pendingReportCount(t) === 0),
    ]
  }, [scopeFiltered, statusTab])

  const pageData = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  function openDetail(t: Task, nextTab: DetailTab = "plan") {
    setDetail(t)
    setTab(nextTab)
  }

  /** 操作栏：服务商按执行阶段给出多个并列动作，其余角色保留单一主动作 */
  function renderNextAction(t: Task) {
    const detailBtn = (
      <Button
        variant="ghost"
        size="sm"
        icon={<Eye size={13} />}
        onClick={() => openDetail(t)}
      >
        查看详情
      </Button>
    )
    if (t.taskStatus === "待确认") {
      if (isProvider) {
        if (isReadOnlyArchive) {
          return detailBtn
        }
        if (!canCreateNewBiz) {
          return (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <Button
                variant="outline"
                size="sm"
                disabled
                title="合作已暂停，不可承接新任务"
              >
                确认任务
              </Button>
              {detailBtn}
            </div>
          )
        }
        return (
          <Button
            variant="primary"
            size="sm"
            onClick={() => openDetail(t, "plan")}
          >
            确认任务
          </Button>
        )
      }
      if (isSales) {
        return (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRevokeTarget(t)}
            >
              撤销任务
            </Button>
            {detailBtn}
          </div>
        )
      }
    }
    if (t.reconStatus === "对账中" && isSales) {
      return (
        <Button
          variant="primary"
          size="sm"
          onClick={() => setConfirmBillTask(t)}
        >
          确认结算单
        </Button>
      )
    }
    if (
      t.taskStatus === "执行中" &&
      isSales &&
      t.reports.some((r) => r.status === "待审核")
    ) {
      return (
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            // 成果与验收页签内按材料包批量验收（原单报告一过式审核入口废弃）
            openDetail(t, "report")
          }}
        >
          验收成果
        </Button>
      )
    }
    if (isSales && canUnconfirmProvider(t)) {
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setUnconfirmTarget(t)}
        >
          撤回服务商确认
        </Button>
      )
    }
    if (isSales && canCompleteSettlement(t)) {
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setCompleteTarget(t)}
        >
          结算完结
        </Button>
      )
    }
    if (isSales && canRollbackComplete(t)) {
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setRollbackCompleteTarget(t)}
        >
          回退结算完结
        </Button>
      )
    }
    if (t.taskStatus === "执行中" && isProvider) {
      if (isReadOnlyArchive || !canFinishInflight) {
        return detailBtn
      }
      const actions: React.ReactNode[] = []
      if (hasPromoItems(t)) {
        // 2026-11 工作组下线（§2）：新分配统一直达口径；四级链旧单按接手/改派直达分派
        const threeLevel = chainLevelOfTask(t) === "三级链"
        const hasAssignment = t.workloadAssigns.length > 0
        if (!hasAssignment) {
          actions.push(
            <Button
              key="split"
              variant="primary"
              size="sm"
              onClick={() => setSplitTask(t)}
            >
              {threeLevel ? "分配任务量" : "分派合资格专员"}
            </Button>,
          )
        } else {
          // 金额允许分批拆：只要还有剩余可拆金额，就保留继续拆分入口
          const assignedAmount = t.workloadAssigns.reduce((s, x) => s + x.amount, 0)
          const remainingSplit = t.planAmount - assignedAmount
          if (remainingSplit > 0) {
            actions.push(
              <Button
                key="split-more"
                variant="outline"
                size="sm"
                onClick={() => setSplitTask(t)}
              >
                {threeLevel ? "继续分配" : "继续分派"}
              </Button>,
            )
          }
          actions.push(
            <Button
              key="upload"
              variant="primary"
              size="sm"
              onClick={() => openDetail(t, "report")}
            >
              上传报告
            </Button>,
          )
          actions.push(
            <Button
              key="settle"
              variant="outline"
              size="sm"
              onClick={() => setSettleTask(t)}
            >
              发起结算
            </Button>,
          )
        }
      } else {
        actions.push(
          <Button
            key="upload"
            variant="primary"
            size="sm"
            onClick={() => openDetail(t, "report")}
          >
            上传报告
          </Button>,
        )
      }
      actions.push(detailBtn)
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {actions}
        </div>
      )
    }
    return detailBtn
  }

  // 创建任务：整页形态（参考药厂发包原型）——点击后内容区整体切换为发包页，返回 = 回到列表
  if (createOpen) {
    return (
      <BatchCreateTaskPage
        onClose={() => setCreateOpen(false)}
        addToast={addToast}
        holderPharma={principal.realm === 'TENANT' && principal.tenantKind === 'pharma' ? principal.tenantName : ''}
      />
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <PageHeader
        title="任务执行"
        description="药厂创建发包任务，服务商确认后执行；任务金额按统一价目表及比例自动计算。"
        actions={
          isSales ? (
            <Button
              variant="primary"
              size="md"
              icon={<Plus size={14} />}
              onClick={() => setCreateOpen(true)}
            >
              创建任务
            </Button>
          ) : undefined
        }
      />
      <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
        {denied ? (
          <EmptyState
            icon={ShieldOff}
            title={NO_BIZ_SCOPE_TITLE}
            description={noBizScopeDescription(scope?.pharmaName)}
          />
        ) : regionScope.denied ? (
          // 药厂会话部门未配置区域（NONE）：默认拒绝，空态与服务商侧同构
          <EmptyState
            icon={ShieldOff}
            title={NO_REGION_SCOPE_TITLE}
            description={NO_REGION_SCOPE_DESCRIPTION}
          />
        ) : (
        <>
        <FilterBar
          fields={[
            {
              id: "reconStatus",
              label: "对账状态",
              type: "select",
              options: RECON_STATUS_OPTIONS,
            },
            {
              id: "variety",
              label: "品种",
              type: "select",
              // 值仍是任务数据里的品种名称；文字用统一显示名「完整通用名（商品名）」
              options: varietyNameOptions(varieties, names),
            },
            {
              id: "provider",
              label: "服务提供方",
              type: "select",
              options: providers.map((p) => ({ value: p, label: p })),
            },
            { id: "startDate", label: "开始时间", type: "date" },
            { id: "endDate", label: "结束时间", type: "date" },
          ]}
          values={filters}
          onChange={(id, value) => setFilters((f) => ({ ...f, [id]: value }))}
          onSearch={() => {
            setApplied({ ...filters })
            setPage(1)
          }}
          onReset={() => {
            setFilters({})
            setApplied({})
            setPage(1)
          }}
        />

        <div
          role="tablist"
          aria-label="按任务状态筛选"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 28,
            borderBottom: "1px solid var(--color-border)",
            marginBottom: 14,
          }}
        >
          {STATUS_TABS.map((st) => {
            const active = statusTab === st.value
            const tone = STATUS_TAB_TONE[st.tone]
            const count = st.value
              ? (statusTabCounts[st.value] ?? 0)
              : scopeFiltered.length
            return (
              <button
                key={st.label}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setStatusTab(st.value)
                  setPage(1)
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "9px 2px 10px",
                  marginBottom: -1,
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontSize: "var(--fs-13)",
                  color: active ? tone.fg : "var(--color-text-2)",
                  fontWeight: active ? 650 : 500,
                  boxShadow: active ? `inset 0 -2px 0 0 ${tone.fg}` : "none",
                }}
              >
                {st.label}
                <span
                  style={{
                    fontSize: "var(--fs-12)",
                    fontWeight: 600,
                    lineHeight: 1,
                    padding: "3px 8px",
                    borderRadius: 999,
                    background: tone.bg,
                    color: tone.fg,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        <div
          style={{
            background: "#fff",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            overflow: "auto",
          }}
        >
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              minWidth: 1340,
            }}
          >
            <thead>
              <tr>
                {[
                  "药厂名称",
                  "服务提供商名称",
                  "所属品种",
                  "推广金额",
                  "推广时段",
                  "已结算金额",
                  "剩余可结算金额",
                  "任务状态",
                  "对账状态",
                  "操作",
                ].map((h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageData.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    <EmptyState
                      title="暂无任务"
                      description={
                        statusTab
                          ? "当前状态下没有符合条件的任务，可切换其他页签或调整筛选条件。"
                          : "药厂可创建任务；服务商确认后进入执行。"
                      }
                    />
                  </td>
                </tr>
              ) : (
                pageData.map((t) => {
                  const focused = highlightId === t.id
                  const prog = progressCountOf(t)
                  const display = displayStatusOf(t)
                  return (
                    <tr
                      key={t.id}
                      style={{
                        background: focused
                          ? "var(--color-brand-subtle)"
                          : undefined,
                      }}
                    >
                      <td style={td}>{t.holderPharma}</td>
                      <td style={td}>{t.provider}</td>
                      <td style={td}>{formatCoverage(t.varieties.map(names.of))}</td>
                      <td
                        style={{
                          ...td,
                          fontFamily: "'JetBrains Mono', monospace",
                          fontWeight: 600,
                        }}
                      >
                        {formatCNY(t.planAmount)}
                      </td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        {t.startDate} ~ {t.endDate}
                      </td>
                      <td
                        style={{
                          ...td,
                          fontFamily: "'JetBrains Mono', monospace",
                        }}
                      >
                        {formatCNY(t.settledAmount)}
                      </td>
                      <td
                        style={{
                          ...td,
                          fontFamily: "'JetBrains Mono', monospace",
                        }}
                      >
                        {t.remainingVoided
                          ? `${formatCNY(0)}（已作废）`
                          : formatCNY(remainingOfTask(t))}
                      </td>
                      <td style={td}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <Tag
                            label={taskStatusDisplay(t.taskStatus, t.reconStatus).label}
                            color={taskStatusDisplay(t.taskStatus, t.reconStatus).color}
                          />
                          {isSales && pendingReportCount(t) > 0 && (
                            <span
                              className="report-pending-icon"
                              title={`有 ${pendingReportCount(t)} 份报告待审核`}
                            >
                              <Bell size={13} />
                              <span
                                style={{
                                  fontSize: "var(--fs-11)",
                                  fontWeight: 650,
                                }}
                              >
                                {pendingReportCount(t)}
                              </span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={td}>
                        <Tag
                          label={reconStatusDisplay(t.reconStatus).label}
                          color={reconStatusDisplay(t.reconStatus).color}
                        />
                      </td>
                      <td style={td}>{renderNextAction(t)}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={visible.length}
          onChange={setPage}
        />
        </>
        )}
      </div>

      <TaskDetailModal
        task={live(detail)}
        tab={tab}
        onTab={setTab}
        onClose={() => setDetail(null)}
        isSales={isSales}
        isProvider={isProvider && canFinishInflight}
        onReview={() => detail && setReviewTask(detail)}
        onConfirmBill={() => detail && setConfirmBillTask(detail)}
        onStartSettle={
          isProvider && canFinishInflight
            ? () => detail && setSettleTask(detail)
            : undefined
        }
        onUploadReport={
          isProvider && canFinishInflight
            ? () => {
                setUploadEditing(null)
                if (detail) setReportUploadTask(detail)
              }
            : undefined
        }
        onReuploadReport={
          isProvider && canFinishInflight
            ? (report) => {
                setUploadEditing(report)
                if (detail) setReportUploadTask(detail)
              }
            : undefined
        }
        onPreviewReport={(report) =>
          detail && setPreviewRef({ taskId: detail.id, reportId: report.id })
        }
        reviewerName={principal.name}
        addToast={addToast}
        onNavigate={navigate}
        onConfirmTask={
          isProvider && canCreateNewBiz && detail?.taskStatus === "待确认"
            ? () => {
                if (!detail) return
                const r = confirmTask(detail.id)
                if (r.ok) {
                  addToast({
                    type: "success",
                    title: "任务已确认",
                    description: `${detail.taskNo} 进入执行中，计划与价目表快照已锁定`,
                  })
                  setDetail(null)
                } else
                  addToast({
                    type: "error",
                    title: "无法确认",
                    description: r.error,
                  })
              }
            : undefined
        }
      />

      <SplitModal
        task={live(splitTask)}
        // 2026-11 工作组下线（§2）：所有能产生新分配的入口统一直达口径——
        // 三级链按授权对象分配；四级链在途旧单按「接手/改派给合资格人员」直达分派
        mode="specialist"
        targets={
          splitTask
            ? chainLevelOfTask(splitTask) === "三级链"
              ? authorizedSubTargets(splitTask)
              : providerActiveSpecialists
            : []
        }
        addToast={addToast}
        onClose={() => setSplitTask(null)}
        onSave={(splits) => {
          if (!splitTask) return
          const r = splitToSpecialists(splitTask.id, splits)
          if (!r.ok)
            addToast({
              type: "error",
              title: "分配失败",
              description: r.error,
            })
          else {
            addToast({
              type: "success",
              title: "已分配给服务专员",
            })
            setSplitTask(null)
          }
        }}
      />

      <SettleModal
        task={live(settleTask)}
        onClose={() => setSettleTask(null)}
        onSave={(input) => {
          if (!settleTask) return
          const r = startSettlement(settleTask.id, input)
          if (!r.ok)
            addToast({ type: "error", title: "生成失败", description: r.error })
          else {
            const billNo = r.data?.settlements.at(-1)?.billNo ?? ""
            addToast({
              type: "success",
              title: "已生成结算单",
              description: `${billNo} · ${input.serviceMonth} · 共 ${input.selections.length} 条明细，对账状态变为对账中`,
            })
            setSettleTask(null)
          }
        }}
      />

      <ConfirmBillModal
        task={live(confirmBillTask)}
        addToast={addToast}
        onClose={() => setConfirmBillTask(null)}
        onSave={(billId, lines, declaration) => {
          if (!confirmBillTask) return
          const r = confirmSettlement(
            confirmBillTask.id,
            billId,
            lines,
            declaration,
          )
          if (!r.ok)
            addToast({ type: "error", title: "确认失败", description: r.error })
          else {
            const remain = r.data ? remainingOfTask(r.data) : 0
            addToast({
              type: remain > 0 ? "warning" : "success",
              title: "结算单已确认并立即生效",
              description:
                remain > 0
                  ? `剩余可结算 ${formatCNY(remain)}，可择期结算或结算完结`
                  : "已确认金额已计入已结算",
            })
            setConfirmBillTask(null)
          }
        }}
      />

      <HistoryModal
        task={live(historyTask)}
        onClose={() => setHistoryTask(null)}
      />

      <VoucherModal
        task={live(voucherTask)}
        onClose={() => setVoucherTask(null)}
        onSave={(billId, name) => {
          if (!voucherTask) return
          const r = uploadPaymentVoucher(voucherTask.id, billId, name)
          if (!r.ok)
            addToast({ type: "error", title: "上传失败", description: r.error })
          else {
            addToast({ type: "success", title: "付款凭证已上传" })
            setVoucherTask(null)
          }
        }}
      />

      <ReportUploadModal
        task={live(reportUploadTask)}
        editing={uploadEditing}
        onClose={() => {
          setReportUploadTask(null)
          setUploadEditing(null)
        }}
        onSave={(reportId, payload) => {
          if (!reportUploadTask) return
          const target = live(reportUploadTask)?.reports.find(
            (r) => r.id === reportId,
          )
          const isReupload = target?.status === "驳回"
          const r = isReupload
            ? reuploadReport(reportUploadTask.id, reportId, payload)
            : uploadReport(reportUploadTask.id, reportId, payload)
          if (!r.ok)
            addToast({ type: "error", title: "上传失败", description: r.error })
          else {
            addToast({
              type: "success",
              title: isReupload ? "报告已重新上传" : "报告已上传",
              description: "状态：待审核",
            })
            setReportUploadTask(null)
            setUploadEditing(null)
          }
        }}
      />

      <AttachmentPreviewModal
        key={previewReport?.id ?? "none"}
        report={previewReport}
        onClose={() => setPreviewRef(null)}
        decide={
          isSales && previewReport && previewReport.serviceMonth && previewRef
            ? (() => {
                const pkg = acceptPkgOf(previewRef.taskId, previewReport.serviceMonth)
                const st = pkg.items[previewReport.id]
                if (st && (st.rectifying || st.passedLevels >= acceptCfg.levels)) return undefined
                const lv = pendingLevelOf(pkg.items, acceptCfg.levels) ?? 1
                const department =
                  acceptCfg.levels <= 1 ? "成果验收" : acceptCfg.departments[lv - 1] ?? "—"
                const submit = (decision: "通过" | "驳回", comment: string) => {
                  const result = acceptReviewBatch({
                    taskId: previewRef.taskId,
                    serviceMonth: previewReport.serviceMonth!,
                    level: lv,
                    department,
                    reviewer: principal.name,
                    // D7：审核人实际部门随请求提交，reviewBatch 校验是否属于本级验收部门（企业管理员可越过）
                    reviewerDepartment: acceptReviewer.department,
                    reviewerDepartmentChain: acceptReviewer.departmentChain,
                    reviewerIsAdmin: acceptReviewer.isAdmin,
                    batchComment: "",
                    items: [
                      {
                        itemId: previewReport.id,
                        itemType: "报告",
                        itemName: previewReport.name,
                        decision,
                        comment,
                      },
                    ],
                  })
                  if (!result.ok) {
                    addToast({ type: "error", title: "提交失败", description: result.error })
                    return
                  }
                  addToast({
                    type: "success",
                    title: decision === "通过" ? "报告验收通过" : "报告已驳回",
                    description:
                      decision === "通过"
                        ? `${previewReport.name} 已通过 ${department} 验收`
                        : `${previewReport.name} 退回服务商补充，重新提交后从第 1 级重新验收`,
                  })
                  setPreviewRef(null)
                }
                return {
                  onPass: () => submit("通过", ""),
                  onReject: (reason: string) => submit("驳回", reason),
                }
              })()
            : undefined
        }
      />

      <ReviewModal
        task={live(reviewTask)}
        onClose={() => setReviewTask(null)}
        onPreviewReport={(report) =>
          reviewTask && setPreviewRef({ taskId: reviewTask.id, reportId: report.id })
        }
        onSave={(reportId, pass, comment) => {
          if (!reviewTask) return
          const r = reviewReport(reviewTask.id, reportId, pass, comment)
          if (!r.ok)
            addToast({ type: "error", title: "审核失败", description: r.error })
          else {
            addToast({
              type: "success",
              title: pass ? "报告已通过" : "报告已驳回",
            })
            setReviewTask(null)
          }
        }}
      />

      <ConfirmDialog
        open={!!revokeTarget}
        title="撤销任务"
        description={
          revokeTarget
            ? `撤销后 ${revokeTarget.taskNo} 变为已撤销，不再计入统计。`
            : ""
        }
        confirmLabel="撤销任务"
        variant="danger"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) {
            const r = revokeTask(revokeTarget.id)
            if (r.ok)
              addToast({
                type: "success",
                title: "任务已撤销",
                description: revokeTarget.taskNo,
              })
            else
              addToast({
                type: "error",
                title: "无法撤销",
                description: r.error,
              })
          }
          setRevokeTarget(null)
        }}
      />

      <ConfirmDialog
        open={!!completeTarget}
        title="结算完结"
        description={
          completeTarget
            ? `结束后任务进入终态。剩余可结算金额 ${formatCNY(remainingOfTask(completeTarget))} 将作废归零，不再计入统计。`
            : ""
        }
        impact="结算完结后可通过「回退结算完结」恢复执行中；业务数据不会物理删除。"
        confirmLabel="结算完结"
        variant="danger"
        onCancel={() => setCompleteTarget(null)}
        onConfirm={() => {
          if (completeTarget) {
            const r = completeSettlement(completeTarget.id)
            if (r.ok)
              addToast({
                type: "success",
                title: "已结算完结",
                description: completeTarget.taskNo,
              })
            else
              addToast({
                type: "error",
                title: "无法完结",
                description: r.error,
              })
          }
          setCompleteTarget(null)
        }}
      />

      <ConfirmDialog
        open={!!unconfirmTarget}
        title="撤回服务商确认"
        description={
          unconfirmTarget
            ? `${unconfirmTarget.taskNo} 尚无分配、执行、报告或结算数据，撤回后回到待服务商确认。`
            : ""
        }
        confirmLabel="撤回确认"
        variant="danger"
        onCancel={() => setUnconfirmTarget(null)}
        onConfirm={() => {
          if (unconfirmTarget) {
            const r = unconfirmProvider(unconfirmTarget.id)
            if (r.ok)
              addToast({
                type: "success",
                title: "已撤回服务商确认",
                description: unconfirmTarget.taskNo,
              })
            else
              addToast({
                type: "error",
                title: "无法撤回",
                description: r.error,
              })
          }
          setUnconfirmTarget(null)
        }}
      />

      <ConfirmDialog
        open={!!rollbackStartTarget}
        title="回退发起结算"
        description={
          rollbackStartTarget
            ? `将逻辑作废最新有效结算单 ${latestValidBill(rollbackStartTarget)?.billNo ?? ""}，任务量解除占用。`
            : ""
        }
        impact="不物理删除结算单，仅作废并留痕。"
        confirmLabel="回退发起结算"
        variant="danger"
        onCancel={() => setRollbackStartTarget(null)}
        onConfirm={() => {
          if (rollbackStartTarget) {
            const bill = latestValidBill(rollbackStartTarget)
            const r = bill
              ? rollbackStartSettlement(rollbackStartTarget.id, bill.id)
              : { ok: false, error: "没有可回退结算单" }
            if (r.ok) addToast({ type: "success", title: "已回退发起结算" })
            else
              addToast({
                type: "error",
                title: "无法回退",
                description: r.error,
              })
          }
          setRollbackStartTarget(null)
        }}
      />

      <ConfirmDialog
        open={!!rollbackConfirmTarget}
        title="回退结算确认"
        description={
          rollbackConfirmTarget
            ? `将最新有效结算单 ${latestValidBill(rollbackConfirmTarget)?.billNo ?? ""} 恢复为对账中。`
            : ""
        }
        impact="已确认金额从已结算汇总中扣回；不物理删除。"
        confirmLabel="回退结算确认"
        variant="danger"
        onCancel={() => setRollbackConfirmTarget(null)}
        onConfirm={() => {
          if (rollbackConfirmTarget) {
            const bill = latestValidBill(rollbackConfirmTarget)
            const r = bill
              ? rollbackConfirmSettlement(rollbackConfirmTarget.id, bill.id)
              : { ok: false, error: "没有可回退结算单" }
            if (r.ok) addToast({ type: "success", title: "已回退结算确认" })
            else
              addToast({
                type: "error",
                title: "无法回退",
                description: r.error,
              })
          }
          setRollbackConfirmTarget(null)
        }}
      />

      <ConfirmDialog
        open={!!rollbackCompleteTarget}
        title="回退结算完结"
        description={
          rollbackCompleteTarget
            ? `${rollbackCompleteTarget.taskNo} 将恢复为执行中，剩余可结算金额重新计算。`
            : ""
        }
        confirmLabel="回退结算完结"
        variant="danger"
        onCancel={() => setRollbackCompleteTarget(null)}
        onConfirm={() => {
          if (rollbackCompleteTarget) {
            const r = rollbackCompleteSettlement(rollbackCompleteTarget.id)
            if (r.ok) addToast({ type: "success", title: "已回退结算完结" })
            else
              addToast({
                type: "error",
                title: "无法回退",
                description: r.error,
              })
          }
          setRollbackCompleteTarget(null)
        }}
      />
    </div>
  )
}
