/**
 * 企业间业务授权模型（药厂 ↔ 服务商）＋ 租户与成员身份聚合视图。
 *
 * 权限分层（重构方案 §三.4）：
 *   ① ProviderPharmaRelationship —— 药厂与服务商的合作关系（药厂控制：生效/暂停/终止）；
 *   ② BusinessAuthorization —— 药厂授予服务商的品种/项目/区域业务资格（药厂控制，可撤销）；
 *   ③ UserRoleAssignment.pharmaTenantIds / varietyNames —— 服务商管理员授予员工
 *      可处理哪些合作药厂与品种（只能收窄，不能扩大药厂给服务商的资格；
 *      唯一入口「角色与数据范围」页的「已授权成员」页签）；
 *   ④ FilingRecord —— 服务专员备案（业务资格：不阻断进入药厂，只拦学术拜访）。
 *
 * 员工可进入药厂（登录门页唯一派生口径）：
 *   员工被授予该药厂 ∧ 合作关系生效 ∧ 该药厂对服务商的业务授权有效
 *
 * 生产口径（原型注释）：真实系统由服务端逐请求过滤；localStorage 仅承载演示期数据。
 */

import type { BlockedKind, ServingPharma, TenantPrincipal, WarningKind } from "../auth/authTypes"
import { PLATFORM_WORKSPACE_NAME } from "../auth/authTypes"
import type { BizScopeItem, PermAuditEvent, PlatformRoleBinding, RoleAssignment, TenantKind, TenantMembership } from "./permissions"
import { PLATFORM_BINDINGS, PRESET_ROLES, TENANT_MEMBERSHIPS, bizScopeModeOf, enterpriseRootOf, nextId, nowStamp, resolveEffectiveBizScopes, seedCustomRoles } from "./permissions"
import { allOrgs, allUsers, allAssignments, persistRuntimeMemberships, runtimeMemberships, tenantLoginAllowed } from "./tenantRegistry"

// ─── 系统角色绑定（运行期内存态；登录网关与软件服务方账号页共享同一事实源） ─────────

let platformBindings: PlatformRoleBinding[] = PLATFORM_BINDINGS.map((b) => ({ ...b }))
const bindingListeners = new Set<() => void>()

/** 登录链路与软件服务方账号页统一读取 */
export function getPlatformBindings(): PlatformRoleBinding[] {
  return platformBindings
}

export function subscribePlatformBindings(cb: () => void): () => void {
  bindingListeners.add(cb)
  return () => bindingListeners.delete(cb)
}

export function grantPlatformBinding(input: {
  userId: string
  platformRoleId: string
  dutyScope: string
  actor: string
  reason: string
}): { ok: boolean; error?: string; binding?: PlatformRoleBinding } {
  if (!input.dutyScope.trim()) return { ok: false, error: "请填写职责范围" }
  if (!input.reason.trim()) return { ok: false, error: "请填写授予原因" }
  const today = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  const now = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())} ${p(today.getHours())}:${p(today.getMinutes())}`
  const binding: PlatformRoleBinding = {
    id: `pb-${Date.now().toString(36)}`,
    userId: input.userId,
    platformRoleId: input.platformRoleId,
    dutyScope: input.dutyScope.trim(),
    effectiveFrom: now.slice(0, 10),
    grantedBy: input.actor,
    grantedAt: now,
    status: "active",
    reason: input.reason.trim(),
  }
  platformBindings = [binding, ...platformBindings]
  bindingListeners.forEach((cb) => cb())
  pushBindingAudit({
    actor: input.actor,
    action: "授予系统角色绑定",
    target: `${allUsers().find((u) => u.id === input.userId)?.name ?? input.userId} × ${input.platformRoleId}`,
    resource: "platform-bindings.grant",
    reason: input.reason.trim(),
    afterSummary: `职责范围：${input.dutyScope.trim()} · 生效 ${binding.effectiveFrom}`,
  })
  return { ok: true, binding }
}

export function revokePlatformBinding(bindingId: string, actor: string, reason: string): { ok: boolean; error?: string } {
  const cur = platformBindings.find((b) => b.id === bindingId)
  if (!cur) return { ok: false, error: "绑定不存在" }
  if (cur.status !== "active") return { ok: false, error: "该绑定已回收" }
  if (!reason.trim()) return { ok: false, error: "请填写回收原因" }
  const today = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  const now = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())} ${p(today.getHours())}:${p(today.getMinutes())}`
  platformBindings = platformBindings.map((b) =>
    b.id === bindingId ? { ...b, status: "revoked" as const, revokedBy: actor, revokedAt: now, reason: reason.trim() } : b,
  )
  bindingListeners.forEach((cb) => cb())
  pushBindingAudit({
    actor,
    action: "回收系统角色绑定",
    target: `${allUsers().find((u) => u.id === cur.userId)?.name ?? cur.userId} × ${cur.platformRoleId}`,
    resource: "platform-bindings.revoke",
    reason: reason.trim(),
    beforeSummary: `职责范围：${cur.dutyScope} · ${cur.grantedAt} 授予`,
    afterSummary: "已回收 · 历史保留可查",
  })
  return { ok: true }
}

// ─── 系统角色绑定审计缓冲（2026-09-18 审计盲区补全） ─────────────────────────
// 绑定的授予/回收发生在纯数据层（无 React 上下文），与登录审计同构：写入模块级
// 缓冲，PermissionProvider 挂载时一次性并入审计页（跨会话可查）。

const pendingBindingAudits: PermAuditEvent[] = []

function pushBindingAudit(input: {
  actor: string
  action: string
  target: string
  resource: string
  reason: string
  beforeSummary?: string
  afterSummary?: string
}): void {
  pendingBindingAudits.unshift({
    id: nextId("PE"),
    time: nowStamp(),
    actor: input.actor,
    actorRole: "贝医系统管理员",
    org: PLATFORM_WORKSPACE_NAME,
    target: input.target,
    module: "系统角色绑定",
    action: input.action,
    resource: input.resource,
    decision: "允许",
    reason: input.reason,
    ...(input.beforeSummary ? { beforeSummary: input.beforeSummary } : {}),
    ...(input.afterSummary ? { afterSummary: input.afterSummary } : {}),
    requestId: nextId("req"),
    ip: "10.4.21.8",
    result: "成功",
  })
}

/** PermissionProvider 挂载时一次性取出绑定审计（与 drainLoginAuditEvents 同构） */
export function drainBindingAuditEvents(): PermAuditEvent[] {
  const drained = [...pendingBindingAudits]
  pendingBindingAudits.length = 0
  return drained
}

// ─── 租户与成员身份聚合（种子 + 软件服务方侧运行时建租户） ─────────────────────

export interface Tenant {
  id: string
  name: string
  kind: TenantKind
}

/** 全部企业租户（软件服务方不是租户；含运行时注册的租户企业根） */
export function allTenants(): Tenant[] {
  return allOrgs()
    .filter((o) => o.type === "pharma" || o.type === "provider")
    .map((o) => ({ id: o.id, name: o.name, kind: o.type === "pharma" ? "pharma" : "provider" }))
}

export function tenantById(id: string): Tenant | undefined {
  return allTenants().find((t) => t.id === id)
}

/** 2026-12-01 删除合作关系场景演示服务商名称兜底（不触碰冻结区 tenantRegistry） */
const DEMO_DELETE_PROVIDER_NAMES: Record<string, string> = {
  "org-provider-mingyuan": "明远医药推广有限公司",
  "org-provider-ankang": "安康合众推广服务有限公司",
  "org-provider-jiahe": "嘉和盛世医药服务有限公司",
}

export function tenantNameOf(id: string): string {
  return tenantById(id)?.name ?? DEMO_DELETE_PROVIDER_NAMES[id] ?? id
}

/**
 * 用户的成员身份：种子 TENANT_MEMBERSHIPS + 运行时租户成员派生
 * （租户注册表里的用户按其组织归属根节点派生一条成员身份）。
 */
/**
 * 租户成员关系运行时 store：种子 TENANT_MEMBERSHIPS + 软件服务方侧运行时租户成员派生。
 * 这是「用户属于哪个租户、挂在哪个部门」的唯一权威——授权、调岗、列表展示
 * 一律从这里读，不得再用 User.orgId / enterpriseRootOf(User.orgId) 反推。
 *
 * 持久化（2026-10-27）：每次变更把全量快照落进 tenantRegistry（persistRuntimeMemberships），
 * 启动时用快照按 id 覆盖种子、追加种子外的记录——调岗 / 建档 / 移除刷新与重新登录后不丢。
 */
function hydrateMemberships(): TenantMembership[] {
  const stored = runtimeMemberships()
  if (stored.length === 0) return TENANT_MEMBERSHIPS.map((m) => ({ ...m }))
  const byId = new Map(stored.map((m) => [m.id, m] as const))
  const seedIds = new Set(TENANT_MEMBERSHIPS.map((m) => m.id))
  const merged = TENANT_MEMBERSHIPS.map((m) => {
    const snap = byId.get(m.id)
    if (!snap) return { ...m }
    // 旧快照没有 responsibleRegions 字段时继承种子值：种子区域演示不因历史调岗快照而丢失
    if (!("responsibleRegions" in snap)) return { ...snap, responsibleRegions: m.responsibleRegions }
    return { ...snap }
  })
  for (const m of stored) {
    if (!seedIds.has(m.id)) merged.push({ ...m })
  }
  return merged
}

let tenantMembershipState: TenantMembership[] = hydrateMemberships()
const membershipListeners = new Set<() => void>()
let membershipRev = 0

function notifyMembershipChange(): void {
  membershipRev += 1
  persistRuntimeMemberships(tenantMembershipState)
  membershipListeners.forEach((cb) => cb())
}

/** 成员身份修订号（供 useSyncExternalStore 读取；仅因成员变更而变化） */
export function membershipRevision(): number {
  return membershipRev
}

/** 全量成员身份（含运行时租户按用户组织归属根派生的成员关系） */
export function getTenantMemberships(): TenantMembership[] {
  const out = [...tenantMembershipState]
  for (const user of allUsers()) {
    const root = enterpriseRootOf(allOrgs(), user.orgId)
    if (!root || (root.type !== "pharma" && root.type !== "provider")) continue
    if (out.some((m) => m.userId === user.id && m.tenantId === root.id)) continue
    out.push({
      id: `mb-rt-${user.id}-${root.id}`,
      userId: user.id,
      tenantId: root.id,
      tenantName: root.name,
      orgUnitId: user.orgId,
      status: "active",
      joinedAt: user.createdAt?.slice(0, 10) ?? "2026-09-15",
    })
  }
  return out
}

export function subscribeTenantMemberships(cb: () => void): () => void {
  membershipListeners.add(cb)
  return () => membershipListeners.delete(cb)
}

export function membershipsOfUser(userId: string): TenantMembership[] {
  return getTenantMemberships().filter((m) => m.userId === userId)
}

/** 用户在某租户的成员身份（无则 undefined；双企业成员各有一条） */
export function membershipOfUserInTenant(userId: string, tenantId: string): TenantMembership | undefined {
  return getTenantMemberships().find((m) => m.userId === userId && m.tenantId === tenantId)
}

/** 某租户的全部成员身份（授权页/用户管理/组织架构的名单来源） */
export function membershipsOfTenant(tenantId: string): TenantMembership[] {
  return getTenantMemberships().filter((m) => m.tenantId === tenantId)
}

/**
 * 成员身份是否参与权限计算：冻结 / 离职 / 移除成员不得进入租户与选择合作药厂
 * （只影响当前租户，绝不连坐自然人在其他企业的成员身份）；
 * 待激活由登录激活流程单独拦截（激活后参与计算）。
 */
export function membershipActive(m: TenantMembership | undefined): boolean {
  return Boolean(m && m.status !== "frozen" && m.status !== "removed" && m.status !== "left")
}

/**
 * 移除/离职成员（租户域唯一数据写入口）：终止该用户在【本企业】的成员身份。
 * 口径：只动 membership，不动 PermUser——自然人账号、其他企业身份、历史授权
 * 记录全部保留；登录链路经 memberStatusOf 感知 removed/left 拒绝进入本企业。
 * - status=removed（移除，如误建）或 left（办理离职）均为终止态，历史与审计保留；
 * - 运行时派生成员（如建租首位管理员）没有显式记录：补写一条显式终止记录，
 *   防止 getTenantMemberships 的派生逻辑把终止状态重新生成为 active。
 */
