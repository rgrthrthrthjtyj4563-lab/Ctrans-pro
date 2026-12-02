/**
 * 服务商「选药厂」纯逻辑模型（极简版 · 2026-12-01）。
 *
 * 核心原则：
 *   1. 服务商本身是独立租户，合作关系与品种授权绝不阻断登录；
 *   2. 选药厂只作为「切换当前处理的合作药厂」选择器，卡片只展示【药厂名称 + 合作状态（合作中 / 已停止合作）】，
 *      不展示部门、区域、时间戳、停用备注、个人备案警告或红牌禁用废卡；
 *   3. 点击合作药厂一步直接进入/切换，无需单选框 + 确认按钮 + 二次确认弹窗。
 */
import type { AuthPrincipal, ServingPharma } from "../auth/authTypes"
import { enterablePharma } from "../auth/authTypes"
import {
  grantedPharmasForUser,
  latestRelationshipsOfProvider,
  visiblePharmasForUser,
} from "../data/cooperationModel"
import type { PageId } from "../types"

// ─── 受控页面与会话判定 ───────────────────────────────────────────────────────

/**
 * 服务商「药厂业务页」：打开时要求已选中服务药厂（按需门禁）。
 * 即服务商工作空间里按当前服务药厂取数的页面（任务执行 / 医院拜访 / 团队评价 / 业务明细导出）。
 */
export const PHARMA_SCOPED_PAGES: ReadonlySet<PageId> = new Set<PageId>([
  "task-dispatch",
  "hospital-visits",
  "performance-team",
  "biz-detail-export",
])

/** 服务商会话（TENANT · provider）：只有这类会话需要选服务药厂 */
export function isProviderSession(principal: AuthPrincipal | null | undefined): boolean {
  return Boolean(principal && principal.realm === "TENANT" && principal.tenantKind === "provider")
}

/** 当前页面在服务商会话下是否需要门禁（药厂 / 平台会话恒 false） */
export function needsPharmaScope(principal: AuthPrincipal | null | undefined, page: PageId): boolean {
  return isProviderSession(principal) && PHARMA_SCOPED_PAGES.has(page)
}

// ─── 合作状态标签（极简二态：合作中 / 已停止合作） ───────────────────────────

export type PharmaStateTone = "ok" | "warn" | "muted" | "block"

export interface PharmaStateMeta {
  tag: string
  tone: PharmaStateTone
  tip: string
}

/**
 * 药厂合作状态标签（与合作关系台账用词统一）：
 *   - 可进入药厂只显示企业级合作状态：「合作中」或「已停止合作」；
 *   - 个人备案状态不在选药厂层混排，停用内部备注不在选药厂层拼接。
 */
export function pharmaStateMeta(p: ServingPharma): PharmaStateMeta {
  if (p.blockedKind) {
    return { tag: "暂无有效授权", tone: "block", tip: "" }
  }
  if (p.status === "active") {
    return { tag: "合作中", tone: "ok", tip: "" }
  }
  return { tag: "已停止合作", tone: "muted", tip: "" }
}

// ─── 0 家可进入：按根因给出简洁空态 ─────────────────────────────────────────

export type NoPharmaReason = "no_relationship" | "no_scope" | "all_blocked"

export interface PharmaEmptyState {
  kind: NoPharmaReason
  title: string
  description: string
  /** 兼容历史接口形状（极简版不再向界面输出禁用清单） */
  items?: Array<{ id: string; name: string; reason: string }>
}

export interface NoPharmaInput {
  pharmas: ServingPharma[]
  /** 本服务商是否已有任何合作关系记录（含已停止） */
  hasRelationship: boolean
  /** 当前员工在本服务商内被授予的药厂集合是否为空 */
  grantedEmpty: boolean
}

/**
 * 没有可进入药厂时的空态说明：
 *   仅在尚未建立合作关系或合作关系已被删除（无可用合作药厂）时展示，
 *   不再引用已下线的「角色与数据范围分配药厂」或「品种授权阻断进入」口径。
 */
export function classifyNoPharmaState(input: NoPharmaInput): PharmaEmptyState {
  const { hasRelationship } = input
  if (!hasRelationship) {
    return {
      kind: "no_relationship",
      title: "暂无合作药厂",
      description: "贵司尚未与药厂建立合作关系：可前往「服务提供方准入」输入准入码发起准入，或联系药厂在「合作关系」中添加本企业码直接建立合作。",
    }
  }
  return {
    kind: "no_relationship",
    title: "暂无合作药厂",
    description: "当前暂无可进入的合作药厂：可前往「服务提供方准入」输入准入码发起准入，或联系药厂在「合作关系」中添加本企业码建立合作。",
  }
}

/** 从数据层现查根因（供浮层与门禁调用；修订号变化时由调用方重新执行） */
export function noPharmaStateOf(userId: string, providerTenantId: string): PharmaEmptyState {
  return classifyNoPharmaState({
    pharmas: visiblePharmasForUser(userId, providerTenantId),
    hasRelationship: latestRelationshipsOfProvider(providerTenantId).length > 0,
    grantedEmpty: (grantedPharmasForUser(userId, providerTenantId)?.pharmaTenantIds.length ?? 0) === 0,
  })
}

// ─── 门禁状态机（纯派生） ────────────────────────────────────────────────────

export interface PharmaSelectionRef {
  id: string
  name: string
}

export type PharmaGuardPhase =
  /** 已选服务药厂且仍可进入：渲染极简上下文条 + 业务页 */
  | { kind: "active"; target: ServingPharma; canSwitch: boolean }
  /** 尚未选择且可进入药厂恰 1 家：静默自动选中 */
  | { kind: "auto"; target: ServingPharma; stale?: PharmaSelectionRef }
  /** 尚未选择且可进入药厂 ≥ 2 家：页内极简列表一键进入 */
  | { kind: "pick"; options: ServingPharma[]; stale?: PharmaSelectionRef }
  /** 可进入药厂 0 家：按根因给出简洁空态 */
  | { kind: "empty"; state: PharmaEmptyState; stale?: PharmaSelectionRef }

export interface PharmaGuardInput extends NoPharmaInput {
  /** 会话当前已选服务药厂（可能已失效） */
  current?: PharmaSelectionRef
}

/**
 * 门禁分支派生：
 *   已选且仍可进入 → active（canSwitch = 可进入药厂数 >= 2）；
 *   否则按「未选中」处理：只要存在可进入药厂（无论 1 家还是多家）均默认自动选中第一家进入（auto），
 *   需要查看其他药厂时由用户主动切换；可进入为 0 家 → empty。
 */
export function pharmaGuardPhaseOf(input: PharmaGuardInput): PharmaGuardPhase {
  const { current, pharmas } = input
  const enterable = pharmas.filter((p) => enterablePharma(p))
  if (current) {
    const target = enterable.find((p) => p.id === current.id)
    if (target) return { kind: "active", target, canSwitch: enterable.length >= 2 }
  }
  const stale = current
  if (enterable.length >= 1) {
    return { kind: "auto", target: enterable[0], ...(stale ? { stale } : {}) }
  }
  return { kind: "empty", state: classifyNoPharmaState(input), ...(stale ? { stale } : {}) }
}

/** 原服务药厂已不可进入时的改选提示（仅 stale 存在时返回文案） */
export function staleSelectionNotice(stale: PharmaSelectionRef | undefined): string | null {
  if (!stale) return null
  return `原服务药厂「${stale.name}」当前不可用，请重新选择合作药厂。`
}
