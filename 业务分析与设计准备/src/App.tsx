import { useState, useCallback, useEffect, useMemo, useRef, createContext, useContext, type ReactNode } from "react"
import {
  ChevronDown,
  ChevronRight,
  Compass,
  Menu,
  Bell,
  Megaphone,
  Search,
  Archive,
  TriangleAlert,
  ChevronLeft,
  Presentation,
  type LucideIcon,
} from "lucide-react"
import { Dashboard } from "./pages/Dashboard"
import { STARTUP_GUIDE_TITLE, StartupGuideDrawer, type StartupGuideBannerState } from "./components/StartupGuide"
import { useStartupGuide } from "./hooks/useStartupGuide"
import { VisitManagement } from "./pages/VisitManagement"
import { VisitAuditWorkbench } from "./pages/VisitAuditWorkbench"
import { TaskExecution } from "./pages/TaskExecution"
import { BudgetPlanPage } from "./pages/BudgetPlan"
import { BudgetAnalysis } from "./pages/BudgetAnalysis"
import { VarietyManage } from "./pages/VarietyManage"
import { BusinessAuthorization } from "./pages/BusinessAuthorization"
import { PriceTableConfig } from "./pages/PriceTableConfig"
import { QuestionnaireConfig } from "./pages/QuestionnaireConfig"
import { DoctorMaster } from "./pages/DoctorMaster"
import { AuditLog } from "./pages/AuditLog"
import { RepFilingManage } from "./pages/RepFilingManage"
import { VendorAccessManage } from "./pages/VendorAccessManage"
import { PharmaAccessTasks } from "./pages/vendor-access/PharmaAccessTasks"
import { ProviderAdmissionGate, ProviderAdmissionNotice } from "./pages/vendor-access/ProviderAdmissionGate"
import { useProviderAdmission } from "./pages/vendor-access/providerAdmission"
import { PharmaCooperation } from "./pages/PharmaCooperation"
import { RoleManage } from "./pages/RoleManage"
import { RolePreview } from "./pages/RolePreview"
import { ExecutionChainConfig } from "./pages/ExecutionChainConfig"
import { MenuManage } from "./pages/MenuManage"
import { PerformanceTeamQuality } from "./pages/PerformanceTeamQuality"
import { PerformanceSpecialist } from "./pages/PerformanceSpecialist"
import { PerformanceSettings } from "./pages/PerformanceSettings"
import { PreviewBanner } from "./pages/permUi"
import { BaiyeeAI } from "./pages/BaiyeeAI"
import { RepAppointmentMobileDemo } from "./pages/RepAppointmentMobileDemo"
import { FullMobileDemo } from "./pages/FullMobileDemo"
import { PharmaConfigSwitch } from "./pages/PharmaConfigSwitch"
import { BizDetailExport } from "./pages/BizDetailExport"
import { TalkScriptVariety } from "./pages/TalkScriptVariety"
import { ScenarioCenter } from "./pages/ScenarioCenter"
import { TenantManagement } from "./pages/TenantManagement"
import { TenantPackageManagement } from "./pages/TenantPackageManagement"
import { OrgStructure } from "./pages/OrgStructure"
import { UserManage } from "./pages/UserManage"
import { ProviderPartners } from "./pages/ProviderPartners"
import { RepMaintenanceManage } from "./pages/RepMaintenanceManage"
import { ContractManagement } from "./pages/ContractManagement"
import { TalkScriptProvider } from "./context/TalkScriptContext"
import { AICreditProvider } from "./context/AICreditContext"
import { BrandLogo } from "./components/Brand"
import { DisplaySettingsMenu } from "./components/DisplaySettingsMenu"
import { UserMenu } from "./components/UserMenu"
import { AccountSecurityModal } from "./components/AccountSecurityModal"
import { MessageCenterDrawer } from "./components/MessageCenterDrawer"
import { MessageCenterProvider, useMessageCenter } from "./context/MessageCenterContext"
import { BotSimulator } from "./components/BotSimulator"
import { NotifyChannelPanel } from "./components/NotifyChannelPanel"
import { NotifyChannelProvider, useNotifyChannel } from "./context/NotifyChannelContext"
import type { OutboundPush } from "./context/NotifyChannelContext"
import { ToastContainer } from "./components/Toast"
import type { ToastMessage } from "./components/Toast"
import { TaskDataProvider } from "./context/TaskDataContext"
import { AcceptanceProvider } from "./context/AcceptanceContext"
import { DisplayPreferenceProvider } from "./context/DisplayPreferenceContext"
import { PermissionProvider, usePermission } from "./context/PermissionContext"
import { VendorAccessProvider } from "./context/VendorAccessContext"
import { ContractProvider } from "./context/ContractContext"
import { RepFilingProvider } from "./context/RepFilingContext"
import { RESOURCE_PAGES, identityLabel } from "./data/permissions"
import { buildNavGroups, seedMenuItems, workspaceOfPrincipal, type MenuSeedItem, type NavItem } from "./data/menus"
import { AuthProvider, useAuth } from "./auth/AuthProvider"
import { LoginPage } from "./auth/LoginPage"
import { authGateway } from "./auth/mockGateway"
import { DEMO_PASSWORD } from "./auth/authProfiles"
import { PharmaGate } from "./auth/PharmaGate"
import { LoginBackdrop } from "./auth/LoginBackdrop"
// import { EnterpriseSwitchGate } from "./auth/EnterpriseSwitchGate" // 2026-09-18 切换企业入口已砍，组件沉睡可回滚
import { currentPharmaOf, principalWorkspaceName, type AuthPrincipal, type AuthSession, type ServingPharma, type TenantPrincipal } from "./auth/authTypes"
import { useCooperationRevision, useServingScope } from "./hooks/useServingBizScope"
import { usePharmaRegionScope } from "./hooks/usePharmaRegionScope"
import type { MenuItem, NavFocus, NavigateFn, PageId } from "./types"

const pageLabels: Record<string, string> = {
  dashboard: "工作台",
  "hospital-visits": "医院拜访管理",
  "commercial-visits": "商业拜访管理",
  "pharmacy-visits": "药房拜访管理",
  meetings: "会议活动",
  surveys: "调研管理",
  "budget-plan": "预算计划",
  analytics: "预算执行分析",
  "task-dispatch": "任务执行",
  doctors: "医生主数据",
  varieties: "品种管理",
  "variety-auth": "品种授权",
  "pharma-cooperation": "合作关系",
  "contract-management": "合同管理",
  "provider-partners": "合作药厂与业务授权",
  "rep-maintenance": "代表维护管理",
  "rep-filing": "服务人员备案",
  "vendor-access": "服务商准入",
  "vendor-access-records": "提交记录",
  "business-switch": "药厂配置开关",
  "price-config": "价目表配置",
  "questionnaire-config": "问卷配置",
  roles: "角色与数据范围",
  menus: "菜单管理",
  "role-preview": "角色预览",
  "org-structure": "组织架构",
  "user-manage": "用户管理",
  "audit-log": "企业审计日志",
  "platform-audit": "系统审计日志",
  "execution-chain": "执行链路配置",
  "performance-team": "团队工作质量评价",
  "performance-specialist": "服务专员绩效",
  "performance-settings": "绩效设置",
  "biz-detail-export": "业务明细导出",
  "talk-script-variety": "话术管理",
  "baiyee-ai": "baiyee-AI",
  "scenario-center": "业务搭建中心",
  "tenant-management": "系统服务",
  "tenant-package": "租户套餐管理",
  "visit-audit-hospital": "医院拜访管理",
  "visit-audit-commercial": "商业拜访管理",
  "visit-audit-pharmacy": "药房拜访管理",
}