export function removeMembership(input: {
  userId: string
  tenantId: string
  actor: string
  /** 终止态：removed=移除（误建等）/ left=办理离职；缺省 removed */
  status?: "removed" | "left"
  /** 原因分类：离职 / 误建 / 其他（+ 自由文本说明） */
  kind: string
  note?: string
}): { ok: boolean; error?: string } {
  const status = input.status ?? "removed"
  const idx = tenantMembershipState.findIndex((m) => m.userId === input.userId && m.tenantId === input.tenantId)
  if (idx >= 0) {
    if (tenantMembershipState[idx].status === "removed" || tenantMembershipState[idx].status === "left") {
      return { ok: false, error: "该成员已处于终止状态" }
    }
    tenantMembershipState = tenantMembershipState.map((m, i) =>
      i === idx
        ? {
            ...m,
            status,
            removedAt: nowStamp(),
            removedBy: input.actor,
            removedKind: input.kind,
            ...(input.note?.trim() ? { removedNote: input.note.trim() } : {}),
          }
        : m,
    )
  } else {
    const root = allOrgs().find((o) => o.id === input.tenantId)
    tenantMembershipState = [
      {
        id: `mb-rt-${input.userId}-${input.tenantId}`,
        userId: input.userId,
        tenantId: input.tenantId,
        tenantName: root?.name ?? input.tenantId,
        orgUnitId: allUsers().find((u) => u.id === input.userId)?.orgId ?? input.tenantId,
        status,
        joinedAt: todayIso(),
        removedAt: nowStamp(),
        removedBy: input.actor,
        removedKind: input.kind,
        ...(input.note?.trim() ? { removedNote: input.note.trim() } : {}),
      },
      ...tenantMembershipState,
    ]
  }
  notifyMembershipChange()
  return { ok: true }
}

/**
 * 重新加入（终止后恢复）：仅 removed / left 成员可恢复；恢复为 active 并更新部门，
 * 终止留痕字段保留（removedAt/By/Kind 供追溯），rejoinedAt 记录恢复时间。
 */
export function rejoinMembership(input: {
  userId: string
  tenantId: string
  orgUnitId: string
}): { ok: boolean; error?: string; membership?: TenantMembership } {
  const idx = tenantMembershipState.findIndex((m) => m.userId === input.userId && m.tenantId === input.tenantId)
  if (idx < 0) return { ok: false, error: "该用户在本企业没有可恢复的成员记录，请直接新建用户" }
  const status = tenantMembershipState[idx].status
  if (status !== "removed" && status !== "left") return { ok: false, error: "仅已移除或已离职的成员可重新加入" }
  const next: TenantMembership = {
    ...tenantMembershipState[idx],
    orgUnitId: input.orgUnitId,
    status: "active",
    rejoinedAt: nowStamp(),
  }
  tenantMembershipState = tenantMembershipState.map((m, i) => (i === idx ? next : m))
  notifyMembershipChange()
  return { ok: true, membership: next }
}

/**
 * 激活成员身份（2026-11-25 拍板 · 后台建号不收验证码）：
 * 仅 pending_activation 可激活（首登短信验证码登录自动激活，或管理员建档未激活时同步
 * 激活）；已激活/冻结/终止态不在此改。activatedAt 记录首次激活时间。
 */
export function activateMembership(input: {
  userId: string
  tenantId: string
  /** 激活方式：sms_login=本人首登短信验证码激活；admin_edit=管理员修正手机号时同步激活 */
  via?: "sms_login" | "admin_edit"
}): { ok: boolean; error?: string; membership?: TenantMembership } {
  const idx = tenantMembershipState.findIndex((m) => m.userId === input.userId && m.tenantId === input.tenantId)
  if (idx < 0) return { ok: false, error: "该用户在本企业没有成员记录" }
  const cur = tenantMembershipState[idx]
  if (cur.status !== "pending_activation") return { ok: false, error: "该成员不处于待激活状态" }
  const next: TenantMembership = {
    ...cur,
    status: "active",
    activatedAt: nowStamp(),
    ...(input.via ? { activatedVia: input.via } : {}),
  }
  tenantMembershipState = tenantMembershipState.map((m, i) => (i === idx ? next : m))
  notifyMembershipChange()
  return { ok: true, membership: next }
}

/**
 * 新建成员 / 调岗 / 兼职部门与资料维护的统一写入口（TenantMembership 唯一 UPSERT）。
 * 存在成员身份 → 按 input 更新传入的字段（未传入的字段保持不变；orgUnitId 传 null
 * 表示不动主部门）；不存在 → 以当前租户新建成员身份（跨企业建档场景：同一手机号
 * 自然人在另一企业的成员身份不受任何影响）。
 */