const pageSections: Record<string, string> = {
  "hospital-visits": "业务管理",
  "commercial-visits": "业务管理",
  "pharmacy-visits": "业务管理",
  meetings: "业务管理",
  surveys: "业务管理",
  "budget-plan": "业务管理",
  analytics: "业务管理",
  "task-dispatch": "业务管理",
  "performance-team": "业务管理",
  "performance-specialist": "业务管理",
  "performance-settings": "业务管理",
  doctors: "基础数据",
  varieties: "基础数据",
  "variety-auth": "合作与授权",
  "pharma-cooperation": "合作与授权",
  "contract-management": "合作与授权",
  "provider-partners": "合作管理",
  "rep-maintenance": "合作管理",
  "rep-filing": "合作与授权",
  "vendor-access": "合作与授权",
  "vendor-access-records": "合作管理",
  "business-switch": "基础数据",
  "price-config": "基础数据",
  "questionnaire-config": "基础数据",
  roles: "企业管理",
  menus: "系统服务",
  "role-preview": "企业管理",
  "org-structure": "企业管理",
  "user-manage": "企业管理",
  "audit-log": "企业管理",
  "platform-audit": "系统服务",
  "execution-chain": "基础数据",
  "biz-detail-export": "业务管理",
  "talk-script-variety": "业务管理",
  "scenario-center": "扩展能力",
  "tenant-management": "系统服务",
  "tenant-package": "系统服务",
  "visit-audit-hospital": "业务数据管理",
  "visit-audit-commercial": "业务数据管理",
  "visit-audit-pharmacy": "业务数据管理",
}

// ─── Sidebar item ─────────────────────────────────────────────────────────────
function NavLeaf({
  id,
  label,
  active,
  badge,
  disabled,
  collapsed,
  onClick,
  icon: Icon,
}: {
  id: string
  label: string
  active: boolean
  badge?: number
  disabled?: boolean
  collapsed: boolean
  onClick: () => void
  icon?: LucideIcon
}) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      title={collapsed ? label : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: collapsed ? "8px" : "7px 12px",
        justifyContent: collapsed ? "center" : "flex-start",
        fontSize: "var(--fs-13)",
        fontWeight: active ? 600 : 400,
        color: disabled
          ? "#374151"
          : active
            ? "var(--color-sidebar-accent)"
            : "var(--color-sidebar-text)",
        background: active
          ? "color-mix(in srgb, var(--color-sidebar-accent) 10%, transparent)"
          : "none",
        border: "none",
        borderRadius: "6px",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
        transition: "all 120ms ease",
        textAlign: "left",
        position: "relative",
        lineHeight: 1,
      }}
      onMouseEnter={(e) => {
        if (!disabled && !active)
          (e.currentTarget as HTMLButtonElement).style.background =
            "rgba(255,255,255,0.06)"
      }}
      onMouseLeave={(e) => {
        if (!disabled && !active)
          (e.currentTarget as HTMLButtonElement).style.background = "none"
      }}
    >
      {active && !collapsed && (
        <span
          style={{
            position: "absolute",
            left: 0,
            top: "50%",
            transform: "translateY(-50%)",
            width: 3,
            height: 20,
            background: "var(--color-sidebar-accent)",
            borderRadius: "0 2px 2px 0",
          }}
        />
      )}
      {Icon && (
        <Icon
          size={16}
          style={{
            color: disabled
              ? "#374151"
              : active
                ? "var(--color-sidebar-accent)"
                : "#6B7280",
            flexShrink: 0,
          }}
        />
      )}
      {!collapsed && (
        <span style={{ marginLeft: active ? 4 : 0 }}>{label}</span>
      )}
      {collapsed && !Icon && (
        <span
          style={{
            fontSize: "var(--fs-11)",
            color: active ? "var(--color-sidebar-accent)" : "#9CA3AF",
          }}
        >
          {label.slice(0, 2)}
        </span>
      )}
      {badge !== undefined && !collapsed && (
        <span
          style={{
            marginLeft: "auto",
            fontSize: "var(--fs-10)",
            fontWeight: 700,
            minWidth: 18,
            height: 18,
            borderRadius: "9px",
            background: "#C73A3A",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 4px",
            fontFamily: "'JetBrains Mono', monospace",
          }}
        >
          {badge}
        </span>
      )}
    </button>
  )
}

function NavGroup({
  item,
  currentPage,
  collapsed,
  expanded,
  onToggle,
  onNavigate,
}: {
  item: NavItem
  currentPage: PageId
  collapsed: boolean
  expanded: boolean
  onToggle: () => void
  onNavigate: (id: PageId) => void
}) {
  const Icon = item.icon
  const childActive = item.children?.some((c) => c.id === currentPage)

  // 窄条模式下目录的悬停浮层：fixed 定位，避开 aside 的 overflow 裁剪
  const leaveTimer = useRef<number | null>(null)
  const [flyoutAt, setFlyoutAt] = useState<{ x: number; y: number } | null>(
    null,
  )
  const openFlyout = (e: {
    currentTarget: HTMLButtonElement
  }) => {
    if (!collapsed || !item.children) return
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    const rect = e.currentTarget.getBoundingClientRect()
    const flyoutH = item.children.length * 34 + 44
    setFlyoutAt({
      x: rect.right + 6,
      y: Math.max(8, Math.min(rect.top - 4, window.innerHeight - flyoutH - 8)),
    })
  }
  const scheduleCloseFlyout = () => {
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(() => setFlyoutAt(null), 140)
  }

  if (!item.children) {
    return (
      <NavLeaf
        id={item.id}
        label={item.label}
        active={currentPage === item.id}
        badge={item.badge}
        disabled={item.disabled}
        collapsed={collapsed}
        icon={item.icon}
        onClick={() => onNavigate(item.id as PageId)}
      />
    )
  }

  return (
    <div>
      <button
        onClick={onToggle}
        title={collapsed ? item.label : undefined}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          padding: collapsed ? "8px" : "8px 12px",
          justifyContent: collapsed ? "center" : "flex-start",
          fontSize: "var(--fs-13)",
          fontWeight: childActive ? 600 : 400,
          color: childActive ? "#E5E7EB" : "#9CA3AF",
          background: "none",
          border: "none",
          borderRadius: "6px",
          cursor: "pointer",
          transition: "all 120ms ease",
          textAlign: "left",
        }}
        onMouseEnter={(e) => {
          ;(e.currentTarget as HTMLButtonElement).style.background =
            "rgba(255,255,255,0.04)"
          openFlyout(e)
        }}
        onMouseLeave={(e) => {
          ;(e.currentTarget as HTMLButtonElement).style.background = "none"
          scheduleCloseFlyout()
        }}
      >
        <Icon
          size={16}
          style={{
            color: childActive ? "var(--color-sidebar-accent)" : "#6B7280",
            flexShrink: 0,
          }}
        />
        {!collapsed && (
          <>
            <span style={{ flex: 1 }}>{item.label}</span>
            <ChevronDown
              size={13}
              style={{
                color: "#4B5563",
                transform: expanded ? "rotate(180deg)" : "none",
                transition: "transform 150ms ease",
              }}
            />
          </>
        )}
      </button>

      {expanded && !collapsed && (
        <div style={{ marginLeft: 14, marginTop: 2, marginBottom: 2 }}>
          {item.children.map((child) => (
            <NavLeaf
              key={child.id}
              id={child.id}
              label={child.label}
              active={currentPage === child.id}
              badge={child.badge}
              disabled={child.disabled}
              collapsed={false}
              onClick={() => onNavigate(child.id as PageId)}
            />
          ))}
        </div>
      )}

      {collapsed && flyoutAt && item.children && (
        <div
          style={{
            position: "fixed",
            left: flyoutAt.x,
            top: flyoutAt.y,
            minWidth: 176,
            padding: "6px",
            background: "var(--color-sidebar-elev)",
            border: "1px solid var(--color-sidebar-line)",
            borderRadius: 8,
            boxShadow: "0 12px 32px rgba(0,0,0,0.28)",
            zIndex: 300,
          }}
          onMouseEnter={() => {
            if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
          }}
          onMouseLeave={scheduleCloseFlyout}
        >
          <div
            style={{
              padding: "6px 8px 4px",
              fontSize: "var(--fs-11)",
              fontWeight: 700,
              color: "#9CA3AF",
              whiteSpace: "nowrap",
            }}
          >
            {item.label}
          </div>
          {item.children.map((child) => (
            <NavLeaf
              key={child.id}
              id={child.id}
              label={child.label}
              active={currentPage === child.id}
              badge={child.badge}
              disabled={child.disabled}
              collapsed={false}
              onClick={() => {
                setFlyoutAt(null)
                onNavigate(child.id as PageId)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Stub page ────────────────────────────────────────────────────────────────
function StubPage({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        gap: 12,
        color: "#9CA3AF",
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: "12px",
          background: "#F3F4F6",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Archive size={24} style={{ color: "#9CA3AF" }} />
      </div>
      <div
        style={{ fontSize: "var(--fs-16)", fontWeight: 600, color: "#374151" }}
      >
        {title}
      </div>
      <div
        style={{
          fontSize: "var(--fs-13)",
          color: "#9CA3AF",
          maxWidth: 320,
          textAlign: "center",
          lineHeight: 1.6,
        }}
      >
        {description ||
          "此页面在首批交付范围内，即将上线。请联系产品经理了解上线时间。"}
      </div>
      <div
        style={{
          padding: "6px 14px",
          background: "#FEF3E2",
          border: "1px solid #FDE68A",
          borderRadius: "6px",
          fontSize: "var(--fs-12)",
          color: "#C77A16",
          display: "flex",
          alignItems: "center",
          gap: 6,
          marginTop: 4,
        }}
      >
        即将上线 · 功能开发中
      </div>
    </div>
  )
}

// ─── Main App ─────────────────────────────────────────────────────────────────
/**
 * 登录三步流：认证（密码/短信/扫码）→ 身份确认 → 服务专员选择服务药厂 → 业务壳。
 * Workbench 以 session.id 为 key —— 登出、换账号或切换服务药厂时整棵业务树
 * （含内存数据）重建；身份确认只置会话标记，不换发会话。
 */

/** 会话级 Toast：挂在 Workbench 外层，切换服务药厂重建业务树时提示不丢失 */
const SessionToastContext = createContext<(msg: Omit<ToastMessage, "id">) => void>(() => {})

/**
 * 首门页实时化（P0-C）：门页停留期间，药厂侧暂停合作/撤销授权（含跨 tab 同步）
 * → 重拉名下服务药厂列表，禁用/警告状态即时刷新，不待下次登录。
 */
function PharmaGateFirst({
  session,
  onEnter,
  onChangeAccount,
}: {
  session: AuthSession;
  onEnter: (pharmaId: string) => Promise<boolean>;
  onChangeAccount: () => void;
}) {
  const revision = useCooperationRevision()
  const [pharmas, setPharmas] = useState<ServingPharma[]>(session.pendingPharmas ?? [])
  const principalUserId = session.principal.userId
  const providerTenantId = session.principal.realm === "TENANT" ? session.principal.tenantId : null
  useEffect(() => {
    let alive = true
    void (async () => {
      if (!providerTenantId) return
      const fresh = await authGateway.listServingPharmas(principalUserId, providerTenantId)
      if (alive && Array.isArray(fresh) && fresh.length > 0) setPharmas(fresh)
    })()
    return () => {
      alive = false
    }
  }, [revision, principalUserId, providerTenantId])
  return (
    <PharmaGate
      principal={session.principal as TenantPrincipal}
      pharmas={pharmas}
      mode="first"
      activationNotice={session.activationNotice}
      onEnter={onEnter}
      onChangeAccount={onChangeAccount}
    />
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  )
}

function Root() {
  const { session, setSession, signOut, restoreState, restoreNotice, dismissRestoreNotice } = useAuth()
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const addToast = useCallback((msg: Omit<ToastMessage, "id">) => {
    const id = `root-toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { ...msg, id }])
  }, [])
  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  // 待激活账号首次登录：会话携带一次性 activationNotice，由业务壳层挂载时消费
  // （登录页组件在 setSession 后即卸载，toast 不能落在登录页自身）。
  // 带待选药厂的会话走门页：激活欢迎由门页庆祝弹框独家承载，壳层不再弹 toast（避免双提示）。
  const activationNotifiedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!session?.activationNotice) return
    if (session.pendingPharmas && session.pendingPharmas.length > 0) return
    if (activationNotifiedFor.current === session.id) return
    activationNotifiedFor.current = session.id
    addToast({ type: "success", title: session.activationNotice })
  }, [session, addToast])

  // 默认登录自动进入（FR-03）：恢复成功后一次性 toast；登录页组件已卸载不承载提示
  const restoreNotifiedFor = useRef<string | null>(null)
  useEffect(() => {
    if (session?.restoredFrom !== "default-login") return
    if (restoreNotifiedFor.current === session.id) return
    restoreNotifiedFor.current = session.id
    addToast({
      type: "success",
      title: `已默认进入${principalWorkspaceName(session.principal)}`,
      description: "本设备已记住默认登录，退出登录后失效。",
    })
  }, [session, addToast])

  let content: ReactNode
  if (restoreState === "restoring") {
    // 启动恢复中：占位避免闪现登录页（AC-01/03 的直进观感）
    content = <RestoreSplash />
  } else if (!session) {
    content = (
      <LoginPage restoreNotice={restoreNotice} onDismissRestoreNotice={dismissRestoreNotice} />
    )
  } else if (
    session.pendingPharmas &&
    session.pendingPharmas.length > 0 &&
    session.principal.realm === "TENANT" &&
    !session.principal.currentPharmaTenantId
  ) {
    content = (
      <PharmaGateFirst
        session={session}
        onEnter={async (pharmaId) => {
          const result = await authGateway.chooseServingPharma({
            userId: session.principal.userId,
            pharmaId,
            // 基于当前会话主体叠加服务药厂字段（不重新解析，角色不回退默认主角色）
            principal: session.principal,
            method: session.method,
            qrSource: session.qrSource,
          })
          if (result.ok) {
            setSession(result.session)
            return true
          }
          addToast({ type: "error", title: "进入失败", description: result.failure.message })
          return false
        }}
        onChangeAccount={() => void signOut()}
      />
    )
  } else {
    content = <Workbench key={session.id} principal={session.principal} />
  }

  return (
    <SessionToastContext.Provider value={addToast}>
      {/* 消息中心挂 Root 层：跨账号切换存活（Workbench key=session.id 会整体重挂，
          放 Workbench 内会把事件生成的消息在「切换账号→收件人查看」演示链路上清掉） */}
      <MessageCenterProvider>
        {/* 通知渠道层（跨平台投递）：订阅站内信 push 做 fan-out，故必须包在消息中心之内 */}
        <NotifyChannelProvider principal={session?.principal ?? null}>{content}</NotifyChannelProvider>
      </MessageCenterProvider>
      <ToastContainer messages={toasts} onDismiss={dismissToast} />
    </SessionToastContext.Provider>
  )
}

/** 启动恢复占位（FR-03）：默认登录校验期间避免闪现登录页 */
function RestoreSplash() {
  return (
    <div
      className="login-shell"
      style={{ position: "fixed", inset: 0, background: "#F4F7FB", overflow: "hidden" }}
    >
      <LoginBackdrop />
      <div
        role="status"
        aria-live="polite"
        style={{
          position: "relative",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
          color: "rgba(26,43,66,0.6)",
          fontSize: "var(--fs-14)",
        }}
      >
        <span className="auth-gate-spin" aria-hidden />
        正在恢复上次登录…
      </div>
    </div>
  )
}

/**
 * 工作台变体：租户域按当前身份所属租户类型（tenantKind）决定药厂/服务商工作台
 * ——系统管理后台已无工作台首页（2026-09-18 移除），不再按旧视角或角色 id 集合推断。
 */
function dashboardVariantOf(principal: AuthPrincipal): "pharma" | "provider" {
  return principal.realm === "TENANT" && principal.tenantKind === "provider" ? "provider" : "pharma"
}

/** 登录后的默认首页：系统管理后台→租户管理（工作台已移除）；租户域→业务工作台 */
function homePageOf(principal: AuthPrincipal): PageId {
  return principal.realm === "PLATFORM" ? "tenant-management" : "dashboard"
}

/** 响应式断点（清单 §11.4 业务后台窄屏策略） */
function useViewport() {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth))
  useEffect(() => {
    const on = () => setWidth(window.innerWidth)
    window.addEventListener("resize", on)
    return () => window.removeEventListener("resize", on)
  }, [])
  return { width, isNarrow: width < 768, isTablet: width >= 768 && width < 1200 }
}

function Workbench({ principal }: { principal: AuthPrincipal }) {
  return (
    <DisplayPreferenceProvider>
      {/* 消息中心 Provider 在 Root 层（见 Root），此处只包业务 Context；
          各业务 Context 仍可通过 useMessageCenter 拿到 push */}
      <TaskDataProvider>
        <AcceptanceProvider>
          <PermissionProvider principal={principal}>
            <VendorAccessProvider>
              <ContractProvider>
                <RepFilingProvider>
                  <TalkScriptProvider>
                    <AICreditProvider>
                      <AppShell />
                    </AICreditProvider>
                  </TalkScriptProvider>
                </RepFilingProvider>
              </ContractProvider>
            </VendorAccessProvider>
          </PermissionProvider>
        </AcceptanceProvider>
      </TaskDataProvider>
    </DisplayPreferenceProvider>
  )
}

function AppShell() {
  const {
    visiblePages,
    preview,
    effectiveRole,
    exitPreview,
    orgs,
    users,
    logAudit,
    principal,
    loginRole: currentRole,
  } = usePermission()
  const { session, setSession, signOut } = useAuth()
  const dashboardVariant = dashboardVariantOf(principal)
  /** 新手引导「业务启动步骤」：胶囊入口（AppShell）+ 工作台欢迎卡 + 右侧抽屉，仅药厂会话暴露；完成态按各板块数据现查现算 */
  const startupGuide = useStartupGuide(principal)
  /** 两域统一显示量：角色名（多角色并集展示）/ 工作空间名 / 当前服务药厂 / 组织标签 / 数据范围摘要 */
  const principalRole = principal.realm === "PLATFORM" ? principal.platformRoleName : principal.roleNames.join(" + ")
  /**
   * 身份行（2026-09-18 拍板：角色+企业，岗位不上身份展示位）：
   * 租户域=角色并集 · 企业名（如「企业管理员 · 百益制药」）；
   * 平台域无企业概念，对齐工作空间名（「贝医系统管理员 · 系统管理后台」）。
   * 岗位（jobTitle）保留在成员档案与用户与组织页，不再进入顶栏/弹层/审计。
   */
  const identityTitle =
    principal.realm === "PLATFORM"
      ? identityLabel(principalRole, principal.workspaceName)
      : identityLabel(principalRole, principal.tenantName)
  const servingPharma = principal.realm === "TENANT" ? currentPharmaOf(principal) : undefined
  // 药厂顶栏「数据区域」实时化：编辑负责区域/调岗后，已登录会话的标签即时更新（区域源=成员身份）
  const regionScope = usePharmaRegionScope()
  const dataScopeLabel =
    principal.realm === "PLATFORM"
      ? principal.dutyScope
      : principal.realm === "TENANT" && principal.tenantKind === "pharma"
        ? `数据区域：${regionScope.label} · ${principal.orgName}`
        : principal.dataScopeSummary
  const [currentPage, setCurrentPage] = useState<PageId>(() => homePageOf(principal))
  // 响应式壳层（清单 §11.4）：≥1200 完整侧栏；768–1199 默认收起（图标模式）；<768 抽屉侧栏
  const viewport = useViewport()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.innerWidth < 1200)
  const [navDrawerOpen, setNavDrawerOpen] = useState(false)
  // 跨断点切换时收敛抽屉态，避免宽屏残留遮罩
  useEffect(() => {
    if (!viewport.isNarrow) setNavDrawerOpen(false)
  }, [viewport.isNarrow])
  const [menuItems, setMenuItems] = useState<MenuSeedItem[]>(() => seedMenuItems())
  /**
   * 菜单显示统一口径（不再按旧视角/角色名隐藏）：
   *   ① 工作空间：platform 项只进系统管理后台树，pharma/provider 项只进对应租户树；
   *   ② 功能权限：pagePerms 含该页 view（visiblePages）；
   *   ③ 页面权限域：ResourcePage.realms/tenantTypes 兜底（防菜单外入口）。
   * 同一页面可在不同工作空间各绑定一个菜单项（vendor-access 双入口），
   * 因此必须菜单项级过滤，不能树建成后按页 ID 合并判断。
   */
  const workspaceMenus = useMemo(
    () => {
      const allowed = workspaceOfPrincipal(principal.realm, principal.realm === "TENANT" ? principal.tenantKind : null)
      return menuItems.filter((m) => m.enabled && allowed.includes(m.workspace))
    },
    [menuItems, principal],
  )
  const roleVisibleMenuItems = useMemo(
    () =>
      workspaceMenus.filter((m) => {
        if (!m.pageId) return true
        const page = RESOURCE_PAGES.find((p) => p.id === m.pageId)
        if (page?.realms && !page.realms.includes(principal.realm)) return false
        if (
          page?.tenantTypes &&
          (principal.realm !== "TENANT" || !page.tenantTypes.includes(principal.tenantKind))
        )
          return false
        return true
      }),
    [workspaceMenus, principal],
  )
  const navGroups = useMemo(
    () => buildNavGroups(roleVisibleMenuItems),
    [roleVisibleMenuItems],
  )
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(seedMenuItems().filter((m) => m.type === "group").map((m) => m.id)),
  )
  // Toast 走会话级容器（Root）：切换服务药厂重建业务树时提示不丢失
  const addToast = useContext(SessionToastContext)
  const [showUserMenu, setShowUserMenu] = useState(false)
  /** 账号与安全弹窗（修改密码，2026-09-18 第一期缺口批次） */
  const [accountSecurityOpen, setAccountSecurityOpen] = useState(false)
  const [navFocus, setNavFocus] = useState<NavFocus>({})
  const [mobileDemoOpen, setMobileDemoOpen] = useState(false)
  const [mobileDemoShown, setMobileDemoShown] = useState(false)
  const mobileDemoCloseTimer = useRef<number | null>(null)
  // 完整移动端演示：iframe 加载 public/mobile-app 构建产物
  const [fullMobileDemoOpen, setFullMobileDemoOpen] = useState(false)
  const [fullMobileDemoShown, setFullMobileDemoShown] = useState(false)
  const fullMobileDemoCloseTimer = useRef<number | null>(null)

  // 合作状态实时订阅（用于顶栏下方常驻「已暂停 / 已终止」提示横幅，药厂侧变更即时生效）
  const servingScope = useServingScope()
  // 服务商准入状态（《准入管理》：建号 ≠ 可用）——未准入时业务页拦截 + 常驻横幅；准入通过自动解除
  const providerAdmission = useProviderAdmission(principal, currentPage)
  // Toast 容器已上移到 Root（SessionToastContext），AppShell 不再自带
  const [switchingAccount, setSwitchingAccount] = useState<string | null>(null)
  // 切换服务药厂（免重新认证）：浮层选药厂 → 网关换发会话 → 业务树重建、数据重置
  const [pharmaSwitchOpen, setPharmaSwitchOpen] = useState(false)
  const [switchPharmas, setSwitchPharmas] = useState<ServingPharma[] | null>(null)
  const openPharmaSwitch = useCallback(async () => {
    if (!servingPharma?.name) return
    setShowUserMenu(false)
    setSwitchPharmas(null)
    setPharmaSwitchOpen(true)
    if (principal.realm === "TENANT") {
      setSwitchPharmas(await authGateway.listServingPharmas(principal.userId, principal.tenantId))
    }
  }, [principal.userId, servingPharma?.name])
  const handleSwitchPharma = useCallback(
    async (pharmaId: string) => {
      if (!session) return false
      const result = await authGateway.chooseServingPharma({
        userId: session.principal.userId,
        pharmaId,
        // 基于当前会话主体换发（角色保持所选，不回退默认主角色）
        principal: session.principal,
        method: session.method,
        qrSource: session.qrSource,
      })
      if (result.ok) {
        setPharmaSwitchOpen(false)
        setSession(result.session)
        addToast({
          type: "success",
          title: `已切换至${result.session.principal.realm === "TENANT" ? result.session.principal.currentPharmaName : ""}`,
          description: "业务数据已按所选药厂刷新，所属企业与人员身份不变。",
        })
        return true
      }
      addToast({ type: "error", title: "切换失败", description: result.failure.message })
      return false
    },
    [session, setSession, addToast],
  )
  // 演示环境一键切换角色：复用密码登录网关换发新会话；
  // session.id 变化使 Workbench 整树重建，自动回到新角色工作台（数据重置为种子态）
  const switchAccount = useCallback(
    async (account: string) => {
      setSwitchingAccount(account)
      const result = await authGateway.loginPassword({
        account,
        password: DEMO_PASSWORD,
      })
      setSwitchingAccount(null)
      if (!result.ok) {
        addToast({
          type: "error",
          title: "切换失败",
          description: result.failure.message,
        })
        return
      }
      setShowUserMenu(false)
      setSession(result.session)
    },
    [addToast, setSession],
  )

  // 切换企业入口已砍（2026-09-18 拍板）：跨企业=退出登录后用另一家企业编码重新登录
  //（与「企业编码+验证码唯一入口」一致）；网关 listSwitchableEnterprises/switchEnterprise
  // 与 EnterpriseSwitchGate 组件保留沉睡可回滚，多企业成员身份场景仍由登录链路承载。

  const navigate: NavigateFn = (page, focus) => {
    const controlled = RESOURCE_PAGES.some((p) => p.id === page)
    if (controlled && page !== "dashboard" && !visiblePages.has(page)) {
      logAudit({
        module: pageLabels[page] || page,
        action: "越权访问",
        target: pageLabels[page] || page,
        resource: `${page}.view`,
        decision: "拒绝",
        reason: "当前角色无页面查看权限",
        result: "失败",
      })
      addToast({
        type: "error",
        title: "无权访问该页面",
        description: "已写入权限审计，无法通过菜单或快捷入口绕过。",
      })
      return
    }
    const group = navGroups
      .flatMap((g) => g.items)
      .find(
        (item) => item.children?.some((c) => c.id === page) || item.id === page,
      )
    if (group && group.children) {
      setExpandedGroups((prev) => new Set([...prev, group.id]))
    }
    setNavFocus(focus ?? {})
    setCurrentPage(page)
  }

  function toggleGroup(id: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function renderPage() {
    // 未准入的服务商：业务页（工作台/任务执行/医院拜访/绩效/导出）替换为准入引导或拦截面板
    const gatedAdmission = providerAdmission.gated ? providerAdmission.state : null
    if (gatedAdmission) {
      return (
        <ProviderAdmissionGate
          page={currentPage}
          state={gatedAdmission}
          tenantName={principal.realm === "TENANT" ? principal.tenantName : ""}
          onNavigate={navigate}
        />
      )
    }
    switch (currentPage) {
      case "dashboard":
        return (
          <Dashboard
            navigate={navigate}
            variant={dashboardVariant}
            addToast={addToast}
            startupGuide={
              dashboardVariant === "pharma"
                ? {
                    userName: principal.name,
                    completedCount: startupGuide.completedCount,
                    total: startupGuide.total,
                    visible: startupGuide.bannerVisible,
                    onOpen: startupGuide.openDrawer,
                    onDismiss: startupGuide.dismissBanner,
                  }
                : undefined
            }
          />
        )
      case "hospital-visits":
        return <VisitManagement addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} navFocus={navFocus} />
      case "commercial-visits":
        return <VisitManagement addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} navFocus={navFocus} />
      case "pharmacy-visits":
        return <VisitManagement addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} navFocus={navFocus} />
      // 业务数据管理：拜访管理审核工作台（已对齐项目设计基准，复用全局 Toast）
      case "visit-audit-hospital":
        return <VisitAuditWorkbench key="hospital" page="hospital" addToast={addToast} />
      case "visit-audit-commercial":
        return <VisitAuditWorkbench key="business" page="business" addToast={addToast} />
      case "visit-audit-pharmacy":
        return <VisitAuditWorkbench key="pharmacy" page="pharmacy" addToast={addToast} />
      case "budget-plan":
        return (
          <BudgetPlanPage
            addToast={addToast}
            currentRole={currentRole ?? undefined}
            navigate={navigate}
          />
        )
      case "analytics":
        return (
          <BudgetAnalysis
            currentRole={currentRole ?? undefined}
            navigate={navigate}
            focus={navFocus}
          />
        )
      case "task-dispatch":
        return (
          <TaskExecution
            addToast={addToast}
            navigate={navigate}
            currentRole={currentRole ?? undefined}
            navFocus={navFocus}
          />
        )
      case "doctors":
        return <DoctorMaster />
      case "varieties":
        return <VarietyManage addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} />
      case "variety-auth":
        return <BusinessAuthorization addToast={addToast} focusProviderTenantId={navFocus?.businessAuthProviderTenantId} />
      case "pharma-cooperation":
        return <PharmaCooperation addToast={addToast} navigate={navigate} />
      case "contract-management":
        return (
          <ContractManagement addToast={addToast} navigate={navigate} navFocus={navFocus} />
        )
      case "provider-partners":
        return <ProviderPartners addToast={addToast} />
      case "rep-maintenance":
        return <RepMaintenanceManage addToast={addToast} />
      case "price-config":
        return <PriceTableConfig addToast={addToast} currentRole={currentRole ?? undefined} />
      case "questionnaire-config":
        return <QuestionnaireConfig addToast={addToast} />
      case "audit-log":
        return <AuditLog />
      case "platform-audit":
        return <AuditLog />
      case "menus":
        return (
          <MenuManage
            menuItems={menuItems}
            onChange={setMenuItems as (items: MenuItem[]) => void}
            addToast={addToast}
          />
        )
      case "rep-filing":
        return <RepFilingManage addToast={addToast} currentRole={currentRole ?? undefined} />
      case "vendor-access":
        // 药厂工作空间＝准入任务列表（发起/准入码/审核）；服务商工作空间＝领取与提交
        if (principal.realm === "TENANT" && principal.tenantKind === "pharma") {
          return <PharmaAccessTasks addToast={addToast} navigate={navigate} />
        }
        return (
          <VendorAccessManage addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} />
        )
      case "vendor-access-records":
        return (
          <VendorAccessManage
            addToast={addToast}
            currentRole={currentRole ?? undefined}
            view="records"
          />
        )
      case "roles":
        return <RoleManage addToast={addToast} navigate={navigate} menuItems={menuItems} />
      case "role-preview":
        return <RolePreview addToast={addToast} navigate={navigate} />
      case "org-structure":
        return <OrgStructure addToast={addToast} navigate={navigate} />
      case "user-manage":
        return <UserManage addToast={addToast} navFocus={navFocus} />
      case "execution-chain":
        return (
          <ExecutionChainConfig addToast={addToast} currentRole={currentRole ?? undefined} />
        )
      case "performance-team":
        return <PerformanceTeamQuality addToast={addToast} />
      case "performance-specialist":
        return <PerformanceSpecialist addToast={addToast} />
      case "performance-settings":
        return <PerformanceSettings addToast={addToast} operator={principal.name} />
      case "business-switch":
        return <PharmaConfigSwitch addToast={addToast} currentRole={currentRole ?? undefined} navigate={navigate} />
      case "biz-detail-export":
        return (
          <BizDetailExport addToast={addToast} currentRole={currentRole ?? undefined} />
        )
      case "talk-script-variety":
        return <TalkScriptVariety addToast={addToast} />
      case "scenario-center":
        return <ScenarioCenter addToast={addToast} />
      case "tenant-management":
        return <TenantManagement addToast={addToast} />
      case "tenant-package":
        return <TenantPackageManagement addToast={addToast} />
      case "baiyee-ai":
        return <BaiyeeAI navigate={navigate} />
      default:
        return <StubPage title={pageLabels[currentPage] || currentPage} />
    }
  }

  const SIDEBAR_W = sidebarCollapsed ? 60 : 240
  // 消息中心：铃铛角标 = 当前「人 × 工作空间」三类未读之和（全派生；
  // 2026-10-26 起替换 getRoleDashboardData().unreadCount 写死值 11/4/8，该字段工作台侧不再消费）
  const mc = useMessageCenter()
  const notificationCount = mc.unreadTotalFor(principal.userId, principal.workspaceId)
  const [msgCenterOpen, setMsgCenterOpen] = useState(false)
  const bellRef = useRef<HTMLButtonElement>(null)
  const closeMsgCenter = useCallback(() => {
    setMsgCenterOpen(false)
    requestAnimationFrame(() => bellRef.current?.focus())
  }, [])
  // 通知渠道层（跨平台投递）：渠道设置面板入口 + 模拟办公客户端
  const nc = useNotifyChannel()
  /** 模拟客户端卡片「去处理」：与抽屉同口径（标已读 → 关窗 → 定位业务页） */
  const handleBotAction = useCallback(
    (p: OutboundPush) => {
      mc.markRead(principal.userId, principal.workspaceId, p.messageId)
      nc.setSimulatorOpen(false)
      if (p.stale) {
        addToast({
          type: "info",
          title: "该事项状态已变化",
          description: "已为你定位到最新列表，可在列表中查看处理结果。",
        })
      } else {
        addToast({ type: "info", title: "已定位到业务对象", description: p.title })
      }
      if (p.target) navigate(p.target.page, p.target.focus)
    },
    [mc, nc, principal.userId, principal.workspaceId, addToast, navigate],
  )

  // 面包屑优先取当前身份可见的菜单项名称与所属目录（vendor-access 双域各有入口名）
  const menuMetaByPage = useMemo(() => {
    const map = new Map<string, { name: string; section: string }>()
    for (const m of roleVisibleMenuItems) {
      if (m.type !== "page" || !m.pageId) continue
      if (map.has(m.pageId)) continue
      const parent = menuItems.find((p) => p.id === m.parentId)
      map.set(m.pageId, { name: m.name, section: parent?.name ?? "" })
    }
    return map
  }, [menuItems, roleVisibleMenuItems])

  const breadcrumb = (() => {
    const meta = menuMetaByPage.get(currentPage)
    return [
      meta?.section || pageSections[currentPage],
      meta?.name || pageLabels[currentPage],
    ].filter(Boolean)
  })()

  // 代表维护管理复用服务商「合作管理」的角色可见性（不修改冻结区 permissions.ts）
  const canSeeNavPage = (id: string) =>
    id === "rep-maintenance"
      ? visiblePages.has("vendor-access") || visiblePages.has("provider-partners")
      : visiblePages.has(id)

  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          if (!item.children) {
            if (item.disabled) return item
            return canSeeNavPage(item.id) ? item : null
          }
          const children = item.children.filter(
            (c) => c.disabled || canSeeNavPage(c.id),
          )
          // 改造前行为：目录至少要有一个「非置灰且有查看权限」的子项才显示，
          // 仅剩置灰项的目录整组隐藏
          if (!children.some((c) => !c.disabled && canSeeNavPage(c.id)))
            return null
          return { ...item, children }
        })
        .filter((item): item is NavItem => item !== null),
    }))
    .filter((group) => group.items.length > 0)

  useEffect(() => {
    const controlled = RESOURCE_PAGES.some((p) => p.id === currentPage)
    if (
      controlled &&
      currentPage !== "dashboard" &&
      !visiblePages.has(currentPage)
    ) {
      // 系统管理后台无工作台首页：越权/不可见页兜底回各自域的首页
      setCurrentPage(homePageOf(principal))
    }
  }, [visiblePages, currentPage, principal])

  const previewOrgName = preview
    ? (orgs.find((o) => o.id === preview.orgId)?.name ?? "")
    : ""
  const previewUserName = preview?.userId
    ? users.find((u) => u.id === preview.userId)?.name
    : undefined
  const isBaiyeeAI = currentPage === "baiyee-ai"
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const demoMs = reducedMotion ? 0 : 200

  function openMobileDemo() {
    if (mobileDemoCloseTimer.current) {
      window.clearTimeout(mobileDemoCloseTimer.current)
      mobileDemoCloseTimer.current = null
    }
    setShowUserMenu(false)
    setMobileDemoOpen(true)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setMobileDemoShown(true))
    })
  }

  function closeMobileDemo() {
    setMobileDemoShown(false)
    if (mobileDemoCloseTimer.current)
      window.clearTimeout(mobileDemoCloseTimer.current)
    mobileDemoCloseTimer.current = window.setTimeout(() => {
      setMobileDemoOpen(false)
      mobileDemoCloseTimer.current = null
    }, demoMs)
  }

  function openFullMobileDemo() {
    if (fullMobileDemoCloseTimer.current) {
      window.clearTimeout(fullMobileDemoCloseTimer.current)
      fullMobileDemoCloseTimer.current = null
    }
    setShowUserMenu(false)
    setFullMobileDemoOpen(true)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setFullMobileDemoShown(true))
    })
  }

  function closeFullMobileDemo() {
    setFullMobileDemoShown(false)
    if (fullMobileDemoCloseTimer.current)
      window.clearTimeout(fullMobileDemoCloseTimer.current)
    fullMobileDemoCloseTimer.current = window.setTimeout(() => {
      setFullMobileDemoOpen(false)
      fullMobileDemoCloseTimer.current = null
    }, demoMs)
  }

  useEffect(() => {
    if (!mobileDemoOpen && !fullMobileDemoOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (mobileDemoOpen) closeMobileDemo()
      if (fullMobileDemoOpen) closeFullMobileDemo()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mobileDemoOpen, fullMobileDemoOpen, demoMs])

  return (
    <div
      style={{
        display: "flex",
        height: "100%",
        background: isBaiyeeAI ? "#F7F7F5" : "#F5F7F8",
        overflow: "hidden",
      }}
    >
      {/* 窄屏（<768px）抽屉遮罩：侧栏改抽屉，主内容占满（清单 §11.4） */}
      {viewport.isNarrow && navDrawerOpen && (
        <div
          onClick={() => setNavDrawerOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 1390, background: "rgba(17,24,39,0.45)" }}
          aria-hidden
        />
      )}
      {/* Unmount original chrome on baiyee-AI. Do not hide with CSS: a later `display:'flex'` in this object previously overrode `none`. */}
      {!isBaiyeeAI && (!viewport.isNarrow || navDrawerOpen) && (
        <aside
          style={{
            display: "flex",
            width: SIDEBAR_W,
            flexShrink: 0,
            background: "var(--color-sidebar)",
            flexDirection: "column",
            overflow: "hidden",
            transition: "width 200ms cubic-bezier(0.25,0.46,0.45,0.94)",
            position: "relative",
            zIndex: 10,
            /* 窄屏抽屉形态：固定定位覆盖主内容 */
            ...(viewport.isNarrow
              ? { position: "fixed" as const, left: 0, top: 0, bottom: 0, height: "100vh" as const, zIndex: 1400 }
              : {}),
          }}
          aria-label="主导航"
        >
          {/* Logo */}
          <div
            style={{
              padding: sidebarCollapsed ? "16px 8px" : "16px 16px",
              borderBottom: "1px solid var(--color-sidebar-divider)",
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexShrink: 0,
            }}
          >
            <BrandLogo collapsed={sidebarCollapsed} />
          </div>

          {/* Nav */}
          <nav style={{ flex: 1, overflow: "auto", padding: "8px" }}>
            {visibleNavGroups.map((group, gi) => (
              <div key={gi} style={{ marginBottom: 4 }}>
                {group.label && !sidebarCollapsed && (
                  <div
                    style={{
                      padding: "10px 8px 4px",
                      fontSize: "var(--fs-10)",
                      fontWeight: 700,
                      color: "#4B5563",
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                    }}
                  >
                    {group.label}
                  </div>
                )}
                {group.label && sidebarCollapsed && gi > 0 && (
                  <div
                    style={{
                      height: 1,
                      background: "var(--color-sidebar-divider)",
                      margin: "8px 4px",
                    }}
                  />
                )}
                {group.items.map((item) => (
                  <NavGroup
                    key={item.id}
                    item={item}
                    currentPage={currentPage}
                    collapsed={sidebarCollapsed}
                    expanded={expandedGroups.has(item.id)}
                    onToggle={() => toggleGroup(item.id)}
                    onNavigate={navigate}
                  />
                ))}
              </div>
            ))}
          </nav>

          {/* Collapse toggle */}
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            style={{
              position: "absolute",
              right: -12,
              top: "50%",
              transform: "translateY(-50%)",
              width: 24,
              height: 24,
              borderRadius: "50%",
              background: "var(--color-sidebar-elev)",
              border: "1px solid var(--color-sidebar-line)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#9CA3AF",
              zIndex: 20,
            }}
            title={sidebarCollapsed ? "展开导航" : "折叠导航"}
          >
            {sidebarCollapsed ? (
              <ChevronRight size={12} />
            ) : (
              <ChevronLeft size={12} />
            )}
          </button>

          {/* Bottom: user */}
          <div
            style={{
              borderTop: "1px solid var(--color-sidebar-divider)",
              padding: sidebarCollapsed ? "12px 8px" : "12px 12px",
              flexShrink: 0,
            }}
          >
            {/* Sync status */}
            {!sidebarCollapsed && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  marginBottom: 10,
                  padding: "4px 8px",
                  borderRadius: "4px",
                  background:
                    "color-mix(in srgb, var(--color-sidebar-accent) 6%, transparent)",
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: "var(--color-sidebar-accent)",
                    boxShadow:
                      "0 0 6px color-mix(in srgb, var(--color-sidebar-accent) 60%, transparent)",
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: "var(--fs-11)", color: "#4B5563" }}>
                  数据已同步 · 09:30
                </span>
              </div>
            )}

          </div>
        </aside>
      )}

      {/* ── Main content ──────────────────────────────────────────────────── */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          minWidth: 0,
        }}
      >
        {preview && !isBaiyeeAI && (
          <PreviewBanner
            roleName={effectiveRole.name}
            orgName={previewOrgName}
            userName={previewUserName}
            onExit={() => {
              exitPreview()
              setCurrentPage("role-preview")
              addToast({ type: "info", title: "已退出预览模式" })
            }}
          />
        )}

        {/* Top bar */}
        {!isBaiyeeAI && (
          <header
            style={{
              height: 52,
              background: "#FFFFFF",
              borderBottom: "1px solid var(--color-border)",
              display: "flex",
              alignItems: "center",
              padding: viewport.isNarrow ? "0 12px" : "0 20px",
              gap: 12,
              flexShrink: 0,
              /* 个人中心弹层展开时抬高头部层级，压过页面遮罩（遮罩 z=50） */
              zIndex: showUserMenu ? 60 : 5,
            }}
          >
            {/* 窄屏抽屉开关 */}
            {viewport.isNarrow && (
              <button
                type="button"
                onClick={() => setNavDrawerOpen(true)}
                aria-label="打开导航菜单"
                aria-expanded={navDrawerOpen}
                style={{
                  width: 36,
                  height: 36,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px solid var(--color-border)",
                  borderRadius: 8,
                  background: "none",
                  cursor: "pointer",
                  color: "#374151",
                }}
              >
                <Menu size={17} />
              </button>
            )}
            {/* Breadcrumb */}
            <nav
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flex: 1,
                minWidth: 0,
              }}
            >
              {breadcrumb.map((crumb, i) => (
                <span
                  key={i}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  {i > 0 && (
                    <ChevronRight size={13} style={{ color: "#D1D5DB" }} />
                  )}
                  <span
                    style={{
                      fontSize: "var(--fs-13)",
                      color:
                        i === breadcrumb.length - 1
                          ? "var(--color-text-1)"
                          : "#9CA3AF",
                      fontWeight: i === breadcrumb.length - 1 ? 600 : 400,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxWidth: 220,
                    }}
                  >
                    {crumb}
                  </span>
                </span>
              ))}
              {breadcrumb.length === 0 && (
                <span
                  style={{
                    fontSize: "var(--fs-13)",
                    fontWeight: 600,
                    color: "var(--color-text-1)",
                  }}
                >
                  工作台
                </span>
              )}
              {dashboardVariant === "pharma" && (
                <button
                  type="button"
                  className="startup-guide-entry"
                  onClick={startupGuide.openDrawer}
                  title={`查看${STARTUP_GUIDE_TITLE}`}
                  style={viewport.isNarrow ? { display: "none" } : undefined}
                >
                  <Compass size={15} strokeWidth={2.2} aria-hidden="true" />
                  <span>新手引导</span>
                  <span className="startup-guide-entry__count">
                    {startupGuide.completedCount}/{startupGuide.total}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="project-intro-entry"
                onClick={() => window.open("/project-intro/index.html", "_blank", "noopener,noreferrer")}
                title="打开药合作重构项目介绍"
                style={viewport.isNarrow ? { display: "none" } : undefined}
              >
                <Presentation size={15} strokeWidth={2.2} />
                <span>项目介绍</span>
                <span className="project-intro-entry__pulse" aria-hidden="true" />
              </button>
            </nav>

            {/* Global search（<1200 隐藏静态占位，给面包屑与个人中心让位） */}
            {!viewport.isNarrow && !viewport.isTablet && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                height: 32,
                padding: "0 12px",
                background: "#F9FAFB",
                border: "1px solid var(--color-border)",
                borderRadius: "6px",
                width: 240,
                cursor: "text",
                flexShrink: 0,
              }}
            >
              <Search size={13} style={{ color: "#9CA3AF", flexShrink: 0 }} />
              <span style={{ fontSize: "var(--fs-13)", color: "#9CA3AF" }}>
                全局搜索…
              </span>
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: "var(--fs-11)",
                  color: "#D1D5DB",
                  padding: "1px 5px",
                  border: "1px solid var(--color-border)",
                  borderRadius: "3px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                ⌘K
              </span>
            </div>
            )}

            {/* Display preferences (personal, all roles) */}
            <DisplaySettingsMenu
              onNotice={(title) => addToast({ type: "info", title })}
            />

            {/* Notification（消息中心入口：真实派生未读，点击打开抽屉） */}
            <button
              ref={bellRef}
              aria-label={`消息中心，当前 ${notificationCount} 条未读`}
              onClick={() => setMsgCenterOpen(true)}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 36,
                height: 36,
                borderRadius: "8px",
                background: "none",
                border: "1px solid var(--color-border)",
                cursor: "pointer",
                color: "#6B7280",
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.background =
                  "#F9FAFB"
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.background =
                  "none"
              }}
            >
              <Bell size={16} />
              {notificationCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 3,
                    right: 3,
                    minWidth: 16,
                    height: 16,
                    borderRadius: "9999px",
                    background: "#C73A3A",
                    border: "1px solid #fff",
                    color: "#fff",
                    fontSize: "var(--fs-10)",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "0 3px",
                  }}
                >
                  {notificationCount > 99 ? "99+" : notificationCount}
                </span>
              )}
            </button>

            {/* 通知渠道（跨平台投递：浏览器通知 + 企微/飞书/钉钉机器人）
                徽标=机器人已推送数，故点击打开模拟客户端（推送所在处），设置面板由客户端内进入 */}
            <button
              aria-label={`机器人推送，已推送 ${nc.outbox.length} 条`}
              onClick={() => nc.setSimulatorOpen(true)}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 36,
                height: 36,
                borderRadius: "8px",
                background: "none",
                border: "1px solid var(--color-border)",
                cursor: "pointer",
                color: "#6B7280",
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.background = "#F9FAFB"
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.background = "none"
              }}
            >
              <Megaphone size={16} />
              {nc.outbox.length > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 3,
                    right: 3,
                    minWidth: 16,
                    height: 16,
                    borderRadius: "9999px",
                    background: "#176B5B",
                    border: "1px solid #fff",
                    color: "#fff",
                    fontSize: "var(--fs-10)",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "0 3px",
                  }}
                >
                  {nc.outbox.length > 99 ? "99+" : nc.outbox.length}
                </span>
              )}
            </button>

            {/* Enterprise + role pill 已砍（2026-09-18）：工作空间/身份/服务药厂信息
                与个人中心触发器、弹层重复；当前服务药厂看弹层或各工作台页头 */}

            {/* 个人中心：顶栏用户菜单（触发器+高保真弹层，样式见 components/UserMenu.css） */}
            <UserMenu
              principal={principal}
              identityTitle={identityTitle}
              dataScopeLabel={dataScopeLabel}
              servingPharmaName={servingPharma?.name}
              open={showUserMenu}
              onToggle={() => setShowUserMenu((v) => !v)}
              canSwitchPharma={
                !!servingPharma &&
                principal.realm === "TENANT" &&
                principal.tenantKind === "provider"
              }
              onSwitchPharma={() => void openPharmaSwitch()}
              onOpenRepMobileDemo={openMobileDemo}
              onOpenFullMobileDemo={openFullMobileDemo}
              fullMobileDemoActive={fullMobileDemoOpen || mobileDemoOpen}
              switchingAccount={switchingAccount}
              onSwitchAccount={(account) => void switchAccount(account)}
              onSignOut={() => {
                setShowUserMenu(false)
                void signOut()
              }}
              onNotice={(title) => addToast({ type: "info", title })}
              onOpenAccountSecurity={() => {
                setShowUserMenu(false)
                setAccountSecurityOpen(true)
              }}
              narrow={viewport.isNarrow}
            />
          </header>
        )}

        {/* 账号与安全：修改密码弹窗（2026-09-18 第一期缺口批次） */}
        {accountSecurityOpen && (
          <AccountSecurityModal
            principal={principal}
            onClose={() => setAccountSecurityOpen(false)}
            onChanged={(message) => addToast({ type: "success", title: "密码已修改", description: message })}
          />
        )}

        {/* 服务商合作状态常驻横幅：已暂停（黄色·仅收尾） / 已终止（灰色·只读归档），合作中不显示 */}
        {!isBaiyeeAI &&
          servingScope.isProviderSession &&
          servingScope.scope &&
          servingScope.cooperationStatus !== "active" && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: viewport.isNarrow ? "8px 12px" : "9px 20px",
                fontSize: 13,
                lineHeight: 1.5,
                flexShrink: 0,
                ...(servingScope.cooperationStatus === "paused"
                  ? {
                      background: "#FFFBEB",
                      borderBottom: "1px solid #FDE68A",
                      color: "#92400E",
                    }
                  : {
                      background: "#F1F5F9",
                      borderBottom: "1px solid #CBD5E1",
                      color: "#334155",
                    }),
              }}
            >
              {servingScope.cooperationStatus === "paused" ? (
                <TriangleAlert size={15} style={{ flexShrink: 0, color: "#D97706" }} aria-hidden />
              ) : (
                <Archive size={15} style={{ flexShrink: 0, color: "#475569" }} aria-hidden />
              )}
              <span>
                {servingScope.cooperationStatus === "paused"
                  ? `当前服务药厂「${servingScope.scope.pharmaName}」合作已暂停${servingScope.cooperationReason ? `（${servingScope.cooperationReason}）` : ""}：禁止承接新任务与新增拜访，在途任务可正常推进收尾与结算，历史数据可正常查阅导出。`
                  : `当前服务药厂「${servingScope.scope.pharmaName}」合作已终止${servingScope.cooperationReason ? `（${servingScope.cooperationReason}）` : ""}：当前为只读归档模式，仅支持查阅与导出历史业务数据，所有业务写操作已禁用。`}
              </span>
            </div>
          )}

        {/* 服务商未准入常驻横幅（《准入管理》：未准入不得承接业务）；落地引导页自带说明，不再重复 */}
        {!isBaiyeeAI &&
          providerAdmission.blocked &&
          providerAdmission.state &&
          currentPage !== "dashboard" && (
            <ProviderAdmissionNotice
              state={providerAdmission.state}
              onGoAccess={() => navigate("vendor-access")}
            />
          )}

        {/* Page content */}
        <main
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: isBaiyeeAI ? "hidden" : "auto",
          }}
        >
          {renderPage()}
        </main>
      </div>

      {/* 新手引导「业务启动步骤」抽屉（药厂会话；胶囊/欢迎卡共用入口，完成态由数据推导） */}
      <StartupGuideDrawer
        open={startupGuide.drawerOpen}
        onClose={startupGuide.closeDrawer}
        completedSteps={startupGuide.completedSteps}
        onNavigate={(page) => {
          startupGuide.closeDrawer()
          navigate(page)
        }}
      />

      {mobileDemoOpen && (
        <div
          className="demo-scene-overlay"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1400,
            opacity: mobileDemoShown ? 1 : 0,
            transition: reducedMotion ? "none" : `opacity ${demoMs}ms ease`,
          }}
        >
          <RepAppointmentMobileDemo
            onExit={closeMobileDemo}
            reducedMotion={reducedMotion}
          />
        </div>
      )}

      {fullMobileDemoOpen && (
        <div
          className="demo-scene-overlay"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1400,
            opacity: fullMobileDemoShown ? 1 : 0,
            transition: reducedMotion ? "none" : `opacity ${demoMs}ms ease`,
          }}
        >
          <FullMobileDemo onExit={closeFullMobileDemo} />
        </div>
      )}

      {/* 切换服务药厂浮层（免重新认证；确认后换发会话整树重建） */}
      {pharmaSwitchOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1400,
            background: "var(--color-canvas)",
            overflow: "auto",
          }}
        >
          {switchPharmas && principal.realm === "TENANT" ? (
            <PharmaGate
              principal={principal}
              pharmas={switchPharmas}
              mode="switch"
              onEnter={handleSwitchPharma}
              onClose={() => setPharmaSwitchOpen(false)}
            />
          ) : (
            <div
              style={{
                minHeight: "100vh",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--color-text-2)",
                fontSize: "var(--fs-14)",
              }}
            >
              正在加载服务药厂…
            </div>
          )}
        </div>
      )}

      {/* 切换企业浮层已砍（2026-09-18）：入口与接线移除，EnterpriseSwitchGate 组件保留沉睡 */}

      {/* Toast 容器在 Root 层（SessionToastContext） */}

      {/* Close user menu on outside click */}
      {showUserMenu && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 50 }}
          onClick={() => setShowUserMenu(false)}
        />
      )}

      {/* 消息中心抽屉：遮罩+抽屉均 fixed 于顶栏之下（2026-10-26） */}
      {msgCenterOpen && (
        <>
          <div className="mc-overlay" onClick={closeMsgCenter} />
          <MessageCenterDrawer
            principal={principal}
            mobile={viewport.isNarrow}
            onClose={closeMsgCenter}
            navigate={navigate}
            addToast={addToast}
          />
        </>
      )}

      {/* 通知渠道层（2026-10-26 跨平台投递）：设置面板 + 模拟办公客户端，均 fixed 自持开关 */}
      <NotifyChannelPanel />
      <BotSimulator onHandle={handleBotAction} />
    </div>
  )
}