export function upsertMembership(input: {
  userId: string
  tenantId: string
  /** 主属部门；缺省 = 保持现状（仅更新资料/状态时使用） */
  orgUnitId?: string
  tenantName?: string
  jobTitle?: string
  employeeNo?: string
  secondaryOrgUnitIds?: string[]
  status?: TenantMembership["status"]
}): TenantMembership {
  const idx = tenantMembershipState.findIndex((m) => m.userId === input.userId && m.tenantId === input.tenantId)
  if (idx >= 0) {
    const cur = tenantMembershipState[idx]
    const next: TenantMembership = {
      ...cur,
      ...(input.orgUnitId ? { orgUnitId: input.orgUnitId } : {}),
      ...(input.tenantName ? { tenantName: input.tenantName } : {}),
      ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
      ...(input.employeeNo !== undefined ? { employeeNo: input.employeeNo } : {}),
      ...(input.secondaryOrgUnitIds !== undefined ? { secondaryOrgUnitIds: [...input.secondaryOrgUnitIds] } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    }
    tenantMembershipState = tenantMembershipState.map((m, i) => (i === idx ? next : m))
    notifyMembershipChange()
    return next
  }
  const org = allOrgs().find((o) => o.id === input.orgUnitId)
  const created: TenantMembership = {
    id: `mb-rt-${input.userId}-${input.tenantId}`,
    userId: input.userId,
    tenantId: input.tenantId,
    tenantName: input.tenantName ?? org?.name ?? input.tenantId,
    orgUnitId: input.orgUnitId ?? input.tenantId,
    status: input.status ?? "active",
    joinedAt: todayIso(),
    ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
    ...(input.employeeNo !== undefined ? { employeeNo: input.employeeNo } : {}),
    ...(input.secondaryOrgUnitIds !== undefined ? { secondaryOrgUnitIds: [...input.secondaryOrgUnitIds] } : {}),
  }
  tenantMembershipState = [created, ...tenantMembershipState]
  notifyMembershipChange()
  return created
}

/**
 * 部门迁移批量落库（组织架构「停用部门 → 成员迁移」唯一写入口）：
 * 把主属部门 / 兼职部门命中 fromOrgIds 的成员一次性迁入 toOrgId（兼职去重），
 * 同步持久化快照。绝不触碰 PermUser.orgId 主档与其他租户成员身份。
 */
export function moveMembershipsBulk(input: { fromOrgIds: string[]; toOrgId: string }): number {
  const from = new Set(input.fromOrgIds)
  let moved = 0
  tenantMembershipState = tenantMembershipState.map((m) => {
    let changed = false
    let next = m
    if (from.has(m.orgUnitId) && m.orgUnitId !== input.toOrgId) {
      next = { ...next, orgUnitId: input.toOrgId }
      changed = true
    }
    if (next.secondaryOrgUnitIds?.some((id) => from.has(id))) {
      const merged = [...new Set(next.secondaryOrgUnitIds.map((id) => (from.has(id) ? input.toOrgId : id)))]
        .filter((id) => id !== next.orgUnitId)
      next = { ...next, secondaryOrgUnitIds: merged }
      changed = true
    }
    if (changed) {
      moved += 1
      return next
    }
    return m
  })
  if (moved > 0) notifyMembershipChange()
  return moved
}

/**
 * 配置成员的负责区域（2026-10-27 方向修订）：只改 responsibleRegions，不动部门归属与角色授权。
 * 传入空数组 = 未配置（该成员看不到区域受控的业务数据，但角色不受影响）。
 */
export function setMembershipRegions(input: {
  userId: string
  tenantId: string
  regions: string[]
}): { ok: boolean; error?: string; membership?: TenantMembership } {
  const idx = tenantMembershipState.findIndex((m) => m.userId === input.userId && m.tenantId === input.tenantId)
  if (idx < 0) return { ok: false, error: "该用户不是本企业成员" }
  const next: TenantMembership = { ...tenantMembershipState[idx], responsibleRegions: [...input.regions] }
  tenantMembershipState = tenantMembershipState.map((m, i) => (i === idx ? next : m))
  notifyMembershipChange()
  return { ok: true, membership: next }
}

// ─── 新建成员 · 手机号智能识别（一手机号多企业建档，2026-11 拍板） ─────────────

export type PhoneIdentityResolution =
  | { kind: "new" }
  | { kind: "exists_elsewhere"; user: { id: string; name: string; account: string; phone: string }; memberships: TenantMembership[] }
  | { kind: "already_member"; user: { id: string; name: string; account: string; phone: string }; membership: TenantMembership }
  | { kind: "reactivatable"; user: { id: string; name: string; account: string; phone: string }; membership: TenantMembership }

/**
 * 新建成员弹窗的手机号先行查重（情况 A/B/C/重新加入）：
 * - new：平台新自然人（建 PermUser + 本租户成员身份）；
 * - exists_elsewhere：手机号已注册平台账号但不在本企业 → 免重复注册，直接建本租户
 *   TenantMembership（红线条 3：绝不允许「该手机号已绑定其他账号」阻断）；
 * - already_member：已在本企业且成员身份有效 → 阻断；
 * - reactivatable：曾在本企业但已移除/离职 → 引导「重新加入」。
 */
export function resolvePhoneIdentity(phone: string, tenantId: string): PhoneIdentityResolution {
  const trimmed = phone.trim()
  if (!/^1\d{10}$/.test(trimmed)) return { kind: "new" }
  const user = allUsers().find((u) => u.phone === trimmed)
  if (!user) return { kind: "new" }
  const brief = { id: user.id, name: user.name, account: user.account, phone: user.phone }
  const membership = membershipOfUserInTenant(user.id, tenantId)
  if (!membership) {
    return { kind: "exists_elsewhere", user: brief, memberships: membershipsOfUser(user.id) }
  }
  if (membership.status === "removed" || membership.status === "left") {
    return { kind: "reactivatable", user: brief, membership }
  }
  return { kind: "already_member", user: brief, membership }
}

// ─── 合作关系（药厂控制 · 二态收口：合作中 / 已停止） ────────────────────────────

export type RelationshipStatus = "active" | "stopped"

/** 合作关系状态变更流水（保留建立/停止/恢复全量历史；兼容旧版 paused/terminated 历史流水展示） */
export interface RelationshipStatusLog {
  action: "created" | "stopped" | "resumed" | "paused" | "terminated"
  at: string
  actor: string
  reason?: string
}

/** 外部准入导入的可追溯信息（source=manual 时由导入流程写入；存量数据缺省 = 未记录） */
export interface RelationshipImportMeta {
  importBatchId?: string
  /** 导入时间（合作生效日 = 导入当天，不代表外部实际审核通过日期） */
  importedAt?: string
  importedBy?: string
  /** 导入声明原文（审核责任由本厂承担） */
  declaration?: string
}

export interface ProviderPharmaRelationship {
  id: string
  pharmaTenantId: string
  providerTenantId: string
  /** 合作生效起点（准入联动=准入通过日；线下导入=导入当天） */
  effectiveFrom: string
  status: RelationshipStatus
  /** 关系来源：access=服务商准入审核通过联动（缺省值，存量兼容）；manual=药厂外部已准入批量导入 */
  source?: "access" | "manual"
  importMeta?: RelationshipImportMeta
  stoppedAt?: string
  /** 停止原因说明（可选） */
  stoppedReason?: string
  /** 最近一次状态变更时间（建立/停止/恢复） */
  lastChangedAt?: string
  /** 最近一次状态变更说明 */
  lastChangedReason?: string
  /** 本周期的状态变更流水（倒序：最新在前） */
  statusLogs?: RelationshipStatusLog[]
  lastUsedAt?: string
}

/** 关系来源展示标签（2026-10-20 服务商管理整合：manual=外部准入 / access=平台准入） */
export function relationshipSourceLabel(source?: "access" | "manual"): string {
  return source === "manual" ? "外部准入" : "平台准入"
}

/** 业务授权（药厂 → 服务商：品种/项目/区域资格） */
export type BusinessAuthKind = "variety" | "project" | "region"
export type BusinessAuthStatus = "active" | "pending" | "revoked" | "expired"

export interface BusinessAuthorization {
  id: string
  relationshipId: string
  kind: BusinessAuthKind
  items: string[]
  /**
   * 品种授权的行级区域（kind=variety 时可选）：与旧 VarietyProviderAuth 的
   * provider×品种×区域三元组对齐；缺省 = 该关系全部区域授权（kind=region）。
   */
  lineRegions?: string[]
  /**
   * 品种 × 规格（2026-12-01）：items 里每个品种实际勾选的品规档案 ID（品种登记键 → 品规 ID）。
   * 缺省 = 该品种全部品规（按品种整体授权的历史记录）。查重、编辑回显、页面展示都按它收窄到规格；
   * 下游任务范围目前仍按品种名匹配，正式实现时需同步按品规收窄。
   */
  itemSpecs?: Record<string, string[]>
  status: BusinessAuthStatus
  /** 生效期（独立字段）：起始日期；缺省 = 授予当日 */
  effectiveFrom?: string
  /** 生效期（独立字段）：失效日期；到期后授权自动转为「已失效」 */
  effectiveTo?: string
  grantedBy: string
  grantedAt: string
  revokedAt?: string
  revokedBy?: string
  reason?: string
}

/** 授权的运行时生效状态：撤销优先，其次按生效期判定已失效或未开始 */
export function businessAuthRuntimeStatus(auth: BusinessAuthorization): BusinessAuthStatus {
  if (auth.status === "revoked") return "revoked"
  const today = todayIso()
  if (auth.effectiveTo && auth.effectiveTo < today) return "expired"
  if (auth.effectiveFrom && auth.effectiveFrom > today) return "pending"
  return "active"
}

/** 人员备案记录（业务资格；不阻断登录与进入药厂，仅拦学术拜访等业务动作） */
export interface FilingRecord {
  id: string
  userId: string
  pharmaTenantId: string
  status: "approved" | "pending" | "rejected" | "expired" | "suspended"
  validUntil?: string
  note?: string
}

export interface CooperationCooperationAudit {
  reasonCode: string
  target: string
  detail?: string
}

interface CooperationState {
  /** v5：2026-12-01 补充合作关系删除全场景演示行（仅授权 / 仅合同 / 授权+合同），v4 存量平滑补入 */
  version: 5
  relationships: ProviderPharmaRelationship[]
  authorizations: BusinessAuthorization[]
  filings: FilingRecord[]
}

const STORAGE_KEY = "baiyee-cooperation-v1"

/** 2026-12-01 删除合作关系演示行：覆盖「仅有品种授权」「仅有归档合同」「既有品种授权又有归档合同」 */
const DEMO_DELETE_RELATIONSHIPS: ProviderPharmaRelationship[] = [
  {
    id: "rel-baiyi-mingyuan",
    pharmaTenantId: "org-pharma",
    providerTenantId: "org-provider-mingyuan",
    effectiveFrom: "2026-10-08",
    status: "active",
    source: "manual",
    lastChangedAt: "2026-10-08 11:20",
    lastChangedReason: "外部已准入导入建立合作（演示：仅有品种授权、无合同无任务）",
    statusLogs: [{ action: "created", at: "2026-10-08 11:20", actor: "王敏", reason: "外部已准入导入建立合作" }],
    importMeta: {
      importBatchId: "imp-seed-2026-10-08",
      importedAt: "2026-10-08 11:20",
      importedBy: "王敏",
      declaration: "本批次服务提供方均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。",
    },
  },
  {
    id: "rel-baiyi-ankang",
    pharmaTenantId: "org-pharma",
    providerTenantId: "org-provider-ankang",
    effectiveFrom: "2026-10-12",
    status: "active",
    source: "manual",
    lastChangedAt: "2026-10-12 09:30",
    lastChangedReason: "外部已准入导入建立合作（演示：仅有归档合同、无授权无任务）",
    statusLogs: [{ action: "created", at: "2026-10-12 09:30", actor: "王敏", reason: "外部已准入导入建立合作" }],
    importMeta: {
      importBatchId: "imp-seed-2026-10-12",
      importedAt: "2026-10-12 09:30",
      importedBy: "王敏",
      declaration: "本批次服务提供方均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。",
    },
  },
  {
    id: "rel-baiyi-jiahe",
    pharmaTenantId: "org-pharma",
    providerTenantId: "org-provider-jiahe",
    effectiveFrom: "2026-10-18",
    status: "active",
    source: "access",
    lastChangedAt: "2026-10-18 15:50",
    lastChangedReason: "平台准入审核通过（演示：既有品种授权又有归档合同、无任务）",
    statusLogs: [{ action: "created", at: "2026-10-18 15:50", actor: "王敏", reason: "平台准入审核通过" }],
  },
]

const DEMO_DELETE_AUTHORIZATIONS: BusinessAuthorization[] = [
  { id: "ba-demo-mingyuan-1", relationshipId: "rel-baiyi-mingyuan", kind: "variety", items: ["阿托伐他汀钙片", "氨氯地平片"], lineRegions: ["浙江省"], status: "active", grantedBy: "李航", grantedAt: "2026-10-09 10:00" },
  { id: "ba-demo-jiahe-1", relationshipId: "rel-baiyi-jiahe", kind: "variety", items: ["二甲双胍缓释片", "奥美拉唑肠溶胶囊"], lineRegions: ["江苏省", "浙江省"], status: "active", grantedBy: "李航", grantedAt: "2026-10-18 16:00" },
  { id: "ba-demo-jiahe-2", relationshipId: "rel-baiyi-jiahe", kind: "variety", items: ["瑞舒伐他汀钙片"], lineRegions: ["广东省"], status: "active", grantedBy: "李航", grantedAt: "2026-10-18 16:05" },
]

function buildSeedState(): CooperationState {
  return {
    version: 5,
    relationships: [
      // 东方恒业（org-provider-east）与五家药厂
      { id: "rel-baiyi-east", pharmaTenantId: "org-pharma", providerTenantId: "org-provider-east", effectiveFrom: "2026-05-01", status: "active", lastUsedAt: "2026-09-10 18:32" },
      { id: "rel-huakang-east", pharmaTenantId: "org-pharma-huakang", providerTenantId: "org-provider-east", effectiveFrom: "2026-06-10", status: "active", lastUsedAt: "2026-09-08 17:20" },
      // 康宁：已停止演示（原有效品种授权保留；停止后不可发新任务，旧单按原流程继续履行）
      {
        id: "rel-kangning-east",
        pharmaTenantId: "org-pharma-kangning",
        providerTenantId: "org-provider-east",
        effectiveFrom: "2026-07-01",
        status: "stopped",
        stoppedAt: "2026-08-31",
        stoppedReason: "合作协议续签中，暂不发出新任务",
        lastChangedAt: "2026-08-31 14:20",
        lastChangedReason: "合作协议续签中，暂不发出新任务",
        lastUsedAt: "2026-08-30 17:10",
        statusLogs: [
          { action: "stopped", at: "2026-08-31 14:20", actor: "康宁-高翔", reason: "合作协议续签中，暂不发出新任务" },
        ],
      },
      // 海川：已停止演示（保留历史已撤销的旧授权，不批量恢复；旧数据按原有权限查阅导出）
      {
        id: "rel-haichuan-east",
        pharmaTenantId: "org-pharma-haichuan",
        providerTenantId: "org-provider-east",
        effectiveFrom: "2026-01-15",
        status: "stopped",
        source: "access",
        stoppedAt: "2026-08-20",
        stoppedReason: "年度推广协议到期停止合作",
        lastChangedAt: "2026-08-20 15:00",
        lastChangedReason: "年度推广协议到期停止合作",
        lastUsedAt: "2026-08-18 16:45",
        statusLogs: [
          { action: "stopped", at: "2026-08-20 15:00", actor: "海川-周明", reason: "年度推广协议到期停止合作" },
        ],
      },
      // 泽康：合作中但品种授权被药厂单独撤销演示
      { id: "rel-zekang-east", pharmaTenantId: "org-pharma-zekang", providerTenantId: "org-provider-east", effectiveFrom: "2026-07-20", status: "active" },
      // 智联科技与百益：外部准入演示行（2026-10-20 服务商管理整合——种子按外部已准入
      // 导入口径演示「合作中 / 外部准入」；仅无存量存储的新浏览器生效，不清空已有演示数据）
      {
        id: "rel-baiyi-smart",
        pharmaTenantId: "org-pharma",
        providerTenantId: "org-provider-smart",
        effectiveFrom: "2026-05-15",
        status: "active",
        source: "manual",
        importMeta: {
          importBatchId: "imp-seed-2026-05-15",
          importedAt: "2026-05-15 10:20",
          importedBy: "李航",
          declaration: "本批次服务提供方均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。",
        },
      },
      // 康晟云服 / 永泰汇通与百益（统一业务授权后承载既有任务链口径）
      { id: "rel-baiyi-kangsheng", pharmaTenantId: "org-pharma", providerTenantId: "org-provider-kangsheng", effectiveFrom: "2026-03-01", status: "active", lastUsedAt: "2026-09-02 15:10" },
      { id: "rel-baiyi-yongtai", pharmaTenantId: "org-pharma", providerTenantId: "org-provider-yongtai", effectiveFrom: "2026-02-01", status: "active", lastUsedAt: "2026-08-28 10:00" },
      // 泰合医学与百益（2026-09-21 准入演示）：合作生效但无任何业务授权——
      // 演示「准入通过后待品种授权」衔接提示（门页/任务过滤按 品种授权 拦截）
      { id: "rel-baiyi-taihe", pharmaTenantId: "org-pharma", providerTenantId: "org-rt-taihe", effectiveFrom: "2026-08-05", status: "active" },
      // 启辰 × 百益：2026-12-01「合作关系删除」演示行——外部准入导错、从未配置授权也未发过任务，
      // 台账可直接删除。启辰平台服务于 2026-09-10 暂停（晚于导入日），台账行带「异常」标签属预期。
      {
        id: "rel-baiyi-qichen",
        pharmaTenantId: "org-pharma",
        providerTenantId: "org-rt-qichen",
        effectiveFrom: "2026-09-02",
        status: "active",
        source: "manual",
        lastChangedAt: "2026-09-02 10:05",
        lastChangedReason: "外部已准入导入建立合作",
        statusLogs: [{ action: "created", at: "2026-09-02 10:05", actor: "王敏", reason: "外部已准入导入建立合作" }],
        importMeta: {
          importBatchId: "imp-seed-2026-09-02",
          importedAt: "2026-09-02 10:05",
          importedBy: "王敏",
          declaration: "本批次服务提供方均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。",
        },
      },
      ...DEMO_DELETE_RELATIONSHIPS.map((r) => ({ ...r })),
    ],
    authorizations: [
      // 百益 × 东方恒业：品种行级区域对齐任务链口径（阿托伐他汀·陕西 / 氨氯地平·广东 / 奥美拉唑·广东）
      { id: "ba-01", relationshipId: "rel-baiyi-east", kind: "variety", items: ["阿托伐他汀钙片"], lineRegions: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:00" },
      { id: "ba-01b", relationshipId: "rel-baiyi-east", kind: "variety", items: ["氨氯地平片"], lineRegions: ["广东省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:01" },
      { id: "ba-01c", relationshipId: "rel-baiyi-east", kind: "variety", items: ["奥美拉唑肠溶胶囊"], lineRegions: ["广东省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:01" },
      // 2026-10-16 扩容：东方恒业品种授权到 20 个，演示任务创建「多品种可搜索多选」规模
      // （品种见 mockData V-007~V-020；雷贝拉唑挂专科价目表=跨表演示。2026-11-30 起氟伐他汀/瑞舒伐他汀/辛伐他汀已挂标准价目表，不再作禁选演示）。
      // demoBizPairs（拜访/绩效演示矩阵）未跟扩：新品种无历史拜访/绩效数据属预期。
      { id: "ba-01d", relationshipId: "rel-baiyi-east", kind: "variety", items: ["二甲双胍缓释片", "缬沙坦胶囊", "硝苯地平控释片", "美托洛尔缓释片", "氯沙坦钾片", "非洛地平缓释片", "格列美脲片", "瑞格列奈片", "西格列汀片", "达格列净片", "铝碳酸镁咀嚼片", "莫沙必利片", "恩替卡韦分散片"], lineRegions: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:05" },
      { id: "ba-01e", relationshipId: "rel-baiyi-east", kind: "variety", items: ["雷贝拉唑钠肠溶片"], lineRegions: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:06" },
      { id: "ba-01f", relationshipId: "rel-baiyi-east", kind: "variety", items: ["瑞舒伐他汀钙片", "辛伐他汀片", "氟伐他汀钠胶囊"], lineRegions: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:07" },
      { id: "ba-02", relationshipId: "rel-baiyi-east", kind: "region", items: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:02" },
      { id: "ba-03", relationshipId: "rel-baiyi-east", kind: "project", items: ["百益陕西推广项目"], status: "active", grantedBy: "李航", grantedAt: "2026-05-06 10:04" },
      { id: "ba-04", relationshipId: "rel-huakang-east", kind: "variety", items: ["奥美拉唑肠溶胶囊"], lineRegions: ["陕西省", "甘肃省"], status: "active", grantedBy: "华康-王岚", grantedAt: "2026-06-15 09:30" },
      { id: "ba-05", relationshipId: "rel-huakang-east", kind: "region", items: ["陕西省", "甘肃省"], status: "active", grantedBy: "华康-王岚", grantedAt: "2026-06-15 09:32" },
      { id: "ba-06", relationshipId: "rel-kangning-east", kind: "variety", items: ["氨氯地平片"], lineRegions: ["陕西省"], status: "active", grantedBy: "康宁-高翔", grantedAt: "2026-07-05 14:00" },
      // 海川：合作终止联动撤销的历史品种授权（终止只读归档态用于还原历史品种与区域范围）
      {
        id: "ba-haichuan-01",
        relationshipId: "rel-haichuan-east",
        kind: "variety",
        items: ["瑞舒伐他汀钙片"],
        lineRegions: ["陕西省"],
        status: "revoked",
        grantedBy: "海川-周明",
        grantedAt: "2026-01-20 09:30",
        revokedAt: "2026-08-20 15:00",
        revokedBy: "海川-周明",
        reason: "合作终止联动：年度推广协议到期终止",
      },
      // 泽康：品种授权已被药厂撤销 → 员工即使被授予该药厂也不可进入
      { id: "ba-07", relationshipId: "rel-zekang-east", kind: "variety", items: ["酒石酸美托洛尔片"], status: "revoked", grantedBy: "泽康-秦峰", grantedAt: "2026-07-25 10:10", revokedAt: "2026-09-10 16:40", revokedBy: "泽康-秦峰", reason: "合作范围调整，品种推广资格收回" },
      // 百益 × 智联（对齐旧 AUTH-001/009/010：阿托伐他汀 4 区域 / 二甲双胍 陕苏 / 辛伐他汀 陕）
      { id: "ba-08", relationshipId: "rel-baiyi-smart", kind: "variety", items: ["阿托伐他汀钙片"], lineRegions: ["陕西省", "江苏省", "浙江省", "广东省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-20 11:00" },
      { id: "ba-08b", relationshipId: "rel-baiyi-smart", kind: "variety", items: ["二甲双胍缓释片"], lineRegions: ["陕西省", "江苏省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-20 11:01" },
      { id: "ba-08c", relationshipId: "rel-baiyi-smart", kind: "variety", items: ["辛伐他汀片"], lineRegions: ["陕西省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-20 11:01" },
      // 问卷计价桥接（2026-11-10）：希刻劳/泰诺林 授权智联（陕西/江苏）与东方恒业（希刻劳 · 广东），支撑问卷任务发包
      { id: "ba-08d", relationshipId: "rel-baiyi-smart", kind: "variety", items: ["希刻劳", "泰诺林"], lineRegions: ["陕西省", "江苏省"], status: "active", grantedBy: "李航", grantedAt: "2026-11-10 10:00" },
      { id: "ba-01g", relationshipId: "rel-baiyi-east", kind: "variety", items: ["希刻劳"], lineRegions: ["广东省"], status: "active", grantedBy: "李航", grantedAt: "2026-11-10 10:01" },
      { id: "ba-09", relationshipId: "rel-baiyi-smart", kind: "region", items: ["江苏省"], status: "active", grantedBy: "李航", grantedAt: "2026-05-20 11:02" },
      // 百益 × 康晟云服（对齐旧 AUTH-002/005/006）
      { id: "ba-10", relationshipId: "rel-baiyi-kangsheng", kind: "variety", items: ["二甲双胍缓释片"], lineRegions: ["山东省"], status: "active", grantedBy: "李航", grantedAt: "2026-03-01 09:00" },
      { id: "ba-10b", relationshipId: "rel-baiyi-kangsheng", kind: "variety", items: ["奥美拉唑肠溶胶囊"], lineRegions: ["浙江省"], status: "active", grantedBy: "李航", grantedAt: "2026-03-01 09:01" },
      { id: "ba-10c", relationshipId: "rel-baiyi-kangsheng", kind: "variety", items: ["氨氯地平片"], lineRegions: ["北京"], status: "active", grantedBy: "李航", grantedAt: "2026-03-01 09:02" },
      // 百益 × 永泰汇通（对齐旧 AUTH-003/008）
      { id: "ba-11", relationshipId: "rel-baiyi-yongtai", kind: "variety", items: ["二甲双胍缓释片"], lineRegions: ["北京"], status: "active", grantedBy: "李航", grantedAt: "2026-02-01 09:00" },
      { id: "ba-11b", relationshipId: "rel-baiyi-yongtai", kind: "variety", items: ["瑞舒伐他汀钙片"], lineRegions: ["全国"], status: "active", grantedBy: "李航", grantedAt: "2026-02-01 09:01" },
      ...DEMO_DELETE_AUTHORIZATIONS.map((a) => ({ ...a })),
    ],
    filings: [
      // 杨明 × 华康：备案待审核 → 门页警告卡（可进入、不可学术拜访）
      { id: "fr-01", userId: "u-yangming", pharmaTenantId: "org-pharma-huakang", status: "pending", note: "备案材料审核中" },
      { id: "fr-02", userId: "u-yangming", pharmaTenantId: "org-pharma", status: "approved", validUntil: "2027-06-01" },
      { id: "fr-03", userId: "u-huangfeng", pharmaTenantId: "org-pharma", status: "approved", validUntil: "2027-03-01" },
      { id: "fr-04", userId: "u-lichen", pharmaTenantId: "org-pharma", status: "approved", validUntil: "2026-12-31" },
    ],
  }
}

let state: CooperationState = loadState()
const listeners = new Set<() => void>()

/**
 * 数据修订号：每次 commit/重置/跨 tab 同步自增。业务页的会话范围 memo 以它为依赖，
 * 使「暂停合作 / 撤销授权」对已登录会话即时生效（默认拒绝，而非下次登录才拦截）。
 */
let revision = 0

/** 当前修订号（供 useSyncExternalStore 读取；仅因数据变化而变化） */
export function cooperationRevision(): number {
  return revision
}

function migrateLegacyRelationship(raw: Record<string, unknown>): ProviderPharmaRelationship {
  const rawStatus = String(raw.status ?? "active")
  const status: RelationshipStatus = rawStatus === "active" ? "active" : "stopped"
  const stoppedAt = (raw.stoppedAt ?? raw.terminatedAt ?? raw.pausedAt) as string | undefined
  const stoppedReason = (raw.stoppedReason ?? raw.terminatedReason ?? raw.pausedReason) as string | undefined
  const rest = { ...raw }
  delete rest.pausedAt
  delete rest.pausedReason
  delete rest.terminatedAt
  delete rest.terminatedReason
  return {
    ...(rest as unknown as ProviderPharmaRelationship),
    status,
    ...(status === "stopped" && stoppedAt ? { stoppedAt } : {}),
    ...(status === "stopped" && stoppedReason ? { stoppedReason } : {}),
  }
}

function loadState(): CooperationState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return buildSeedState()
    const parsed = JSON.parse(raw) as {
      version?: number
      relationships?: Array<Record<string, unknown>>
      authorizations?: BusinessAuthorization[]
      filings?: FilingRecord[]
    }
    if (!Array.isArray(parsed?.relationships)) return buildSeedState()
    if (parsed.version === 5) {
      return parsed as unknown as CooperationState
    }
    // 兼容迁移 v4 → v5：保留存量数据，增量补入 3 条删除场景演示关系与授权
    if (parsed.version === 4) {
      const existingRelIds = new Set(parsed.relationships.map((r) => String(r.id)))
      const existingAuthIds = new Set((Array.isArray(parsed.authorizations) ? parsed.authorizations : []).map((a) => a.id))
      return {
        version: 5,
        relationships: [
          ...(parsed.relationships as unknown as ProviderPharmaRelationship[]),
          ...DEMO_DELETE_RELATIONSHIPS.filter((r) => !existingRelIds.has(r.id)).map((r) => ({ ...r })),
        ],
        authorizations: [
          ...(Array.isArray(parsed.authorizations) ? parsed.authorizations : []),
          ...DEMO_DELETE_AUTHORIZATIONS.filter((a) => !existingAuthIds.has(a.id)).map((a) => ({ ...a })),
        ],
        filings: Array.isArray(parsed.filings) ? parsed.filings : [],
      }
    }
    // 兼容迁移 v3：按双方最新记录映射 active→active、paused/terminated→stopped；历史已撤销授权不批量恢复
    if (parsed.version === 3) {
      const migratedRels = parsed.relationships.map(migrateLegacyRelationship)
      const existingRelIds = new Set(migratedRels.map((r) => r.id))
      const existingAuthIds = new Set((Array.isArray(parsed.authorizations) ? parsed.authorizations : []).map((a) => a.id))
      return {
        version: 5,
        relationships: [
          ...migratedRels,
          ...DEMO_DELETE_RELATIONSHIPS.filter((r) => !existingRelIds.has(r.id)).map((r) => ({ ...r })),
        ],
        authorizations: [
          ...(Array.isArray(parsed.authorizations) ? parsed.authorizations : []),
          ...DEMO_DELETE_AUTHORIZATIONS.filter((a) => !existingAuthIds.has(a.id)).map((a) => ({ ...a })),
        ],
        filings: Array.isArray(parsed.filings) ? parsed.filings : [],
      }
    }
    return buildSeedState()
  } catch {
    return buildSeedState()
  }
}

function persist(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* 写失败静默降级：仅内存态演示 */
  }
}

function commit(next: Partial<CooperationState>): void {
  state = { ...state, ...next }
  revision += 1
  persist()
  listeners.forEach((cb) => cb())
}

/** 恢复演示数据（合作关系/业务授权页「恢复演示数据（仅演示）」入口） */
export function resetCooperationModel(): void {
  state = buildSeedState()
  revision += 1
  persist()
  listeners.forEach((cb) => cb())
}

export function subscribeCooperation(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function getCooperationSnapshot(): CooperationState {
  return state
}

// 跨标签页同步：另一 tab 的合作暂停/授权撤销写入 localStorage 后，本 tab 重载内存态
// 并通知订阅者（纯前端演示口径；无后端推送）。
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return
    state = loadState()
    revision += 1
    listeners.forEach((cb) => cb())
  })
}

// ─── 只读视图 ────────────────────────────────────────────────────────────────

export function relationshipsOfProvider(providerTenantId: string): ProviderPharmaRelationship[] {
  return state.relationships.filter((r) => r.providerTenantId === providerTenantId)
}

/**
 * 服务商侧按药厂聚合的最新合作关系列表（一家药厂一行，展示当前最新合作周期；
 * 与 latestRelationshipsOfPharma 对称，历史终止周期通过 relationshipHistoryBetween 在详情中查阅）。
 */
export function latestRelationshipsOfProvider(providerTenantId: string): ProviderPharmaRelationship[] {
  const byPharma = new Map<string, ProviderPharmaRelationship>()
  for (const r of state.relationships) {
    if (r.providerTenantId !== providerTenantId) continue
    byPharma.set(r.pharmaTenantId, r)
  }
  return [...byPharma.values()]
}

export function relationshipsOfPharma(pharmaTenantId: string): ProviderPharmaRelationship[] {
  return state.relationships.filter((r) => r.pharmaTenantId === pharmaTenantId)
}

/**
 * 药厂侧按服务商聚合的最新合作关系列表（一家服务商一行，展示当前最新合作周期；
 * 历史终止周期通过 relationshipHistoryBetween 在详情中查阅，不平铺污染主台账）。
 */
export function latestRelationshipsOfPharma(pharmaTenantId: string): ProviderPharmaRelationship[] {
  const byProvider = new Map<string, ProviderPharmaRelationship>()
  for (const r of state.relationships) {
    if (r.pharmaTenantId !== pharmaTenantId) continue
    byProvider.set(r.providerTenantId, r)
  }
  return [...byProvider.values()]
}

/** 某对药厂 × 服务商的全部合作周期记录（倒序：当前最新周期在前，历史终止周期在后） */
export function relationshipHistoryBetween(pharmaTenantId: string, providerTenantId: string): ProviderPharmaRelationship[] {
  return state.relationships
    .filter((r) => r.pharmaTenantId === pharmaTenantId && r.providerTenantId === providerTenantId)
    .slice()
    .reverse()
}

export function relationshipBetween(pharmaTenantId: string, providerTenantId: string): ProviderPharmaRelationship | undefined {
  // 取该方向「最新」一条：终止后重建的历史记录在前（append 顺序），旧 terminated 不应遮蔽新关系
  const of = state.relationships.filter((r) => r.pharmaTenantId === pharmaTenantId && r.providerTenantId === providerTenantId)
  return of[of.length - 1]
}

export function authorizationsOfRelationship(relationshipId: string): BusinessAuthorization[] {
  return state.authorizations.filter((a) => a.relationshipId === relationshipId)
}

/** 关系上某类业务资格是否存在有效授权（按运行时状态判定，排除已撤销/已失效/未开始） */
export function hasActiveAuthorization(relationshipId: string, kind: BusinessAuthKind): BusinessAuthorization | undefined {
  return state.authorizations.find(
    (a) => a.relationshipId === relationshipId && a.kind === kind && businessAuthRuntimeStatus(a) === "active",
  )
}

export function activeAuthSummaryOfRelationship(relationshipId: string): { varieties: string[]; projects: string[]; regions: string[] } {
  const out = { varieties: [] as string[], projects: [] as string[], regions: [] as string[] }
  for (const a of authorizationsOfRelationship(relationshipId)) {
    if (businessAuthRuntimeStatus(a) !== "active") continue
    if (a.kind === "variety") out.varieties.push(...a.items)
    if (a.kind === "project") out.projects.push(...a.items)
    if (a.kind === "region") out.regions.push(...a.items)
  }
  return out
}

/**
 * 品种授权查重（2026-12-01）：同一合作关系下，同一品种的同一规格不得落在两条都覆盖同一区域的现役授权里。
 * - 规格：按 itemSpecs（品规档案 ID）比对；任一侧未指定品规 = 该品种全部品规，必重叠；
 * - 实际覆盖区域：行级区域优先；未指定时回退关系级区域授权（与页面、下游任务口径一致）；
 * - 回退后仍无区域 = 不限，不限的授权与任何区域都算重叠；
 * - 只与未撤销、未失效的品种授权比对（已撤销 / 已失效的不占位，可重新授予）；
 * - excludeAuthId：编辑时排除正在调整的那条本身。
 * 返回按品种归并后的重叠区域与品规（regions 为空 = 不限区域）；空数组 = 无冲突。
 */
export function findVarietyAuthConflicts(
  relationshipId: string,
  items: string[],
  lineRegions: string[] | undefined,
  excludeAuthId?: string,
  itemSpecs?: Record<string, string[]>,
): VarietyAuthConflict[] {
  const fallbackRegions = state.authorizations
    .filter((x) => x.relationshipId === relationshipId && x.kind === "region" && businessAuthRuntimeStatus(x) === "active")
    .flatMap((x) => x.items)
  const incomingItems = new Set(items)
  const incomingRegions = new Set(lineRegions && lineRegions.length > 0 ? lineRegions : fallbackRegions)
  const incomingUnrestricted = incomingRegions.size === 0
  const hit = new Map<string, { regions: Set<string>; unrestricted: boolean; specIds: Set<string> }>()
  for (const a of authorizationsOfRelationship(relationshipId)) {
    if (a.id === excludeAuthId || a.kind !== "variety") continue
    const runtime = businessAuthRuntimeStatus(a)
    if (runtime !== "active" && runtime !== "pending") continue
    const existingRegions = a.lineRegions && a.lineRegions.length > 0 ? a.lineRegions : fallbackRegions
    const existingUnrestricted = existingRegions.length === 0
    for (const item of a.items) {
      if (!incomingItems.has(item)) continue
      // 规格：任一侧未指定品规 = 整品种，必重叠；否则看品规档案 ID 是否有交集，没有就不算冲突
      const existingSpecIds = a.itemSpecs?.[item] ?? []
      const incomingSpecIds = itemSpecs?.[item] ?? []
      const specOverlap =
        existingSpecIds.length === 0 || incomingSpecIds.length === 0 || incomingSpecIds.some((id) => existingSpecIds.includes(id))
      if (!specOverlap) continue
      // 两侧都限定区域 → 取交集；任一侧不限 → 重叠区域取另一侧（都不限则记为「不限」）；没有重叠就不算冲突
      const unrestricted = incomingUnrestricted && existingUnrestricted
      const regions = unrestricted
        ? []
        : incomingUnrestricted
          ? existingRegions
          : existingUnrestricted
            ? [...incomingRegions]
            : existingRegions.filter((r) => incomingRegions.has(r))
      if (!unrestricted && regions.length === 0) continue
      let entry = hit.get(item)
      if (!entry) {
        entry = { regions: new Set<string>(), unrestricted: false, specIds: new Set<string>() }
        hit.set(item, entry)
      }
      if (unrestricted) entry.unrestricted = true
      else regions.forEach((r) => entry.regions.add(r))
      // 重叠的品规：取限定到规格的那一侧（另一侧是整品种时）
      const overlapSpecIds =
        existingSpecIds.length === 0
          ? incomingSpecIds
          : incomingSpecIds.length === 0
            ? existingSpecIds
            : incomingSpecIds.filter((id) => existingSpecIds.includes(id))
      overlapSpecIds.forEach((id) => entry.specIds.add(id))
    }
  }
  return [...hit].map(([item, e]) => ({ item, regions: e.unrestricted ? [] : [...e.regions], specIds: [...e.specIds] }))
}

/** 查重失败的提示文案（登记键口径；页面可改用 conflicts 配统一显示名） */
function varietyAuthConflictError(conflicts: VarietyAuthConflict[]): string {
  const parts = conflicts.map((c) => `「${c.item}」${c.regions.length > 0 ? `在「${c.regions.join("、")}」` : "（不限区域）"}已授权`)
  return `${parts.join("；")}，无需重复授予`
}

export function relationshipStatusLabel(status: RelationshipStatus): string {
  return { active: "合作中", stopped: "已停止" }[status]
}

/**
 * 药厂 × 服务商方向的品种授权衔接判定（准入通过后的闭环检查）：
 * granted = 合作生效且已有有效品种授权（服务商可承接业务）
 * missing = 合作生效但无品种授权（服务商无法进入药厂业务，需在「业务授权」配置）
 */
export function varietyAuthStateOf(pharmaTenantId: string, providerTenantId: string): "granted" | "missing" {
  const rel = relationshipBetween(pharmaTenantId, providerTenantId)
  if (!rel || rel.status !== "active") return "missing"
  return hasActiveAuthorization(rel.id, "variety") ? "granted" : "missing"
}

export function businessAuthKindLabel(kind: BusinessAuthKind): string {
  return { variety: "品种", project: "项目", region: "区域" }[kind]
}

export function businessAuthStatusLabel(status: BusinessAuthStatus): string {
  return { active: "生效", pending: "未开始", revoked: "已撤销", expired: "已失效" }[status]
}

// ─── 派生：员工可进入的药厂（登录门页与工作台唯一数据源） ─────────────────────

function todayIso(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * 员工在【指定服务商租户】内被授予的可处理药厂（P0 口径）。
 * 同一自然人可属于多家服务商：范围只按当前 providerTenantId 计算，绝不跨服务商合并。
 * 进入计算的四重校验（任一不满足即不产生药厂）：
 *   ① TenantMembership 有效（成员身份存在且未冻结）；
 *   ② RoleAssignment 生效（status=active）；
 *   ③ 日期窗口：effectiveFrom <= 今天，effectiveTo 为空或 >= 今天（future 授权不提前生效）；
 *   ④ 授权属于该 providerTenantId（稳定租户边界）。
 * 合作关系与业务授权的有效性在 visiblePharmasForUser 中逐药厂判定。
 */
export function grantedPharmasForUser(
  userId: string,
  providerTenantId: string,
): { pharmaTenantIds: string[]; workGroupNames: string[] } | null {
  const user = allUsers().find((u) => u.id === userId)
  if (!user || user.accountStatus !== "enabled") return null
  const membership = membershipOfUserInTenant(userId, providerTenantId)
  if (!membership || !membershipActive(membership)) return null
  const today = todayIso()
  const pharmaIds = new Set<string>()
  const groups: string[] = []
  let isProviderAdminScope = false
  for (const a of allAssignments()) {
    if (a.userId !== userId) continue
    if (a.tenantId !== providerTenantId) continue
    if (a.status !== "active") continue
    if (a.effectiveFrom > today) continue
    if (a.effectiveTo && a.effectiveTo < today) continue
    if (!groups.includes(a.scopeOrgName)) groups.push(a.scopeOrgName)
    if (a.bizScopeMode === "inherit_org" || a.bizScopeMode === "custom") {
      // 结构化业务范围（2026-11）：药厂集合来自 部门继承 / 个人自定义 的有效条目，
      // 与上游有效授权的逐厂交集在 servingBizScopeOfAssignment 统一完成
      for (const scope of resolveEffectiveBizScopes(a, membership, allOrgs()) ?? []) {
        pharmaIds.add(scope.pharmaTenantId)
      }
      continue
    }
    if (a.pharmaTenantIds) {
      for (const id of a.pharmaTenantIds) pharmaIds.add(id)
    } else {
      // 服务商管理员（PROVIDER 档）：名下药厂 = 本服务商全部有效授权药厂
      const role = [...PRESET_ROLES, ...seedCustomRoles].find((r) => r.id === a.roleId)
      if (role?.defaultScope === "PROVIDER") isProviderAdminScope = true
    }
  }
  if (isProviderAdminScope) {
    // 服务商管理员（PROVIDER 档）：可见本服务商全部合作药厂（含暂停、终止，保障收尾与历史只读查阅）；
    // 可新授给员工的药厂上限仍由 grantablePharmasForProvider 单独严格收口为 active && hasActiveVariety。
    for (const rel of latestRelationshipsOfProvider(providerTenantId)) {
      pharmaIds.add(rel.pharmaTenantId)
    }
  }
  return { pharmaTenantIds: [...pharmaIds], workGroupNames: groups }
}

function filingWarning(userId: string, pharmaTenantId: string): WarningKind | undefined {
  const rec = state.filings.find((f) => f.userId === userId && f.pharmaTenantId === pharmaTenantId)
  if (!rec || rec.status === "approved") return undefined
  if (rec.status === "pending") return "filing_pending"
  if (rec.status === "rejected") return "filing_rejected"
  if (rec.status === "expired") return "filing_expired"
  return "filing_suspended"
}

/**
 * 员工可访问药厂列表（按需选厂卡片与业务页门禁的唯一数据源；不可进入的记录保留展示原因）：
 *   员工被授予 ∧ 合作生效 ∧ 业务授权有效 → 可进入（服务中）
 *   合作已停止 → 允许进入（status=stopped，卡片/业务页标注「已停止合作」；停止发新任务，已发任务继续流转）
 *   无合作关系、合作中但业务授权全部撤销 → 禁用卡（blockedKind）
 *   备案缺失/待审核 → 警告卡（warningKind，可进入但拦学术拜访）
 * 登录解耦（2026-12-01）：本函数不再参与登录校验，只在打开药厂业务页或选厂浮层时按需计算。
 */
export function visiblePharmasForUser(userId: string, providerTenantId: string): ServingPharma[] {
  const user = allUsers().find((u) => u.id === userId)
  if (!user || user.accountStatus !== "enabled") return []
  // 成员身份停用/冻结：不可进入任何药厂（登录链路已拦截，此处兜底）
  const membership = membershipOfUserInTenant(userId, providerTenantId)
  if (!membership || !membershipActive(membership)) return []
  const granted = grantedPharmasForUser(userId, providerTenantId)
  if (!granted) return []
  if (!tenantLoginAllowed(providerTenantId)) return []
  const out: ServingPharma[] = []
  for (const pharmaTenantId of granted.pharmaTenantIds) {
    const rel = relationshipBetween(pharmaTenantId, providerTenantId)
    const name = tenantNameOf(pharmaTenantId)
    const auths = rel ? activeAuthSummaryOfRelationship(rel.id) : null
    const histLines = rel ? historicalVarietyLinesOfPharma(providerTenantId, pharmaTenantId) : []
    const derivedRegions = [...new Set(histLines.flatMap((l) => l.regions))]
    const regionsList = auths && auths.regions.length > 0 ? auths.regions : derivedRegions
    const regions = regionsList.length > 0 ? regionsList.join("、") : undefined
    const varieties = auths ? auths.varieties : []
    const workGroup = granted.workGroupNames[0]
    const base: ServingPharma = {
      id: pharmaTenantId,
      name,
      // 无合作关系 → terminated（禁用卡）；有关系时按下方分支如实回传 active / stopped
      status: rel ? "active" : "terminated",
      ...(workGroup ? { workGroup } : {}),
      ...(regions ? { regions } : {}),
      ...(rel?.lastUsedAt ? { lastUsedAt: rel.lastUsedAt } : {}),
    }
    if (!rel) {
      out.push({ ...base, blockedKind: "cooperation_terminated", pausedReason: "本服务提供方与该药厂尚未建立合作关系" })
      continue
    }
    if (rel.status === "stopped") {
      // 二态收口（2026-12-01 变更单）：停止合作不拦截进入、不做只读归档——不设 blockedKind，
      // enterablePharma 仍为 true；status 如实回传 stopped 供界面标注「已停止合作」（不再伪装成 active）
      const warning = filingWarning(userId, pharmaTenantId)
      out.push({
        ...base,
        status: "stopped",
        ...(rel.stoppedReason ? { pausedReason: rel.stoppedReason } : {}),
        ...(warning ? { warningKind: warning } : {}),
      })
      continue
    }
    // 撤回或未授品种不阻断进入合作药厂；只有合作关系被删除（!rel）后才不可进入
    const warning = filingWarning(userId, pharmaTenantId)
    out.push({ ...base, ...(warning ? { warningKind: warning } : {}) })
  }
  return out
}

/** 软件服务方合作关系监管用：全部关系 + 授权状态展开 */
export function allRelationshipRows(): Array<{
  relationship: ProviderPharmaRelationship
  pharmaName: string
  providerName: string
  varietyItems: string[]
  varietyAuthStatus: BusinessAuthStatus | "none"
}> {
  return state.relationships.map((r) => {
    const varietyAuth = authorizationsOfRelationship(r.id).find((a) => a.kind === "variety")
    return {
      relationship: r,
      pharmaName: tenantNameOf(r.pharmaTenantId),
      providerName: tenantNameOf(r.providerTenantId),
      varietyItems: varietyAuth && varietyAuth.status === "active" ? varietyAuth.items : [],
      varietyAuthStatus: varietyAuth ? varietyAuth.status : "none",
    }
  })
}

// ─── 药厂侧操作（合作关系暂停/恢复/终止；业务授权撤销/重授） ───────────────────

function nowStampLocal(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 品种授权查重命中的明细：品种登记键 × 与既有授权重叠的区域（regions 为空 = 不限区域）× 重叠的品规档案 ID（整品种重叠时也可能为空） */
export interface VarietyAuthConflict {
  item: string
  regions: string[]
  specIds: string[]
}

export interface CoopOpResult {
  ok: boolean
  error?: string
  audits: CooperationCooperationAudit[]
  /** 仅品种授权查重失败时返回：页面可据此用统一显示名拼提示（error 里是登记键原文） */
  conflicts?: VarietyAuthConflict[]
}

/**
 * 停止合作（药厂→服务商）：2026-12-01 二态收口口径。
 * - 仅更新合作状态为 stopped，不再联动撤销品种授权；
 * - 停止后药厂不可再向该服务商发新任务；此前已发出的任务按原流程继续履行。
 */
export function stopRelationship(relationshipId: string, reason: string, actor: string): CoopOpResult {
  const rel = state.relationships.find((r) => r.id === relationshipId)
  if (!rel) return { ok: false, error: "合作关系不存在", audits: [] }
  if (rel.status !== "active") return { ok: false, error: "仅合作中的关系可执行停止合作", audits: [] }
  const stamp = nowStampLocal()
  const trimmed = reason.trim() || "药厂停止合作"
  const log: RelationshipStatusLog = { action: "stopped", at: stamp, actor, reason: trimmed }
  commit({
    relationships: state.relationships.map((r) =>
      r.id === relationshipId
        ? {
            ...r,
            status: "stopped",
            stoppedAt: todayIso(),
            stoppedReason: trimmed,
            lastChangedAt: stamp,
            lastChangedReason: trimmed,
            statusLogs: [log, ...(r.statusLogs ?? [])],
          }
        : r,
    ),
  })
  return {
    ok: true,
    audits: [{ reasonCode: "COOPERATION_STOPPED", target: tenantNameOf(rel.providerTenantId), detail: `说明：${trimmed} · 已停止向该服务提供方发新任务，已发出任务按原流程履行，品种授权独立保留` }],
  }
}

export function resumeRelationship(relationshipId: string, reason: string, actor: string): CoopOpResult {
  const rel = state.relationships.find((r) => r.id === relationshipId)
  if (!rel) return { ok: false, error: "合作关系不存在", audits: [] }
  if (rel.status !== "stopped") return { ok: false, error: "仅已停止的合作可恢复", audits: [] }
  if (!tenantLoginAllowed(rel.providerTenantId)) {
    return { ok: false, error: "对方平台服务已暂停，暂无法恢复合作", audits: [] }
  }
  const stamp = nowStampLocal()
  const trimmed = reason.trim() || "药厂恢复合作"
  const log: RelationshipStatusLog = { action: "resumed", at: stamp, actor, reason: trimmed }
  commit({
    relationships: state.relationships.map((r) =>
      r.id === relationshipId
        ? {
            ...r,
            status: "active",
            stoppedAt: undefined,
            stoppedReason: undefined,
            lastChangedAt: stamp,
            lastChangedReason: trimmed,
            statusLogs: [log, ...(r.statusLogs ?? [])],
          }
        : r,
    ),
  })
  return {
    ok: true,
    audits: [{ reasonCode: "COOPERATION_RESUMED", target: tenantNameOf(rel.providerTenantId), detail: `说明：${trimmed} · 已恢复合作，该服务提供方重新按当前有效品种与区域授权参与发包筛选` }],
  }
}

export interface DeleteRelationshipsResult extends CoopOpResult {
  /** 实际删除的关系 id */
  deleted: string[]
  /** 未删除的关系及原因（不存在） */
  rejected: Array<{ relationshipId: string; error: string }>
}

/**
 * 删除合作关系（2026-12-01 简化规则）：只要本药厂向该服务商发出过任务就不能删——
 * 任务判定在页面侧（cooperationDeleteRules），本函数只负责删除：
 * - 移除关系记录及其上的业务授权，双方合作台账同步移除，不计入已停止合作；
 * - 不触碰任务、准入记录与服务商租户/成员。
 */
export function deleteRelationships(relationshipIds: string[], actor: string): DeleteRelationshipsResult {
  const rejected: DeleteRelationshipsResult["rejected"] = []
  const targets = new Map<string, ProviderPharmaRelationship>()
  for (const id of new Set(relationshipIds)) {
    const rel = state.relationships.find((r) => r.id === id)
    if (!rel) {
      rejected.push({ relationshipId: id, error: "合作关系不存在（可能已被删除）" })
      continue
    }
    targets.set(id, rel)
  }
  const deleted = [...targets.keys()]
  if (deleted.length === 0) {
    return { ok: false, error: "所选合作关系不存在", audits: [], deleted, rejected }
  }
  const stamp = nowStampLocal()
  const deletedIds = new Set(deleted)
  commit({
    relationships: state.relationships.filter((r) => !deletedIds.has(r.id)),
    // 该关系上的业务授权随关系一并移除，不留无主记录
    authorizations: state.authorizations.filter((a) => !deletedIds.has(a.relationshipId)),
  })
  const audits = deleted.map((id) => {
    const rel = targets.get(id)!
    return {
      reasonCode: "COOPERATION_DELETED",
      target: `${tenantNameOf(rel.providerTenantId)} × ${tenantNameOf(rel.pharmaTenantId)}`,
      detail: `删除合作记录（操作者：${actor}）· ${stamp} · 双方合作台账同步移除，不计入已停止合作`
    }
  })
  return { ok: true, audits, deleted, rejected }
}

export function revokeBusinessAuth(authId: string, reason: string, actor: string): CoopOpResult {
  const auth = state.authorizations.find((a) => a.id === authId)
  if (!auth) return { ok: false, error: "授权不存在", audits: [] }
  const runtime = businessAuthRuntimeStatus(auth)
  if (runtime !== "active" && runtime !== "pending") return { ok: false, error: "仅生效中或未开始的授权可撤销", audits: [] }
  if (!reason.trim()) return { ok: false, error: "请填写撤销原因", audits: [] }
  commit({
    authorizations: state.authorizations.map((a) =>
      a.id === authId ? { ...a, status: "revoked", revokedAt: nowStampLocal(), revokedBy: actor, reason: reason.trim() } : a,
    ),
  })
  return {
    ok: true,
    audits: [{ reasonCode: "BUSINESS_AUTH_REVOKED", target: `${businessAuthKindLabel(auth.kind)}：${auth.items.join("、")}`, detail: `原因：${reason.trim()} · 已撤销该项授权，不再用于新任务发包` }],
  }
}

export interface UpdateBusinessAuthInput {
  items: string[]
  /** 每个品种勾选的品规档案 ID；缺省 = 整品种 */
  itemSpecs?: Record<string, string[]>
  /** 新的授权区域（至少一个） */
  lineRegions: string[]
  actor: string
}

/**
 * 调整品种授权（药厂侧「品种授权 · 编辑」）：在原记录上改品种与区域，编号 / 授权人 / 授权时间不变。
 * 2026-12-01 变更单：品种授权独立维护，不再受合作状态「合作中 / 已停止」限制。
 */
export function updateBusinessAuth(authId: string, input: UpdateBusinessAuthInput): CoopOpResult {
  const auth = state.authorizations.find((a) => a.id === authId)
  if (!auth) return { ok: false, error: "授权不存在", audits: [] }
  if (auth.kind !== "variety") return { ok: false, error: "仅品种授权可调整", audits: [] }
  const runtime = businessAuthRuntimeStatus(auth)
  if (runtime !== "active" && runtime !== "pending") return { ok: false, error: "仅生效中或未开始的授权可调整", audits: [] }
  const rel = state.relationships.find((r) => r.id === auth.relationshipId)
  if (input.items.length === 0) return { ok: false, error: "请至少选择一个授权品种", audits: [] }
  if (input.lineRegions.length === 0) return { ok: false, error: "请至少选择一个授权区域", audits: [] }
  const items = [...new Set(input.items)]
  const lineRegions = [...new Set(input.lineRegions)]
  // 查重：改后的品种 × 规格 × 区域不得与本服务商其他现役授权重叠（排除自身）
  const conflicts = findVarietyAuthConflicts(auth.relationshipId, items, lineRegions, authId, input.itemSpecs)
  if (conflicts.length > 0) return { ok: false, error: varietyAuthConflictError(conflicts), audits: [], conflicts }
  commit({
    authorizations: state.authorizations.map((a) =>
      a.id === authId ? { ...a, items, itemSpecs: input.itemSpecs, lineRegions } : a,
    ),
  })
  return {
    ok: true,
    audits: [
      {
        reasonCode: "BUSINESS_AUTH_UPDATED",
        target: `品种：${items.join("、")}`,
        detail: `调整 ${rel ? tenantNameOf(rel.providerTenantId) : ""} 的品种授权 · 品种 ${auth.items.length} → ${items.length} 个 · 区域：${lineRegions.join("、")}`,
      },
    ],
  }
}

export interface GrantBusinessAuthInput {
  relationshipId: string
  kind: BusinessAuthKind
  items: string[]
  /** 每个品种勾选的品规档案 ID（kind=variety 可选）；缺省 = 整品种 */
  itemSpecs?: Record<string, string[]>
  reason: string
  actor: string
  /** 品种授权的行级区域（kind=variety 可选；不选 = 回退关系级区域授权） */
  lineRegions?: string[]
  /** 生效期：起始（缺省=授予当日）与失效（可选；到期自动转「已失效」） */
  effectiveFrom?: string
  effectiveTo?: string
}

/**
 * 准入审核通过 → 创建或激活对应「药厂—服务商」合作关系（2026-09-15 拍板：
 * 只改申请状态不算完成）。规则：
 * - 无合作关系 → 创建生效关系（effectiveFrom=今天，来源=准入审核通过）；
 * - 已暂停 → 激活（恢复），审计注明来源；
 * - 已生效 → 幂等返回（不重复创建）；
 * - 已终止 → 新建一条生效关系（历史终止关系保留供审计）。
 */
export function ensureRelationshipFromAccess(input: {
  pharmaTenantId: string
  providerTenantId: string
  actor: string
}): CoopOpResult & { created?: boolean } {
  if (!tenantLoginAllowed(input.providerTenantId)) {
    return { ok: false, error: "对方平台服务已暂停，暂不可建立或恢复合作", audits: [] }
  }
  const stamp = nowStampLocal()
  const rel = relationshipBetween(input.pharmaTenantId, input.providerTenantId)
  if (!rel) {
    const createdReason = "准入审核通过自动建立合作"
    const created: ProviderPharmaRelationship = {
      id: `rel-access-${Date.now().toString(36)}`,
      pharmaTenantId: input.pharmaTenantId,
      providerTenantId: input.providerTenantId,
      effectiveFrom: todayIso(),
      status: "active",
      source: "access",
      lastChangedAt: stamp,
      lastChangedReason: createdReason,
      statusLogs: [{ action: "created", at: stamp, actor: input.actor, reason: createdReason }],
    }
    commit({ relationships: [...state.relationships, created] })
    return {
      ok: true,
      created: true,
      audits: [{
        reasonCode: "COOPERATION_CREATED_BY_ACCESS",
        target: `${tenantNameOf(input.providerTenantId)} × ${tenantNameOf(input.pharmaTenantId)}`,
        detail: `准入审核通过（操作者：${input.actor}）· 已创建并生效合作关系；药厂可配置品种业务授权`,
      }],
    }
  }
  if (rel.status === "active") {
    return {
      ok: true,
      audits: [{
        reasonCode: "COOPERATION_ALREADY_ACTIVE",
        target: tenantNameOf(rel.providerTenantId),
        detail: "合作关系已生效（幂等，未重复创建）",
      }],
    }
  }
  // stopped：直接恢复合作生效（二态收口，不再重复新建周期）
  const resumedReason = "准入审核通过恢复合作"
  const log: RelationshipStatusLog = { action: "resumed", at: stamp, actor: input.actor, reason: resumedReason }
  commit({
    relationships: state.relationships.map((r) =>
      r.id === rel.id
        ? {
            ...r,
            status: "active" as RelationshipStatus,
            stoppedAt: undefined,
            stoppedReason: undefined,
            lastChangedAt: stamp,
            lastChangedReason: resumedReason,
            statusLogs: [log, ...(r.statusLogs ?? [])],
          }
        : r,
    ),
  })
  return {
    ok: true,
    audits: [{
      reasonCode: "COOPERATION_RESUMED_BY_ACCESS",
      target: tenantNameOf(rel.providerTenantId),
      detail: `准入审核通过（操作者：${input.actor}）· 已恢复合作中，按当前有效授权参与发包筛选`,
    }],
  }
}

/**
 * 药厂线下准入批量导入 → 直接建立合作关系（首次建联）：
 * - 已合作中 → 报错（无需重复导入）；
 * - 已停止 → 报错引导走「恢复合作」（不再新建重复记录）；
 * - 无关系 → 新建生效关系（source=manual，合作生效日=导入当天）。
 */
export function createRelationshipDirect(input: {
  pharmaTenantId: string
  providerTenantId: string
  actor: string
}): CoopOpResult & { created?: boolean } {
  const rel = relationshipBetween(input.pharmaTenantId, input.providerTenantId)
  if (rel?.status === "active") {
    return { ok: false, error: `与「${tenantNameOf(rel.providerTenantId)}」的合作关系已生效，无需重复建立`, audits: [] }
  }
  if (rel?.status === "stopped") {
    return { ok: false, error: `与「${tenantNameOf(rel.providerTenantId)}」的合作已停止，请直接在合作关系台账执行「恢复合作」`, audits: [] }
  }
  const created: ProviderPharmaRelationship = {
    id: `rel-manual-${Date.now().toString(36)}`,
    pharmaTenantId: input.pharmaTenantId,
    providerTenantId: input.providerTenantId,
    effectiveFrom: todayIso(),
    status: "active",
    source: "manual",
  }
  commit({ relationships: [...state.relationships, created] })
  return {
    ok: true,
    created: true,
    audits: [{
      reasonCode: "COOPERATION_CREATED_BY_MANUAL_IMPORT",
      target: `${tenantNameOf(input.providerTenantId)} × ${tenantNameOf(input.pharmaTenantId)}`,
      detail: `线下准入批量导入（操作者：${input.actor}）· 已建立并生效合作关系；药厂可配置品种业务授权`,
    }],
  }
}

/**
 * 外部已准入批量导入：在同一份内存快照上先全量复验、后一次性 commit（整批原子）。
 * - 已合作中 → 报错；已停止 → 报错引导直接点击「恢复合作」。
 */
export function importRelationshipsBatch(input: {
  pharmaTenantId: string
  rows: Array<{ providerTenantId: string }>
  actor: string
  importBatchId: string
  declaration: string
}): CoopOpResult & { created?: ProviderPharmaRelationship[] } {
  if (input.rows.length === 0) return { ok: false, error: "导入名单为空", audits: [] }
  if (!input.declaration.trim()) return { ok: false, error: "缺少导入声明", audits: [] }
  const seen = new Set<string>()
  for (const row of input.rows) {
    const name = tenantNameOf(row.providerTenantId)
    if (seen.has(row.providerTenantId)) {
      return { ok: false, error: `名单内重复：${name}`, audits: [] }
    }
    seen.add(row.providerTenantId)
    if (!tenantLoginAllowed(row.providerTenantId)) {
      return { ok: false, error: `「${name}」对方平台服务已暂停，暂不能建立合作`, audits: [] }
    }
    const rel = relationshipBetween(input.pharmaTenantId, row.providerTenantId)
    if (rel?.status === "active") {
      return { ok: false, error: `与「${name}」的合作关系已生效（${relationshipSourceLabel(rel.source)}），无需重复导入`, audits: [] }
    }
    if (rel?.status === "stopped") {
      return { ok: false, error: `与「${name}」的合作已停止，请直接在合作关系台账执行「恢复合作」而非重复导入`, audits: [] }
    }
  }
  const importedAt = nowStampLocal()
  const createdReason = "外部已准入导入建立合作"
  const created: ProviderPharmaRelationship[] = input.rows.map((row) => ({
    id: `rel-manual-${Date.now().toString(36)}-${Math.floor(Math.random() * 10000)}`,
    pharmaTenantId: input.pharmaTenantId,
    providerTenantId: row.providerTenantId,
    effectiveFrom: todayIso(),
    status: "active" as const,
    source: "manual" as const,
    lastChangedAt: importedAt,
    lastChangedReason: createdReason,
    statusLogs: [{ action: "created", at: importedAt, actor: input.actor, reason: createdReason }],
    importMeta: {
      importBatchId: input.importBatchId,
      importedAt,
      importedBy: input.actor,
      declaration: input.declaration.trim(),
    },
  }))
  commit({ relationships: [...state.relationships, ...created] })
  const audits = created.map((c) => ({
    reasonCode: "COOPERATION_CREATED_BY_MANUAL_IMPORT",
    target: `${tenantNameOf(c.providerTenantId)} × ${tenantNameOf(input.pharmaTenantId)}`,
    detail: `外部已准入导入（批次 ${input.importBatchId} · 操作者：${input.actor}）· 已建立并生效合作关系；品种业务授权另行配置`,
  }))
  return { ok: true, created, audits }
}

/** 授予品种/项目/区域授权（2026-12-01 变更单：与合作状态解耦，已停止期间也可独立维护授权） */
export function grantBusinessAuth(input: GrantBusinessAuthInput): CoopOpResult {
  const rel = state.relationships.find((r) => r.id === input.relationshipId)
  if (!rel) return { ok: false, error: "合作关系不存在", audits: [] }
  if (input.items.length === 0) return { ok: false, error: "请填写授权内容", audits: [] }
  if (!input.reason.trim()) return { ok: false, error: "请填写授予原因", audits: [] }
  const effectiveFrom = input.effectiveFrom?.trim() || todayIso()
  if (input.effectiveTo?.trim() && input.effectiveTo.trim() < effectiveFrom) {
    return { ok: false, error: "失效日期不能早于生效日期", audits: [] }
  }
  // 查重：同一服务商下同一品种的同一规格不得在同一区域重复授权
  if (input.kind === "variety") {
    const conflicts = findVarietyAuthConflicts(input.relationshipId, input.items, input.lineRegions, undefined, input.itemSpecs)
    if (conflicts.length > 0) return { ok: false, error: varietyAuthConflictError(conflicts), audits: [], conflicts }
  }
  const auth: BusinessAuthorization = {
    id: `ba-${Date.now().toString(36)}-${Math.floor(Math.random() * 10000)}`,
    relationshipId: input.relationshipId,
    kind: input.kind,
    items: input.items,
    itemSpecs: input.kind === "variety" ? input.itemSpecs : undefined,
    lineRegions: input.kind === "variety" && input.lineRegions && input.lineRegions.length > 0 ? input.lineRegions : undefined,
    status: "active",
    effectiveFrom,
    effectiveTo: input.effectiveTo?.trim() || undefined,
    grantedBy: input.actor,
    grantedAt: nowStampLocal(),
  }
  commit({ authorizations: [...state.authorizations, auth] })
  return {
    ok: true,
    audits: [{ reasonCode: "BUSINESS_AUTH_GRANTED", target: `${businessAuthKindLabel(input.kind)}：${input.items.join("、")}`, detail: `授予 ${tenantNameOf(rel.providerTenantId)} · 原因：${input.reason.trim()}` }],
  }
}

// ─── 服务商侧「角色与数据范围 · 已授权成员」校验（员工范围不得扩大） ───────────

/**
 * 服务商当前可授予员工的药厂上限：按聚合后的最新合作关系计算，只要存在有效品种授权即可分配
 * （停止合作不阻断服务商内部成员交接旧任务收尾）。
 */
export function grantablePharmasForProvider(providerTenantId: string): string[] {
  return latestRelationshipsOfProvider(providerTenantId)
    .filter((r) => hasActiveAuthorization(r.id, "variety"))
    .map((r) => r.pharmaTenantId)
}

/** 关系状态对员工授权的影响说明（展示在授权页/门页） */
export function assignmentPharmaHealthCheck(assignment: RoleAssignment): { pharmaTenantId: string; problem?: string }[] {
  const root = enterpriseRootOf(allOrgs(), assignment.scopeOrgId)
  const providerTenantId = assignment.tenantId ?? root?.id
  if (!providerTenantId || !assignment.pharmaTenantIds) return []
  const today = todayIso()
  const inWindow = assignment.effectiveFrom <= today && (!assignment.effectiveTo || assignment.effectiveTo >= today)
  return assignment.pharmaTenantIds.map((pharmaTenantId) => {
    if (!inWindow) {
      return {
        pharmaTenantId,
        problem: assignment.effectiveFrom > today ? `未到生效日（${assignment.effectiveFrom} 起）` : "授权已过期",
      }
    }
    const rel = relationshipBetween(pharmaTenantId, providerTenantId)
    if (!rel) return { pharmaTenantId, problem: "尚未建立合作关系" }
    if (!hasActiveAuthorization(rel.id, "variety")) return { pharmaTenantId, problem: "业务授权已撤销" }
    return { pharmaTenantId }
  })
}

/**
 * 服务商「指定范围」业务范围的固定层级：
 *   药厂 → 当前服务商（只读，自动带入）→ 已授权品种
 */
export interface GrantedVarietyLine {
  varietyName: string
  /** 该品种授权行的派生区域（品种行级区域，缺省回退关系级区域授权） */
  regions: string[]
}

/** 某药厂当前有效授权给服务商的品种行（与合作状态解耦，按当前有效品种授权计算） */
export function authorizedVarietyLinesOfPharma(
  providerTenantId: string,
  pharmaTenantId: string,
): GrantedVarietyLine[] {
  const rel = relationshipBetween(pharmaTenantId, providerTenantId)
  if (!rel) return []
  const relRegions = activeAuthSummaryOfRelationship(rel.id).regions
  const out: GrantedVarietyLine[] = []
  for (const auth of authorizationsOfRelationship(rel.id)) {
    if (auth.kind !== "variety" || businessAuthRuntimeStatus(auth) !== "active") continue
    const regions = auth.lineRegions && auth.lineRegions.length > 0 ? auth.lineRegions : relRegions
    for (const varietyName of auth.items) out.push({ varietyName, regions })
  }
  return out
}

/**
 * 某药厂在服务商会话中可查阅的品种行：
 * - 优先取当前有效的品种授权行；
 * - 若合作已停止且旧版历史终止曾导致全部授权被撤销，则回退取该药厂全部历史品种授权行，确保旧任务与明细可查可导。
 */
export function historicalVarietyLinesOfPharma(
  providerTenantId: string,
  pharmaTenantId: string,
): GrantedVarietyLine[] {
  const rel = relationshipBetween(pharmaTenantId, providerTenantId)
  if (!rel) return []
  const activeLines = authorizedVarietyLinesOfPharma(providerTenantId, pharmaTenantId)
  if (activeLines.length > 0 || rel.status === "active") {
    return activeLines
  }
  const collectAll = (r: ProviderPharmaRelationship): GrantedVarietyLine[] => {
    const auths = authorizationsOfRelationship(r.id)
    const relRegions = auths.filter((a) => a.kind === "region").flatMap((a) => a.items)
    const out: GrantedVarietyLine[] = []
    for (const auth of auths) {
      if (auth.kind !== "variety") continue
      const regions = auth.lineRegions && auth.lineRegions.length > 0 ? auth.lineRegions : relRegions
      for (const varietyName of auth.items) out.push({ varietyName, regions })
    }
    return out
  }
  const history = relationshipHistoryBetween(pharmaTenantId, providerTenantId)
  const out: GrantedVarietyLine[] = []
  for (const r of history) {
    out.push(...collectAll(r))
  }
  return out
}

/**
 * 取消勾选某药厂后的品种剪枝（角色授予/调整成员范围共用）：
 * 保留「剩余已选药厂授权品种并集」内 的品种——剔除仅属于被取消药厂的品种，
 * 共有品种与其他药厂品种保留；剩余药厂为空则清空全部品种。
 */
export function pruneVarietiesOnPharmaRemoval(
  providerTenantId: string,
  nextPharmaIds: string[],
  prevVarietyNames: string[],
): string[] {
  if (nextPharmaIds.length === 0) return []
  const remaining = new Set<string>()
  for (const pharmaTenantId of nextPharmaIds) {
    for (const line of authorizedVarietyLinesOfPharma(providerTenantId, pharmaTenantId)) {
      remaining.add(line.varietyName)
    }
  }
  return prevVarietyNames.filter((v) => remaining.has(v))
}

/**
 * 服务商成员数据范围的派生区域（只读展示用）：给定药厂集合（与可选品种集合），
 * 返回品种授权自动派生的区域并集。区域不可由服务商二次勾选。
 */
export function derivedRegionCodesOfScope(
  providerTenantId: string,
  pharmaTenantIds: string[],
  varietyNames?: string[],
): string[] {
  const out = new Set<string>()
  for (const pharmaTenantId of pharmaTenantIds) {
    for (const line of authorizedVarietyLinesOfPharma(providerTenantId, pharmaTenantId)) {
      if (varietyNames && varietyNames.length > 0 && !varietyNames.includes(line.varietyName)) continue
      line.regions.forEach((r) => out.add(r))
    }
  }
  return [...out]
}

/**
 * 服务商成员在当前服务药厂下的可用业务范围（任务/拜访/结算/绩效/导出统一过滤口径）：
 * 当前服务商租户 → 药厂品种授权（有效）→ 成员授权收窄。
 * 收窄口径（2026-11 结构化业务范围）：
 * - bizScopeMode=inherit_org：部门默认承接范围（向上回溯最近配置节点）；
 * - bizScopeMode=custom：个人 药厂×品种×收窄区域；
 * - 两者运行时都与「该药厂有效合作 ∧ 有效品种授权 ∧ 品种授权区域」逐厂实时取交集
 *   （默认拒绝；上游暂停/撤销即刻失效）；
 * - 兼容口径：旧快照授权（无 bizScopeMode）继续按 pharmaTenantIds/varietyNames 收窄。
 * 返回 null 表示该成员在该药厂无可用业务范围。
 */
export function servingBizScopeOfAssignment(
  assignment: RoleAssignment,
  pharmaTenantId: string,
  ctx?: { membership?: TenantMembership },
): { varietyNames: string[]; regions: string[] } | null {
  // PROVIDER 档（服务商管理员）不配置业务范围：与门页 grantedPharmasForUser
  // 同口径——名下药厂 = 本服务商全部有效授权药厂，范围 = 当前药厂的全部有效品种
  // 授权（授权失效时下方 lines 为空自然拒绝）。
  const providerAdminScope =
    (!assignment.pharmaTenantIds || assignment.pharmaTenantIds.length === 0) &&
    assignment.bizScopeMode === undefined &&
    ([...PRESET_ROLES, ...seedCustomRoles].find((r) => r.id === assignment.roleId)?.defaultScope === "PROVIDER")
  const today = todayIso()
  const inWindow = assignment.effectiveFrom <= today && (!assignment.effectiveTo || assignment.effectiveTo >= today)
  if (!inWindow) return null
  if (assignment.bizScopeMode === "inherit_org" || assignment.bizScopeMode === "custom") {
    const scopes = resolveEffectiveBizScopes(assignment, ctx?.membership, allOrgs()) ?? []
    const scope = scopes.find((s) => s.pharmaTenantId === pharmaTenantId)
    if (!scope) return null
    const lines = historicalVarietyLinesOfPharma(assignment.tenantId, pharmaTenantId)
    if (lines.length === 0) return null
    const varietyLimit = scope.varietyNames.length > 0 ? scope.varietyNames : undefined
    let scoped = varietyLimit ? lines.filter((l) => varietyLimit.includes(l.varietyName)) : lines
    if (scoped.length === 0) return null
    // 区域收窄：个人/部门已收窄区域 ∩ 品种授权区域上限（空 = 继承授权全量区域）
    if (scope.regionCodes.length > 0) {
      scoped = scoped
        .map((l) => ({ ...l, regions: l.regions.filter((r) => scope.regionCodes.includes(r)) }))
        .filter((l) => l.regions.length > 0)
    }
    if (scoped.length === 0) return null
    return {
      varietyNames: [...new Set(scoped.map((l) => l.varietyName))],
      regions: [...new Set(scoped.flatMap((l) => l.regions))],
    }
  }
  if (!providerAdminScope) {
    if (!assignment.pharmaTenantIds || assignment.pharmaTenantIds.length === 0) return null
    if (!assignment.pharmaTenantIds.includes(pharmaTenantId)) return null
  }
  const lines = historicalVarietyLinesOfPharma(assignment.tenantId, pharmaTenantId)
  if (lines.length === 0) return null
  const limit = assignment.varietyNames && assignment.varietyNames.length > 0 ? assignment.varietyNames : undefined
  const scoped = limit ? lines.filter((l) => limit.includes(l.varietyName)) : lines
  if (scoped.length === 0) return null
  return {
    varietyNames: [...new Set(scoped.map((l) => l.varietyName))],
    regions: [...new Set(scoped.flatMap((l) => l.regions))],
  }
}

/** 当前会话业务范围（服务商侧业务页统一过滤口径 §8.1） */
export interface ServingBizScope {
  pharmaTenantId: string
  pharmaName: string
  /** 本次会话可处理品种（角色授权收窄后） */
  varietyNames: string[]
  /** 品种授权派生区域（只读） */
  regions: string[]
  /** 当前合作状态：active=合作中 / paused=已暂停（禁新增、放收尾） / terminated=已终止（纯只读归档） */
  cooperationStatus: RelationshipStatus
  /** 暂停或终止对外说明原因（顶部横幅展示用） */
  cooperationReason?: string
}

/**
 * 服务商成员在当前会话服务药厂下的业务范围：
 * 当前服务商租户 → 当前成员 → 当前有效角色（effectiveAssignmentIds）→
 * 当前会话服务药厂 → 已授权（或暂停/终止历史）品种 → 品种授权派生区域。
 * 非服务商身份或未选药厂返回 null（页面不过滤）。
 */
export function servingScopeOfPrincipal(
  principal: TenantPrincipal,
  assignments: RoleAssignment[],
): ServingBizScope | null {
  if (principal.tenantKind !== "provider" || !principal.currentPharmaTenantId) return null
  const rel = relationshipBetween(principal.currentPharmaTenantId, principal.tenantId)
  if (!rel) return null
  // 部门业务范围 / 调岗对已登录会话即时生效：成员身份与组织树实时读取
  const membership = membershipOfUserInTenant(principal.userId, principal.tenantId)
  const varieties = new Set<string>()
  const regions = new Set<string>()
  for (const id of principal.effectiveAssignmentIds) {
    const assignment = assignments.find((a) => a.id === id)
    if (!assignment) continue
    const scope = servingBizScopeOfAssignment(assignment, principal.currentPharmaTenantId, { membership })
    if (!scope) continue
    scope.varietyNames.forEach((v) => varieties.add(v))
    scope.regions.forEach((r) => regions.add(r))
  }
  if (varieties.size === 0) return null
  return {
    pharmaTenantId: principal.currentPharmaTenantId,
    pharmaName: principal.currentPharmaName ?? tenantNameOf(principal.currentPharmaTenantId),
    varietyNames: [...varieties],
    regions: [...regions],
    cooperationStatus: rel.status,
    cooperationReason: rel.status === "stopped" ? rel.stoppedReason : undefined,
  }
}

// ─── BizScopeEditor 公共校验与联动清洗（组织部门 / 成员授权 / 新建成员三处复用） ──

/**
 * 取消/勾选某药厂后的联动清洗（红线条 7）：
 * - 取消勾选：彻底清除该药厂下已选品种与区域（绝不残留半截配置）；
 * - 勾选：新增一条显式「全部」条目——勾选本身即显式选择全部已授权品种×全部授权区域
 *   （2026-11 拍板：「全部」必须显式选择，不得依赖空数组隐式语义）。
 */
export function cleanBizScopesOnPharmaToggle(
  prevScopes: BizScopeItem[],
  pharmaId: string,
  checked: boolean,
  _providerTenantId: string,
): BizScopeItem[] {
  if (checked) {
    if (prevScopes.some((s) => s.pharmaTenantId === pharmaId)) return prevScopes
    return [...prevScopes, { pharmaTenantId: pharmaId, varietyNames: [], regionCodes: [], varietyMode: 'all', regionMode: 'all' }]
  }
  return prevScopes.filter((s) => s.pharmaTenantId !== pharmaId)
}

/**
 * 结构化业务范围提交校验：逐条核对 药厂可授权 ∧ 品种在授权内 ∧ 区域不超品种授权上限
 * （只收窄、不扩大）。返回错误清单；空数组 = 校验通过。
 *
 * 2026-11 拍板（§4 空选语义）：「指定」模式下取消最后一项后保持空选、提示至少选一项，
 * 不能保存——pick 口径 + 空清单直接判错；「全部」口径继续受上游实时交集约束。
 */
export function validateBizScopes(scopes: BizScopeItem[], providerTenantId: string): string[] {
  const errors: string[] = []
  const grantable = new Set(grantablePharmasForProvider(providerTenantId))
  for (const scope of scopes) {
    const pharmaName = tenantNameOf(scope.pharmaTenantId)
    if (!grantable.has(scope.pharmaTenantId)) {
      errors.push(`「${pharmaName}」当前合作未生效或品种授权已失效，不可配置承接范围`)
      continue
    }
    const lines = authorizedVarietyLinesOfPharma(providerTenantId, scope.pharmaTenantId)
    if (lines.length === 0) {
      errors.push(`「${pharmaName}」无有效品种授权，不可配置承接范围`)
      continue
    }
    if (bizScopeModeOf(scope.varietyNames, scope.varietyMode) === 'pick' && scope.varietyNames.length === 0) {
      errors.push(`「${pharmaName}」指定品种模式至少选择一个品种；若为全部品种请切换为「全部已授权品种」，或移除该药厂`)
    }
    if (bizScopeModeOf(scope.regionCodes, scope.regionMode) === 'pick' && scope.regionCodes.length === 0) {
      errors.push(`「${pharmaName}」指定区域模式至少选择一个区域；若不限区域请切换为「全部授权区域」`)
    }
    const allVarieties = [...new Set(lines.map((l) => l.varietyName))]
    const bad = scope.varietyNames.filter((v) => !allVarieties.includes(v))
    if (bad.length > 0) errors.push(`「${pharmaName}」品种 ${bad.join("、")} 不在该药厂授权范围内`)
    for (const line of lines) {
      if (scope.varietyNames.length > 0 && !scope.varietyNames.includes(line.varietyName)) continue
      const overRegion = scope.regionCodes.filter((r) => !line.regions.includes(r))
      if (overRegion.length > 0) {
        errors.push(`「${pharmaName} · ${line.varietyName}」区域 ${overRegion.join("、")} 超出药厂授权上限（${line.regions.join("、")}），只能收窄不可扩大`)
      }
    }
  }
  return errors
}

/**
 * 结构化业务范围 → 兼容回填字段（pharmaTenantIds / varietyNames / regionCodes）：
 * 供既有门页与业务页（读旧字段）平滑读取派生区域。
 */
export function derivedRegionCodesOfBizScopes(scopes: BizScopeItem[], providerTenantId: string): string[] {
  const out = new Set<string>()
  for (const scope of scopes) {
    for (const line of authorizedVarietyLinesOfPharma(providerTenantId, scope.pharmaTenantId)) {
      if (scope.varietyNames.length > 0 && !scope.varietyNames.includes(line.varietyName)) continue
      if (scope.regionCodes.length > 0) {
        scope.regionCodes.forEach((r) => out.add(r))
      } else {
        line.regions.forEach((r) => out.add(r))
      }
    }
  }
  return [...out]
}

/** 区域名归一化（去掉省市后缀），用于任务/拜访区域与服务范围的宽松匹配 */
export function normalizeRegionName(name: string): string {
  return name.replace(/(省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/g, "")
}

/**
 * 品种名归一化：业务数据常用商品名（如「阿托伐他汀钙片(20mg)」），授权登记用
 * 通用名（「阿托伐他汀钙片」）。过滤时按通用名口径宽松匹配（去掉规格后缀）。
 */
export function normalizeVarietyName(name: string): string {
  return name.replace(/[(（][^)）]*[)）]/g, "").trim()
}

/** 业务记录品种是否落在会话已授权品种范围内（通用名口径） */
export function varietyInScope(varietyName: string, scopeVarietyNames: string[]): boolean {
  if (scopeVarietyNames.length === 0) return true
  const normalized = normalizeVarietyName(varietyName)
  return scopeVarietyNames.some((v) => normalizeVarietyName(v) === normalized)
}

// ─── 统一业务授权读取与发包闸门复核（2026-12-01 二态收口） ───────────────────

/** 有效品种授权行（药厂 × 服务商 × 品种 × 区域），仅包含合作中关系 */
export interface EffectiveProviderAuthRow {
  id: string
  pharmaTenantId: string
  providerTenantId: string
  /** 服务商企业名（与任务/预算数据中的 provider 名称一致） */
  provider: string
  varietyNames: string[]
  /** 品种行区域；缺省回退该关系的区域授权 */
  regions: string[]
}

/**
 * 唯一发包筛选数据源：仅返回状态为「合作中（active）」且品种授权有效的行。
 * 传入 pharmaTenantId 时严格按该药厂隔离（甲药厂停止合作不影响乙药厂发包）。
 */
export function effectiveProviderAuthRows(pharmaTenantId?: string): EffectiveProviderAuthRow[] {
  const rows: EffectiveProviderAuthRow[] = []
  const rels = pharmaTenantId
    ? latestRelationshipsOfPharma(pharmaTenantId)
    : (() => {
        const byPair = new Map<string, ProviderPharmaRelationship>()
        for (const r of state.relationships) {
          byPair.set(`${r.pharmaTenantId}:${r.providerTenantId}`, r)
        }
        return [...byPair.values()]
      })()
  for (const rel of rels) {
    if (rel.status !== "active") continue
    const provider = tenantNameOf(rel.providerTenantId)
    const relRegions = activeAuthSummaryOfRelationship(rel.id).regions
    for (const auth of authorizationsOfRelationship(rel.id)) {
      if (auth.kind !== "variety" || businessAuthRuntimeStatus(auth) !== "active") continue
      rows.push({
        id: auth.id,
        pharmaTenantId: rel.pharmaTenantId,
        providerTenantId: rel.providerTenantId,
        provider,
        varietyNames: [...auth.items],
        regions: auth.lineRegions && auth.lineRegions.length > 0 ? [...auth.lineRegions] : relRegions,
      })
    }
  }
  return rows
}

/**
 * 发包提交二次实时复核（变更单 §二）：
 * 根据发包药厂（名称或租户 ID）与目标服务商（名称或租户 ID）实时核对最新合作状态。
 * - 合作中 → 允许发出新任务；
 * - 已停止 / 无合作 → 禁止发出，统一返回标准错误提示。
 */
export function checkProviderDispatchable(
  pharmaKey: string,
  providerKey: string,
): { ok: boolean; status?: RelationshipStatus; providerTenantId?: string; error?: string } {
  const tenants = allTenants()
  const pharma = tenants.find((t) => t.kind === "pharma" && (t.id === pharmaKey || t.name === pharmaKey))
  const provider = tenants.find((t) => t.kind === "provider" && (t.id === providerKey || t.name === providerKey))
  if (!pharma || !provider) {
    return { ok: false, error: "与该服务提供方的合作已停止，请重新选择服务提供方" }
  }
  const rel = relationshipBetween(pharma.id, provider.id)
  if (!rel || rel.status !== "active") {
    return {
      ok: false,
      status: rel?.status,
      providerTenantId: provider.id,
      error: "与该服务提供方的合作已停止，请重新选择服务提供方",
    }
  }
  return { ok: true, status: "active", providerTenantId: provider.id }
}
