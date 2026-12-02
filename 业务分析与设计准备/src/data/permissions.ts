/**
 * 角色权限管理 — 单一事实源
 * 管理员只面对页面名称、按钮名称、数据范围和字段展示方式，不接触内部编码。
 *
 * 多租户权限域（2026-09 重构 · 2026-09-15 收敛版）：
 * - AccessRealm 区分「系统权限域（软件服务方）」与「租户权限域」：软件服务方仅保留
 *   「贝医系统管理员」一个预置角色（租户开通、菜单管理、合作关系监管与系统审计），
 *   不进入任何租户内部配置；租户角色（TENANT_ROLES）只在药厂/服务商企业工作空间内生效。
 * - 角色只定义能力（页面/操作/字段 + 范围策略）；员工实际的角色授予、生效期
 *   与数据范围（含服务商成员可处理药厂/品种）统一在「角色与数据范围」页的
 *   「已授权成员」页签完成（UserRoleAssignment 为唯一数据源）。
 * - 租户侧授权一律携带 tenantId（稳定租户边界），不再由组织树反推。
 */

import type { Role } from "../types"
import { REGION_OPTIONS } from "../constants"

/** 权限域：系统管理后台（软件服务方） 或 租户企业（药厂/服务商） */
export type AccessRealm = "PLATFORM" | "TENANT"
/** 租户企业类型（软件服务方不算一种企业租户） */
export type TenantKind = "pharma" | "provider"

/**
 * 租户角色的数据范围档位（软件服务方侧不使用本枚举，系统职责范围见 PlatformRoleBinding.dutyScope）。
 * 2026-11 企业管理重构拍板：彻底删除「本工作组 GROUP」与退役的「MOBILE」档——
 * 药厂可用 PHARMA/DEPT_AND_CHILD/DEPT/SELF/CUSTOM；服务商可用 PROVIDER/DEPT_AND_CHILD/DEPT/SELF/CUSTOM。
 */
export type ScopeType =
  | "PHARMA"
  | "PROVIDER"
  | "DEPT"
  | "DEPT_AND_CHILD"
  | "SELF"
  | "CUSTOM"
export type SysRoleKind = "preset" | "custom"
export type SysRoleStatus = "enabled" | "disabled" | "draft"
export type FieldPolicyKind = "visible" | "mask" | "hidden"
/**
 * GrantStatus 保留 "pending_review" 仅为历史持久化数据的读取兼容（2026-11 拍板
 * 彻底移除无审批入口的「高危待复核」死锁态）：全链路不再产生该状态赋值，
 * 授权提交后直接 active 并记高危审计日志。
 */
export type GrantStatus = "active" | "expired" | "revoked" | "pending_review"
/** 结合起止日期计算出的运行时授权展示状态（统一列表展示、登录与权限判断口径） */
export type ResolvedGrantStatus = "active" | "pending" | "expired" | "revoked"
export type PageAction = "view" | "create" | "edit" | "delete" | "submit" | "approve" | "export"
export type AuditDecision = "允许" | "拒绝"

export const PAGE_ACTION_META: {
  key: PageAction
  label: string
  risk?: boolean
}[] = [
  { key: "view", label: "查看页面" },
  { key: "create", label: "新建" },
  { key: "edit", label: "编辑" },
  { key: "delete", label: "删除", risk: true },
  { key: "submit", label: "提交/发起" },
  { key: "approve", label: "审核/确认", risk: true },
  { key: "export", label: "导出", risk: true },
]

/**
 * 页面级业务化动作名（2026-11 拍板）：权限矩阵不再展示模糊的通用动词，
 * 每个页面的动作展示贴合业务的名称（底层 action key 不变，仅展示层覆盖）。
 */
const PAGE_ACTION_LABEL_OVERRIDES: Record<string, Partial<Record<PageAction, string>>> = {
  "task-dispatch": { create: "新建任务", edit: "编辑/拆解", submit: "下派/提交", export: "导出" },
  "user-manage": { create: "新建成员", edit: "编辑/调岗/启停", delete: "办理离职" },
  "org-structure": { create: "新建部门", edit: "编辑/负责人/业务范围", delete: "停用/删除部门" },
  roles: { create: "新建/复制角色", edit: "编辑权限与范围", delete: "删除角色", export: "导出权限矩阵" },
  "role-preview": { view: "预览权效" },
  "budget-plan": { create: "新建预算", edit: "调整预算", export: "导出预算" },
  "visit-audit-hospital": { approve: "审核通过与驳回", export: "批量导出" },
  "visit-audit-commercial": { approve: "审核通过与驳回", export: "批量导出" },
  "visit-audit-pharmacy": { approve: "审核通过与驳回", export: "批量导出" },
  "rep-filing": { create: "登记备案", edit: "同步备案状态", export: "导出台账" },
  "vendor-access": { create: "发起准入任务", edit: "审核/续期", submit: "提交准入材料", approve: "准入审核" },
  "variety-auth": { create: "授予品种", edit: "调整授权", delete: "撤销授权", approve: "授权确认" },
  "pharma-cooperation": { edit: "暂停/恢复/终止合作", approve: "导入合作确认" },
  "contract-management": { create: "上传归档", delete: "删除归档" },
  "provider-partners": { view: "查看授权" },
  varieties: { create: "品种建档", edit: "品种维护" },
  doctors: { export: "导出档案" },
  "questionnaire-config": { create: "新建问卷", edit: "题目版本替换/启停" },
  "price-config": { edit: "维护价目矩阵" },
  "execution-chain": { edit: "切换执行链路" },
  "business-switch": { edit: "维护合规规则" },
  "performance-team": { submit: "打绩效", export: "导出" },
  "performance-specialist": { submit: "打绩效", export: "下载结算单" },
  "performance-settings": { edit: "维护评级与系数" },
  "biz-detail-export": { create: "生成报告", export: "导出 PDF" },
  "talk-script-variety": { create: "新增话术", edit: "编辑/启停", delete: "删除", export: "CSV 导入导出" },
  "scenario-center": { create: "新建场景", edit: "搭建配置" },
  "audit-log": { view: "查看审计" },
  "vendor-access-records": { view: "查看记录" },
  "hospital-visits": { approve: "初审", export: "导出" },
  dashboard: { view: "进入工作台" },
  "baiyee-ai": { submit: "智能查询" },
}

export const SCOPE_OPTIONS: { value: ScopeType; label: string; hint: string }[] =
  [
    { value: "PHARMA", label: "本药厂全部", hint: "本药厂全部业务数据（授权挂企业根）" },
    {
      value: "PROVIDER",
      label: "本服务提供方全部",
      hint: "本服务提供方承接范围内的全部数据",
    },
    {
      value: "DEPT",
      label: "仅本部门",
      hint: "动态跟随成员当前所属部门（主+兼职），调岗自动切换，不含下级",
    },
    {
      value: "DEPT_AND_CHILD",
      label: "本部门及以下",
      hint: "动态跟随成员当前所属部门及全部下级部门，调岗自动切换",
    },
    { value: "SELF", label: "仅本人", hint: "仅本人创建/负责的业务数据" },
    {
      value: "CUSTOM",
      label: "指定部门范围",
      hint: "角色预选固定部门，或由成员授权时按人指定例外部门（extraOrgIds）",
    },
  ]

export function scopeLabel(scope: ScopeType): string {
  return SCOPE_OPTIONS.find((s) => s.value === scope)?.label ?? scope
}

/**
 * 按租户类型收敛的范围档位（角色编辑与授权页统一调用）：
 * 药厂不含 PROVIDER、服务商不含 PHARMA；两类都绝不再有「本工作组」。
 */
export function scopeOptionsForTenantKind(kind: TenantKind): typeof SCOPE_OPTIONS {
  return SCOPE_OPTIONS.filter((o) =>
    kind === "pharma" ? o.value !== "PROVIDER" : o.value !== "PHARMA",
  )
}

export interface PageActionDef {
  key: PageAction
  label: string
  code: string
  risk?: boolean
}

export interface ResourcePage {
  id: string
  module: string
  name: string
  description: string
  actions: PageActionDef[]
  /** 权限域过滤：缺省=两域通用（如工作台）。菜单与路由拦截统一按此判断，不再依赖旧视角名称。 */
  realms?: AccessRealm[]
  /** 租户类型过滤：仅 realm 含 TENANT 时生效，缺省=药厂/服务商皆可见 */
  tenantTypes?: TenantKind[]
}

export interface SensitiveField {
  key: string
  name: string
  module: string
  description: string
  maskExample: string
}

/**
 * 角色的组织数据范围（2026-09-16 拍板·方案B）：角色只承载组织范围；
 * 业务范围（药厂/品种/派生区域）是成员授权（RoleAssignment）的一部分，
 * 在各角色「已授权成员」页签按人授予——不在角色上配置。
 * pharmaIds/varietyIds 等遗留字段仅为兼容历史种子数据保留，不再被任何
 * 页面编辑或运行时读取。
 */
export interface CustomScope {
  orgIds: string[]
  pharmaIds: string[]
  providerIds: string[]
  groupIds: string[]
  deptIds: string[]
  varietyIds: string[]
  regionCodes: string[]
}

export interface SysRole {
  id: string
  name: string
  description: string
  kind: SysRoleKind
  status: SysRoleStatus
  /** 角色所属权限域：系统角色与租户角色永不混列 */
  realm: AccessRealm
  /**
   * 自定义角色的所属租户（租户隔离）：缺省 = 预置角色（可按租户类型复用，
   * 所有租户可见）；自定义角色只在所属租户内可见、可授予、可编辑。
   */
  tenantId?: string
  /** 仅 TENANT 角色：可授予的租户类型（缺省=两类皆可） */
  appliesTo?: TenantKind[]
  defaultScope: ScopeType
  customScope: CustomScope
  version: number
  updatedBy: string
  updatedAt: string
  /** 页面 id → 已授权动作。未出现的页面视为无权限。 */
  pagePerms: Record<string, PageAction[]>
  fieldPolicies: Record<string, FieldPolicyKind>
}

/** User：自然人（手机号=登录身份）。同一个自然人可在多个企业持有不同的 TenantMembership。 */
export interface PermUser {
  id: string
  name: string
  account: string
  phone: string
  email: string
  /** 用户当前所属组织/部门（人员归属，调岗会变化） */
  orgId: string
  orgName: string
  accountStatus: "enabled" | "disabled"
  createdAt?: string
  lastLoginAt?: string
}

/**
 * BizScopeItem：服务商结构化业务范围条目（药厂 × 品种 × 收窄区域）。
 * 解决同名品种串药厂 & 区域只能继承不能收窄两个 P1 缺陷：
 * - varietyNames 空 = 该药厂全部已授权品种；
 * - regionCodes 空 = 继承所选品种的全部授权区域；非空 = 在药厂授权区域上限内收窄（绝不可超出）；
 * - 运行时永远与「药厂有效合作 ∧ 有效品种授权 ∧ 授权区域」实时取交集（默认拒绝）。
 *
 * 2026-11 拍板（§4 空选语义）：「全部」与「指定」必须显式区分，空选不得自动变全选——
 * - varietyMode/regionMode 为该条目的显式口径：'all'=全部已授权（显式选择），
 *   'pick'=指定清单；指定清单取消最后一项时保持空选并提示，校验拒绝保存；
 * - 缺省（旧数据）按数组推断：非空=pick，空=all（旧空数组原意即「全部」，展示口径
 *   明确标注「全部已授权」，运行时继续受上游约束）。
 */
export interface BizScopeItem {
  pharmaTenantId: string
  varietyNames: string[]
  regionCodes: string[]
  varietyMode?: "all" | "pick"
  regionMode?: "all" | "pick"
}

/** BizScopeItem 口径推断：显式声明优先，旧数据按数组内容回推（空=全部）。 */
export function bizScopeModeOf(
  names: string[],
  mode: BizScopeItem["varietyMode"] | BizScopeItem["regionMode"] | undefined,
): "all" | "pick" {
  if (mode) return mode
  return names.length > 0 ? "pick" : "all"
}

/**
 * OrgUnit：组织节点。2026-11 企业管理重构：type 移除 'group'——药厂与服务商
 * 统一采用多级部门树（department）+ 部门负责人（managerUserId）模型，
 * 服务商根节点下可直接建部门（取消「只能平铺工作组」限制）。
 */
export interface PermOrg {
  id: string
  name: string
  type: "platform" | "pharma" | "provider" | "department"
  parentId?: string
  /** 部门类型标签（选填）：药厂如 事业部/大区/办事处/职能部；服务商如 职能部/大区/推广团队 */
  deptTag?: string
  /** 部门负责人（须为本租户在职/正常成员；企业根节点可空） */
  managerUserId?: string
  /** 节点状态：支持停用归档（默认 active）；停用节点在组织树默认隐藏 */
  status?: "active" | "disabled"
  /** 仅服务商部门可选：该部门默认承接的业务范围（成员授权选「继承部门」时使用） */
  bizScope?: BizScopeItem[]
}

/** 企业成员状态：本租户级，绝不连坐自然人在其他企业的身份。
 * left（离职）与 removed（移除）同为终止态：历史数据与审计保留、不再占有效名额，
 * 均可通过重新加入恢复；frozen（冻结/停用）可随时解冻恢复。
 */
export type MembershipStatus = "active" | "frozen" | "pending_activation" | "removed" | "left"

/**
 * TenantMembership：用户加入某租户企业后形成的企业成员身份。
 * 登录身份 = 自然人 × 成员身份 × 生效授权角色；不通过组织名/角色名反推租户。
 * 企业管理「用户管理」管理的就是本实体——调岗/冻结/离职只改它，绝不碰 PermUser.accountStatus。
 */
export interface TenantMembership {
  id: string
  userId: string
  /** 租户企业根 orgId（药厂或服务商） */
  tenantId: string
  tenantName: string
  /** 成员在该租户内的主属组织节点（部门/企业根） */
  orgUnitId: string
  /** 兼职/协管部门节点列表（动态组织范围与业务范围继承同样覆盖兼职部门） */
  secondaryOrgUnitIds?: string[]
  /** 岗位（纯展示，不参与权限判定；权限只来自角色授权） */
  jobTitle?: string
  /** 本企业工号（选填，搜索与展示用） */
  employeeNo?: string
  /**
   * 负责区域（2026-10-27 方向修订：区域按成员配置，与部门无关）：
   * 省级短名（constants.PROVINCES 词表）多项，或单独一项「全国」。
   * - 决定该成员在药厂侧能看哪些区域的业务数据（usePharmaRegionScope）；
   * - 在用户详情「编辑负责区域」维护；调岗不改变本字段；
   * - 未配置/空 = 看不到区域受控的业务数据（默认拒绝），但角色不受影响；
   * - 仅药厂租户成员使用；服务商成员区域由品种授权派生，不带本字段；
   * - 预置「企业管理员」固定全国，是唯一不受本字段约束的例外。
   */
  responsibleRegions?: string[]
  /**
   * removed（2026-09-18 成员生命周期补全）：企业移除该成员（离职等）——
   * 终止的是「本企业的成员身份」，自然人账号与其他企业身份不受影响；
   * 历史授权保留占位记录，可重新加入（rejoin 恢复 active）。
   */
  status: MembershipStatus
  joinedAt: string
  /** 移除留痕（status=removed 时有值；重新加入后保留供追溯） */
  removedAt?: string
  removedBy?: string
  /** 移除原因分类：离职 / 误建 / 其他（+ 自由文本说明） */
  removedKind?: string
  removedNote?: string
  /** 最近一次移除→重新加入的恢复时间（重新加入后有值） */
  rejoinedAt?: string
  /**
   * 首次激活时间（2026-11-25 拍板）：pending_activation → active 时记录，
   * via = 本人首登短信验证码激活 / 管理员修正手机号同步激活
   */
  activatedAt?: string
  activatedVia?: "sms_login" | "admin_edit"
}

/**
 * PlatformRoleBinding：软件服务方账号 ↔ 系统角色的授予记录（系统权限域内，独立于租户授权）。
 * dutyScope 用职责摘要表达管理边界（如「全部租户的开通与企业码管理」），不再写「某企业（全部租户）」。
 */
export interface PlatformRoleBinding {
  id: string
  userId: string
  platformRoleId: string
  dutyScope: string
  effectiveFrom: string
  effectiveTo?: string
  grantedBy: string
  grantedAt: string
  status: GrantStatus
  reason?: string
  revokedBy?: string
  revokedAt?: string
}

/**
 * UserRoleAssignment（RoleAssignment）：租户企业内，成员获得某角色及其数据范围的记录。
 * - tenantId 为稳定租户边界（不随组织树变化）；
 * - scopeMode=dynamic 时组织范围动态跟随成员当前所属部门（调岗自动重锚定，
 *   scopeOrgId 仅作运行时快照缓存）；scopeMode=custom 为例外指定组织范围；
 * - extraOrgIds 是成员例外跨部门管辖节点（区域总监同时分管多个平行大区，
 *   不再逼用户为跨区经理新建碎片化角色）；
 * - pharmaVarietyScope（药厂）为管辖品种白名单（空=全部品种）；
 * - bizScopeMode/bizScopes（服务商）为「继承部门业务范围 / 个人自定义收窄」二级继承；
 *   兼容回填 pharmaTenantIds / varietyNames / regionCodes 供现有门页与业务页平滑读取。
 */
export interface RoleAssignment {
  id: string
  /** 稳定租户边界：授权生效所属租户企业根 id */
  tenantId: string
  userId: string
  roleId: string
  /** 权限覆盖根节点（组织数据权限计算用）；scopeMode=dynamic 时调岗自动重锚定 */
  scopeOrgId: string
  scopeOrgName: string
  scope: ScopeType
  /** dynamic=动态跟随成员当前部门（调岗自动切换）；custom=例外指定组织范围；缺省=按旧快照口径 */
  scopeMode?: "dynamic" | "custom"
  /** 例外跨部门管辖节点列表（scopeMode=custom 或动态档的例外扩展） */
  extraOrgIds?: string[]
  /** 【药厂】管辖品种/产品线白名单（空/缺省=全部品种） */
  pharmaVarietyScope?: string[]
  /** 【服务商】业务范围模式：inherit_org=继承所属部门；custom=个人自定义收窄；缺省=旧快照口径 */
  bizScopeMode?: "inherit_org" | "custom"
  /** 【服务商 custom】个人级 药厂 × 品种 × 收窄区域（运行时与上游有效授权取交集） */
  bizScopes?: BizScopeItem[]
  /** 服务商员工可访问的合作药厂（药厂租户 id 集合；缺省=不适用；兼容回填字段） */
  pharmaTenantIds?: string[]
  /** 服务商员工可处理的品种（在药厂已授权给本服务商的品种内收窄；缺省=全部已授权品种；兼容回填字段） */
  varietyNames?: string[]
  /** 区域数据范围（由品种授权派生的只读展示，不作为配置入口；兼容回填字段） */
  regionCodes?: string[]
  /** 项目数据范围（展示与提示用） */
  projectNames?: string[]
  effectiveFrom: string
  effectiveTo?: string
  grantedBy: string
  grantedAt: string
  status: GrantStatus
  reason?: string
  revokedBy?: string
  revokedAt?: string
}

export interface RoleChangeLog {
  id: string
  roleId: string
  time: string
  actor: string
  action: string
  summary: string
  beforeSummary?: string
  afterSummary?: string
  version: number
}

export interface PermAuditEvent {
  id: string
  time: string
  actor: string
  actorRole: string
  org: string
  target: string
  roleName?: string
  module: string
  action: string
  resource: string
  decision: AuditDecision
  reason: string
  beforeSummary?: string
  afterSummary?: string
  requestId: string
  ip: string
  result: "成功" | "失败"
}

function acts(pageId: string, keys: PageAction[]): PageActionDef[] {
  const overrides = PAGE_ACTION_LABEL_OVERRIDES[pageId] ?? {}
  return keys.map((key) => {
    const meta = PAGE_ACTION_META.find((m) => m.key === key)!
    const risk =
      meta.risk ||
      (pageId === "roles" && (key === "create" || key === "edit")) ||
      key === "approve"
    return {
      key,
      label: overrides[key] ?? meta.label,
      code: `${pageId}.${key}`,
      risk: Boolean(risk || meta.risk),
    }
  })
}

export const RESOURCE_PAGES: ResourcePage[] = [
  {
    id: "dashboard",
    module: "工作台",
    name: "工作台",
    description: "进入角色首页与待办总览",
    actions: acts("dashboard", ["view"]),
  },
  {
    id: "budget-plan",
    module: "业务管理",
    name: "预算计划",
    description: "查看与维护企业计划预算",
    actions: acts("budget-plan", ["view", "create", "edit", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "task-dispatch",
    module: "业务管理",
    name: "任务执行",
    description: "任务创建、拆解、填报与进度",
    actions: acts("task-dispatch", [
      "view",
      "create",
      "edit",
      "submit",
      "export",
    ]),
  },
  {
    id: "hospital-visits",
    module: "业务管理",
    name: "医院拜访",
    description: "医院拜访记录填报、审核与查看（备案异常时学术拜访类动作被阻断）",
    actions: acts("hospital-visits", ["view", "approve", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "visit-audit-hospital",
    module: "业务数据管理",
    name: "医院拜访管理",
    description: "医院拜访记录审核工作台：状态页签筛选、二级审核通过与驳回、批量审核与导出（自拜访管理审核工作台设计稿移植）",
    actions: acts("visit-audit-hospital", ["view", "approve", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "visit-audit-commercial",
    module: "业务数据管理",
    name: "商业拜访管理",
    description: "商业拜访记录审核工作台：状态页签筛选、二级审核通过与驳回、批量审核与导出（自拜访管理审核工作台设计稿移植）",
    actions: acts("visit-audit-commercial", ["view", "approve", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "visit-audit-pharmacy",
    module: "业务数据管理",
    name: "药房拜访管理",
    description: "药房拜访记录审核工作台：含金额列与查看详情抽屉（记录不可批量审核，自拜访管理审核工作台设计稿移植）",
    actions: acts("visit-audit-pharmacy", ["view", "approve", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "rep-filing",
    module: "合作与授权",
    name: "服务人员备案",
    description: "服务专员备案留底台账（备案由药厂在国家平台操作，系统留底并同步备案状态；未备案不影响登录与查看，但不可发起学术拜访等业务动作）",
    actions: acts("rep-filing", [
      "view",
      "create",
      "edit",
      "export",
    ]),
  },
  {
    id: "vendor-access",
    module: "合作与授权",
    name: "服务提供方准入",
    description:
      "准入码制：药厂只选模板创建任务并生成一次性准入码（线下渠道告知服务提供方，系统不提供服务提供方检索）；服务提供方输入码发起准入后提交材料，药厂审核（驳回/通过/续期/失效/撤销）；准入通过即建立合作关系",
    actions: acts("vendor-access", ["view", "create", "edit", "submit", "approve"]),
    realms: ["TENANT"],
  },
  {
    id: "vendor-access-records",
    module: "合作与授权",
    name: "服务提供方准入提交记录",
    description: "服务提供方查看本企业收到与提交过的准入任务及审核结果",
    actions: acts("vendor-access-records", ["view"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "doctors",
    module: "主数据管理",
    name: "医生主数据",
    description: "医生档案查询",
    actions: acts("doctors", ["view", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "varieties",
    module: "主数据管理",
    name: "品种管理",
    description: "品种建档与维护",
    actions: acts("varieties", ["view", "create", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "variety-auth",
    module: "合作与授权",
    name: "业务授权",
    description: "药厂向服务提供方授予品种业务资格（企业间授权；仅合作生效的关系可授予；服务提供方成员的实际处理范围在「角色与数据范围 · 已授权成员」中二次收窄）",
    actions: acts("variety-auth", ["view", "create", "edit", "delete", "approve"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "pharma-cooperation",
    module: "合作与授权",
    name: "合作关系",
    description:
      "本药厂与各服务提供方的合作关系台账：生效、暂停、恢复、终止（暂停后服务提供方全员即时不可进入本药厂业务）；外部已准入服务提供方经本页批量导入直接建立合作",
    actions: acts("pharma-cooperation", ["view", "edit", "approve"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "contract-management",
    module: "合作与授权",
    name: "合同管理",
    description:
      "归档已准入服务提供方的线下签署合同：上传即归档、删除恢复待上传；仅用于合作留档与后续审计查阅，不参与品种授权与价目表配置",
    actions: acts("contract-management", ["view", "create", "delete"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "provider-partners",
    module: "合作管理",
    name: "合作药厂与业务授权",
    description: "按药厂展示本服务提供方的合作状态、授权品种与内部使用范围（只读；合作与授权均由药厂控制）",
    actions: acts("provider-partners", ["view"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "questionnaire-config",
    module: "基础数据",
    name: "问卷配置",
    description: "药厂维护问卷库：新建问卷与题目导入、题目版本替换、停用/启用，并按品种维护计价方案归属（只选方案、回显价格；金额在价目表维护）；版本与单价在任务创建时锁定",
    actions: acts("questionnaire-config", ["view", "create", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "price-config",
    module: "价目管理",
    name: "价目表配置",
    description: "药厂按品种维护价目：价目类别（含问卷计价方案）与对公/对私价格矩阵、发包标准价；方案被哪些问卷选用在问卷配置侧维护",
    actions: acts("price-config", ["view", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "roles",
    module: "企业管理",
    name: "角色与数据范围",
    description: "角色、页面权限、按钮权限与角色成员授权的唯一可编辑入口（服务提供方角色另含组织数据范围；药厂成员负责区域按成员配置、调岗不变；成员授予/回收在角色详情「已授权成员」页签）",
    actions: acts("roles", ["view", "create", "edit", "delete", "export"]),
    realms: ["TENANT"],
  },
  {
    id: "menus",
    module: "系统服务",
    name: "菜单管理",
    description: "软件服务方维护左侧导航的目录、页面绑定、排序与启停（菜单对所有租户生效；租户无权维护）",
    actions: acts("menus", ["view", "create", "edit"]),
    realms: ["PLATFORM"],
  },
  {
    id: "role-preview",
    module: "系统管理",
    name: "角色预览",
    description: "按角色只读预览菜单、按钮与字段",
    actions: acts("role-preview", ["view"]),
    realms: ["TENANT"],
  },
  {
    id: "org-structure",
    module: "企业管理",
    name: "组织架构",
    description: "本企业多级部门树：部门维护、负责人设置、服务提供方部门业务承接范围与成员归属（组织只回答「这个人属于哪里」，不承载角色与权限）",
    actions: acts("org-structure", ["view", "create", "edit", "delete"]),
    realms: ["TENANT"],
  },
  {
    id: "user-manage",
    module: "企业管理",
    name: "用户管理",
    description: "本企业成员管理（TenantMembership）：一站式建档赋权、调岗、冻结/离职与角色数据范围直接维护；所有操作仅作用于本企业，不影响自然人在其他企业的身份",
    actions: acts("user-manage", ["view", "create", "edit", "delete"]),
    realms: ["TENANT"],
  },
  {
    id: "audit-log",
    module: "企业管理",
    name: "企业审计日志",
    description: "本企业范围内的操作审计",
    actions: acts("audit-log", ["view"]),
    realms: ["TENANT"],
  },
  {
    id: "platform-audit",
    module: "系统服务",
    name: "系统审计日志",
    description: "软件服务方操作与租户高风险操作审计",
    actions: acts("platform-audit", ["view"]),
    realms: ["PLATFORM"],
  },
  {
    id: "baiyee-ai",
    module: "工作台",
    name: "baiyee-AI",
    description: "药厂运营智能查询、分析与受控业务开关",
    actions: acts("baiyee-ai", ["view", "submit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "execution-chain",
    module: "系统管理",
    name: "执行链路配置",
    description: "配置任务执行链是否经过部门承接层",
    actions: acts("execution-chain", ["view", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "business-switch",
    module: "系统管理",
    name: "药厂配置开关",
    description: "维护药厂业务合规模式、拜访留痕、定位与轨迹校验规则",
    actions: acts("business-switch", ["view", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "performance-team",
    module: "绩效管理",
    name: "团队工作质量评价",
    description:
      "服务提供方给承接团队打绩效（阶段一，质量系数校验）；直达批次服务提供方一对一给专员打；药厂不可见",
    actions: acts("performance-team", ["view", "submit", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "performance-specialist",
    module: "绩效管理",
    name: "服务专员绩效",
    description:
      "一专员一条记录；阶段二/直达一对一打绩效（工作量上限 X% + 四维评定）、查看详情与下载结算单",
    actions: acts("performance-specialist", ["view", "submit", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "performance-settings",
    module: "绩效管理",
    name: "绩效设置",
    description: "打绩效业务开关、评级模式与系数/权重/上限配置",
    actions: acts("performance-settings", ["view", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["provider"],
  },
  {
    id: "biz-detail-export",
    module: "统计管理",
    name: "业务明细导出",
    description:
      "按对账单与服务提供方生成业务明细导出报告：筛选统计口径、选择模板、单页预览并导出 PDF",
    actions: acts("biz-detail-export", ["view", "create", "export"]),
  },
  {
    id: "talk-script-variety",
    module: "话术管理",
    name: "话术管理",
    description:
      "通用话术（系统内置）查看与启停；品种话术按拜访场景/业务类别/类别细分维护：新增、编辑、启停、批量停用、CSV 导入与导出",
    actions: acts("talk-script-variety", ["view", "create", "edit", "delete", "export"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "scenario-center",
    module: "扩展能力",
    name: "业务搭建中心",
    description:
      "低代码搭建自定义业务场景：表单字段、审批流程、权限与接口联动配置，发布成可用的业务模块（药厂管理员/合规可用，服务提供方不可见）",
    actions: acts("scenario-center", ["view", "create", "edit"]),
    realms: ["TENANT"],
    tenantTypes: ["pharma"],
  },
  {
    id: "tenant-management",
    module: "系统服务",
    name: "租户管理",
    description:
      "软件服务方租户开户闭环：直接创建药厂/服务提供方租户并生成主企业码、首位管理员激活与租户生命周期管理（仅系统管理后台可见，软件服务方人员不进入租户内部配置）",
    actions: acts("tenant-management", ["view", "create", "edit", "approve"]),
    realms: ["PLATFORM"],
  },
  {
    id: "tenant-package",
    module: "系统服务",
    name: "租户套餐管理",
    description:
      "租户功能开通总开关：套餐=一组菜单（功能）的集合，新建套餐时勾选关联菜单，租户绑定套餐后其用户可见菜单=角色权限∩套餐菜单；套餐可停用/删除（默认套餐与已绑租户的除外），变更即时生效",
    actions: acts("tenant-package", ["view", "create", "edit"]),
    realms: ["PLATFORM"],
  },
]

export const SENSITIVE_FIELDS: SensitiveField[] = [
  {
    key: "doctor.name",
    name: "医生姓名",
    module: "医生主数据",
    description: "拜访、任务、证据中的医生姓名",
    maskExample: "张*",
  },
  {
    key: "doctor.phone",
    name: "手机号",
    module: "主数据",
    description: "医生或联系人手机号",
    maskExample: "138****5678",
  },
  {
    key: "user.idNo",
    name: "身份证件",
    module: "企业用户",
    description: "代表身份证等证件号码",
    maskExample: "610***********1234",
  },
  {
    key: "user.bankAccount",
    name: "银行卡号",
    module: "结算",
    description: "收款账户",
    maskExample: "6222 **** **** 8890",
  },
  {
    key: "contact.info",
    name: "联系人信息",
    module: "企业用户",
    description: "服务提供方/药厂联系人姓名与电话",
    maskExample: "李* / 139****2210",
  },
  {
    key: "evidence.pii",
    name: "证据附件个人信息",
    module: "证据链",
    description: "附件中可识别个人的信息",
    maskExample: "隐藏字段",
  },
]

export const emptyCustomScope = (): CustomScope => ({
  orgIds: [],
  pharmaIds: [],
  providerIds: [],
  groupIds: [],
  deptIds: [],
  varietyIds: [],
  regionCodes: [],
})

const ALL_VISIBLE: Record<string, FieldPolicyKind> = Object.fromEntries(
  SENSITIVE_FIELDS.map((f) => [f.key, "visible" as FieldPolicyKind]),
)

function perms(
  entries: [string, PageAction[]][],
): Record<string, PageAction[]> {
  return Object.fromEntries(entries)
}

const ACTOR_ADMIN = "王敏"

function role(
  partial: Omit<SysRole, "customScope" | "fieldPolicies" | "version"> & {
    fieldPolicies?: Record<string, FieldPolicyKind>
    customScope?: CustomScope
    version?: number
  },
): SysRole {
  return {
    customScope: emptyCustomScope(),
    fieldPolicies: ALL_VISIBLE,
    version: 3,
    ...partial,
  }
}


/**
 * 系统角色（realm=PLATFORM，软件服务方域）：仅保留「贝医系统管理员」一个预置角色，
 * 负责租户开通与企业码、租户套餐、菜单管理与系统审计。系统角色不得持有
 * 任何租户内部页面（组织/用户/租户角色/数据范围/业务数据），也不得出现在
 * 企业角色页与企业菜单树中；软件服务方认证成功后直接进入租户管理页（系统工作台已移除），无角色确认页。
 */
export const PLATFORM_ROLES: SysRole[] = [
  role({
    id: "role-sys-admin",
    name: "贝医系统管理员",
    description: "租户开通与企业码、租户套餐、菜单管理与系统审计（软件服务方唯一预置角色，不属于任何企业租户）",
    kind: "preset",
    status: "enabled",
    realm: "PLATFORM",
    defaultScope: "CUSTOM",
    updatedBy: ACTOR_ADMIN,
    updatedAt: "2026-09-15 10:00",
    pagePerms: perms([
      ["tenant-management", ["view", "create", "edit", "approve"]],
      ["tenant-package", ["view", "create", "edit"]],
      ["menus", ["view", "create", "edit"]],
      ["platform-audit", ["view"]],
    ]),
  }),
]

/**
 * 租户角色（realm=TENANT）：只在药厂/服务商企业工作空间内生效。
 * 药厂本轮唯一后台管理角色=企业管理员（销售部/合规部等是组织节点，不是系统角色，
 * 页面按「企业管理员 · XX部门」展示）；原先由销售/合规预置角色决定的后台操作
 * 统一并入企业管理员。角色=能力模板；员工实际管理哪家药厂/品种由
 * UserRoleAssignment 的 pharmaTenantIds / varietyNames 决定。
 */
export const TENANT_ROLES: SysRole[] = [
  role({
    id: "role-pharma-admin",
    name: "企业管理员",
    description: "药厂唯一后台管理角色：本药厂业务管理、合作与授权、基础数据与企业管理（可属于销售部、合规部等任意部门）",
    kind: "preset",
    status: "enabled",
    realm: "TENANT",
    appliesTo: ["pharma"],
    defaultScope: "PHARMA",
    updatedBy: ACTOR_ADMIN,
    updatedAt: "2026-09-15 10:00",
    pagePerms: perms([
      ["dashboard", ["view"]],
      ["rep-filing", ["view", "create", "edit", "export"]],
      ["vendor-access", ["view", "create", "approve", "edit"]],
      ["budget-plan", ["view", "create", "edit", "export"]],
      ["task-dispatch", ["view", "create", "edit", "submit", "export"]],
      // hospital-visits 药厂侧入口已下线（2026-10-30）：拜访查看与审核统一走 visit-audit-* 审核工作台；服务商角色仍持有本页
      ["visit-audit-hospital", ["view", "approve", "export"]],
      ["visit-audit-commercial", ["view", "approve", "export"]],
      ["visit-audit-pharmacy", ["view", "approve", "export"]],
      ["doctors", ["view", "export"]],
      ["varieties", ["view", "create", "edit"]],
      ["variety-auth", ["view", "create", "edit", "delete"]],
      ["pharma-cooperation", ["view", "edit", "approve"]],
      ["contract-management", ["view", "create", "delete"]],
      ["questionnaire-config", ["view", "create", "edit"]],
      ["price-config", ["view", "edit"]],
      ["execution-chain", ["view", "edit"]],
      ["business-switch", ["view", "edit"]],
      ["biz-detail-export", ["view", "create", "export"]],
      ["talk-script-variety", ["view", "create", "edit", "delete", "export"]],
      ["scenario-center", ["view", "create", "edit"]],
      ["org-structure", ["view", "create", "edit", "delete"]],
      ["user-manage", ["view", "create", "edit", "delete"]],
      ["roles", ["view", "create", "edit", "delete"]],
      ["role-preview", ["view"]],
      ["audit-log", ["view"]],
      ["baiyee-ai", ["view", "submit"]],
    ]),
  }),
  role({
    // 2026-10-27 方向修订：真正的只读区域角色——京卫「区域销售仅限查看进度」场景。
    // 只看任务列表与进度；无新建/下发/验收/结算/导出（结算明细独立页已移除，结算动作统一在任务执行内受权限控制）。
    id: "role-pharma-region-view",
    name: "区域进度查看",
    description:
      "只读查看任务列表与执行进度（可见范围 = 本人负责区域命中的任务）；不含新建/下发/验收/结算/导出",
    kind: "preset",
    status: "enabled",
    realm: "TENANT",
    appliesTo: ["pharma"],
    defaultScope: "PHARMA",
    updatedBy: ACTOR_ADMIN,
    updatedAt: "2026-10-27 10:00",
    pagePerms: perms([
      ["dashboard", ["view"]],
      ["task-dispatch", ["view"]],
    ]),
    fieldPolicies: { ...ALL_VISIBLE },
  }),
  role({
    id: "role-provider-admin",
    name: "服务提供方管理员",
    description: "任务承接分配、合作信息查看、本服务提供方组织/用户/角色与数据范围（业务数据按当前服务药厂与已授权品种过滤）",
    kind: "preset",
    status: "enabled",
    realm: "TENANT",
    appliesTo: ["provider"],
    defaultScope: "PROVIDER",
    updatedBy: "陈伟",
    updatedAt: "2026-09-15 10:00",
    pagePerms: perms([
      ["dashboard", ["view"]],
      ["task-dispatch", ["view", "edit", "submit", "export"]],
      ["hospital-visits", ["view", "approve"]],
      ["rep-filing", ["view", "create", "edit"]],
      ["vendor-access", ["view", "submit"]],
      ["vendor-access-records", ["view"]],
      ["provider-partners", ["view"]],
      ["performance-team", ["view", "submit", "export"]],
      ["performance-specialist", ["view", "submit", "export"]],
      ["performance-settings", ["view", "edit"]],
      ["biz-detail-export", ["view", "create", "export"]],
      ["org-structure", ["view", "create", "edit", "delete"]],
      ["user-manage", ["view", "create", "edit", "delete"]],
      ["roles", ["view", "create", "edit", "delete"]],
      ["role-preview", ["view"]],
      ["audit-log", ["view"]],
    ]),
    fieldPolicies: {
      ...ALL_VISIBLE,
      "doctor.name": "mask",
      "doctor.phone": "mask",
      "user.idNo": "mask",
    },
  }),
  // 2026-11 企业管理重构拍板：预置「工作组组长（role-group-lead）」彻底删除。
  // 服务商预置角色收敛为 服务商管理员 + 服务专员 两类；业务主管/区域经理/片区
  // 负责人由服务商按需通过「自定义角色」配置（种子见 seedCustomRoles.role-custom-biz-lead）。
  role({
    id: "role-specialist",
    name: "服务专员",
    description: "本人填报、证据上传、本人结算查看（业务动作受合作、业务授权与备案资格限制）",
    kind: "preset",
    status: "enabled",
    realm: "TENANT",
    appliesTo: ["provider"],
    defaultScope: "SELF",
    updatedBy: "陈伟",
    updatedAt: "2026-08-15 11:12",
    pagePerms: perms([
      ["dashboard", ["view"]],
      ["task-dispatch", ["view", "submit"]],
      ["hospital-visits", ["view"]],
      ["performance-specialist", ["view"]],
    ]),
    fieldPolicies: {
      ...ALL_VISIBLE,
      "doctor.name": "mask",
      "doctor.phone": "hidden",
      "user.idNo": "hidden",
      "user.bankAccount": "hidden",
      "evidence.pii": "hidden",
    },
  }),
]

/** 全量预置角色（登录网关按 realm 取子集） */
export const PRESET_ROLES: SysRole[] = [...PLATFORM_ROLES, ...TENANT_ROLES]

export const seedCustomRoles: SysRole[] = [
  role({
    id: "role-custom-region-sales",
    name: "药厂区域销售经理",
    description:
      "区域业务数据按成员所属部门的管理区域可见（如西北大区 = 陕甘青宁）；角色只决定操作权限",
    kind: "custom",
    status: "enabled",
    realm: "TENANT",
    tenantId: "org-pharma",
    appliesTo: ["pharma"],
    // 药厂侧范围档位已退役（2026-10-27）：PHARMA 仅表示授权挂企业根，负责区域按成员配置
    defaultScope: "PHARMA",
    customScope: {
      ...emptyCustomScope(),
      pharmaIds: ["org-pharma"],
    },
    version: 2,
    updatedBy: "李航",
    updatedAt: "2026-08-24 15:06",
    pagePerms: {
      ...TENANT_ROLES.find((r) => r.id === "role-pharma-admin")!.pagePerms,
    },
  }),
  role({
    // 2026-11 工作组下线迁移：原「工作组组长」刘洋（智联科技）改持本自定义角色——
    // 服务商按需以自定义角色承接业务主管/区域经理等岗位，不再有预置组长角色。
    id: "role-custom-biz-lead",
    name: "业务主管",
    description: "本部门及以下任务的承接与分派、团队绩效查看（服务提供方自定义角色示例，可复制后按需调整）",
    kind: "custom",
    status: "enabled",
    realm: "TENANT",
    tenantId: "org-provider-smart",
    appliesTo: ["provider"],
    defaultScope: "DEPT_AND_CHILD",
    customScope: emptyCustomScope(),
    version: 1,
    updatedBy: "陈伟",
    updatedAt: "2026-11-10 09:30",
    pagePerms: perms([
      ["dashboard", ["view"]],
      ["task-dispatch", ["view", "edit", "submit"]],
      ["provider-partners", ["view"]],
      ["performance-team", ["view"]],
      ["performance-specialist", ["view", "submit"]],
    ]),
    fieldPolicies: {
      ...ALL_VISIBLE,
      "doctor.name": "mask",
    },
  }),
]

export const PERM_ORGS: PermOrg[] = [
  // 系统管理后台根：仅表达软件服务方内部组织（软件服务方不是企业租户；登录/权限一律按 realm 判定）
  { id: "org-platform", name: "贝医信息科技", type: "platform" },
  { id: "org-dept-platform-ops", name: "系统服务部", type: "department", parentId: "org-platform", deptTag: "职能部", status: "active" },
  { id: "org-dept-platform-account", name: "客户成功部", type: "department", parentId: "org-platform", deptTag: "职能部", status: "active" },
  // 药厂租户根：与其他药厂/服务商互为独立租户（合作关系不在组织树中表达）
  {
    id: "org-pharma",
    name: "百益制药",
    type: "pharma",
  },
  {
    id: "org-pharma-huakang",
    name: "华康药业",
    type: "pharma",
  },
  {
    id: "org-pharma-kangning",
    name: "康宁制药",
    type: "pharma",
  },
  {
    id: "org-pharma-zekang",
    name: "泽康药业",
    type: "pharma",
  },
  {
    id: "org-pharma-haichuan",
    name: "海川医药",
    type: "pharma",
    status: "active",
  },
  {
    id: "org-dept-it",
    name: "信息技术部",
    type: "department",
    parentId: "org-pharma",
    deptTag: "职能部",
    status: "active",
  },
  {
    id: "org-dept-sales",
    name: "销售部",
    type: "department",
    parentId: "org-pharma",
    deptTag: "事业部",
    status: "active",
    managerUserId: "u-zhengnan",
  },
  {
    id: "org-dept-northwest",
    name: "西北大区",
    type: "department",
    parentId: "org-dept-sales",
    deptTag: "大区",
    status: "active",
    managerUserId: "u-lihang",
  },
  {
    id: "org-dept-shaanxi",
    name: "陕西办事处",
    type: "department",
    parentId: "org-dept-northwest",
    deptTag: "办事处",
    status: "active",
    managerUserId: "u-zhoukai",
  },
  {
    id: "org-dept-sichuan",
    name: "四川办事处",
    type: "department",
    parentId: "org-dept-northwest",
    deptTag: "办事处",
    status: "active",
  },
  {
    id: "org-dept-east",
    name: "华东大区",
    type: "department",
    parentId: "org-dept-sales",
    deptTag: "大区",
    status: "active",
  },
  {
    id: "org-dept-compliance",
    name: "合规部",
    type: "department",
    parentId: "org-pharma",
    deptTag: "职能部",
    status: "active",
    managerUserId: "u-zhaoning",
  },
  // 服务商与药厂是合作关系而非上下级：服务商作为独立企业根节点呈现（§2.3）
  {
    id: "org-provider-east",
    name: "东方恒业推广有限公司",
    type: "provider",
  },
  {
    id: "org-provider-smart",
    name: "智联科技有限公司",
    type: "provider",
  },
  {
    id: "org-provider-kangsheng",
    name: "康晟云服科技有限公司",
    type: "provider",
  },
  {
    id: "org-provider-yongtai",
    name: "永泰汇通推广有限公司",
    type: "provider",
  },
  {
    // 准入审核通过 → 创建合作关系 的演示服务商（尚无合作关系，见服务商准入 VA-002）
    id: "org-provider-yuanshan",
    name: "远山康达推广有限公司",
    type: "provider",
  },
  // ── 服务商多级部门树（2026-11 工作组下线迁移）：原 org-group-* 节点 id 保留、
  //    type 从 'group' 改为 'department'，名称调整为真实 CSO 部门名；成员身份
  //    （TenantMembership.orgUnitId）与历史授权（scopeOrgId）因 id 不变而自动平移。
  {
    // 东方恒业 · 市场推广部（承接层）：下辖省级推广团队
    id: "org-group-east-1",
    name: "市场推广部",
    type: "department",
    parentId: "org-provider-east",
    deptTag: "推广团队",
    status: "active",
    managerUserId: "u-sunli",
    bizScope: [{ pharmaTenantId: "org-pharma", varietyNames: [], regionCodes: [] }],
  },
  {
    // 东方恒业 · 合规运营部（职能部门）：无业务承接范围
    id: "org-group-east-2",
    name: "合规运营部",
    type: "department",
    parentId: "org-provider-east",
    deptTag: "职能部",
    status: "active",
  },
  {
    // 东方恒业 · 华东推广部：何静任负责人；部门默认承接 华康·奥美拉唑·仅陕西省
    //（药厂授 陕西省+甘肃省 两省，部门收窄至陕西省 → 继承成员的区域收窄演示样本）
    id: "org-group-3",
    name: "华东推广部",
    type: "department",
    parentId: "org-provider-east",
    deptTag: "推广团队",
    status: "active",
    managerUserId: "u-hejing",
    bizScope: [{ pharmaTenantId: "org-pharma-huakang", varietyNames: ["奥美拉唑肠溶胶囊"], regionCodes: ["陕西省"] }],
  },
  {
    // 智联科技 · 西北推广一部：刘洋任负责人（原「工作组组长」迁移为部门负责人 + 业务主管自定义角色）
    id: "org-group-1",
    name: "西北推广一部",
    type: "department",
    parentId: "org-provider-smart",
    deptTag: "推广团队",
    status: "active",
    managerUserId: "u-liuyang",
    bizScope: [{ pharmaTenantId: "org-pharma", varietyNames: [], regionCodes: [] }],
  },
  {
    // 智联科技 · 西北推广二部：负责人待指定（部门负责人可空的演示样本）
    id: "org-group-2",
    name: "西北推广二部",
    type: "department",
    parentId: "org-provider-smart",
    deptTag: "推广团队",
    status: "active",
  },
]

function nearestAncestorOfType(
  orgs: PermOrg[],
  orgId: string,
  type: PermOrg["type"],
): PermOrg | undefined {
  let current = orgs.find((o) => o.id === orgId)
  const guard = new Set<string>()
  while (current && !guard.has(current.id)) {
    guard.add(current.id)
    if (current.type === type) return current
    current = current.parentId
      ? orgs.find((o) => o.id === current!.parentId)
      : undefined
  }
  return undefined
}

export function resolveGrantAnchor(
  orgs: PermOrg[],
  userOrgId: string,
  role: SysRole,
): { scopeOrgId: string; scopeOrgName: string; scope: ScopeType } {
  const scope = role.defaultScope
  const current = orgs.find((o) => o.id === userOrgId)
  let hit: PermOrg | undefined
  if (role.appliesTo?.includes("pharma")) {
    // 药厂侧范围档位已退役（2026-10-27 D1/D2）：授权统一挂租户根，负责区域按成员配置
    hit = nearestAncestorOfType(orgs, userOrgId, "pharma")
  } else if (scope === "PHARMA") {
    hit = nearestAncestorOfType(orgs, userOrgId, "pharma")
  } else if (scope === "PROVIDER") {
    hit = nearestAncestorOfType(orgs, userOrgId, "provider")
  } else {
    // DEPT / DEPT_AND_CHILD / SELF / CUSTOM：锚定成员当前所属节点；
    // scopeMode=dynamic 的授权在调岗时由 PermissionContext 重锚定（动态组织范围）
    hit = current
  }
  const org = hit ?? current
  return {
    scopeOrgId: org?.id ?? userOrgId,
    scopeOrgName: org?.name ?? "",
    scope,
  }
}

export const PERM_USERS: PermUser[] = [
  {
    // 软件服务方工作人员：不属于任何企业租户，软件服务方唯一预置角色=贝医系统管理员
    id: "u-wangmin",
    name: "王敏",
    account: "wangmin",
    phone: "13901350101",
    email: "wangmin@baiyee.com",
    orgId: "org-dept-platform-ops",
    orgName: "系统服务部",
    accountStatus: "enabled",
    createdAt: "2026-01-01 09:00",
    lastLoginAt: "2026-09-01 08:42",
  },
  {
    id: "u-lihang",
    name: "李航",
    account: "lihang",
    phone: "13901350102",
    email: "lihang@baiyee.com",
    orgId: "org-dept-northwest",
    orgName: "西北大区",
    accountStatus: "enabled",
    createdAt: "2026-02-18 10:20",
    lastLoginAt: "2026-09-02 17:05",
  },
  {
    id: "u-zhaoning",
    name: "赵宁",
    account: "zhaoning",
    phone: "13901350103",
    email: "zhaoning@baiyee.com",
    orgId: "org-dept-compliance",
    orgName: "合规部",
    accountStatus: "enabled",
    createdAt: "2026-02-20 14:00",
    lastLoginAt: "2026-09-01 09:15",
  },
  {
    id: "u-chenwei",
    name: "陈伟",
    account: "chenwei",
    phone: "13809120104",
    email: "chenwei@eastpromo.cn",
    orgId: "org-provider-east",
    orgName: "东方恒业推广有限公司",
    accountStatus: "enabled",
    createdAt: "2026-04-10 09:30",
    lastLoginAt: "2026-09-02 10:40",
  },
  {
    id: "u-liuyang",
    name: "刘洋",
    account: "liuyang",
    phone: "13809120105",
    email: "liuyang@smartlink.cn",
    orgId: "org-group-1",
    orgName: "西北推广一部",
    accountStatus: "enabled",
    createdAt: "2026-05-06 15:10",
    lastLoginAt: "2026-09-02 08:55",
  },
  {
    id: "u-yangming",
    name: "杨明",
    account: "yangming",
    phone: "13809120106",
    email: "yangming@eastpromo.cn",
    orgId: "org-group-3",
    orgName: "华东推广部",
    accountStatus: "enabled",
    createdAt: "2026-05-28 11:00",
    lastLoginAt: "2026-09-01 19:22",
  },
  {
    id: "u-huangfeng",
    name: "黄峰",
    account: "huangfeng",
    phone: "13809120107",
    email: "huangfeng@eastpromo.cn",
    orgId: "org-group-3",
    orgName: "华东推广部",
    accountStatus: "enabled",
    createdAt: "2026-05-28 11:02",
    lastLoginAt: "2026-08-30 09:10",
  },
  {
    id: "u-wuchao",
    name: "吴超",
    account: "wuchao",
    phone: "13809120108",
    email: "wuchao@eastpromo.cn",
    orgId: "org-group-3",
    orgName: "华东推广部",
    accountStatus: "disabled",
    createdAt: "2026-05-28 11:05",
    lastLoginAt: "2026-08-01 16:48",
  },
  {
    id: "u-sunli",
    name: "孙丽",
    account: "sunli",
    phone: "13809120109",
    email: "sunli@eastpromo.cn",
    orgId: "org-provider-east",
    orgName: "东方恒业推广有限公司",
    accountStatus: "enabled",
    createdAt: "2026-07-14 10:00",
    lastLoginAt: "2026-08-19 09:40",
  },
  {
    id: "u-lichen",
    name: "李晨",
    account: "lichen",
    phone: "13702910110",
    email: "lichen@smartlink.cn",
    orgId: "org-provider-smart",
    orgName: "智联科技有限公司",
    accountStatus: "enabled",
    createdAt: "2026-07-30 13:30",
    lastLoginAt: "2026-09-02 14:20",
  },
  {
    id: "u-zhoukai",
    name: "周凯",
    account: "zhoukai",
    phone: "13901350111",
    email: "zhoukai@baiyee.com",
    orgId: "org-dept-shaanxi",
    orgName: "陕西办事处",
    accountStatus: "enabled",
    createdAt: "2026-03-12 09:45",
    lastLoginAt: "2026-08-31 18:02",
  },
  {
    // 匿名演示账号（2026-10-27 方向修订）：区域人员不带企业管理员，负责区域按人配置，
    // 还原京卫「区域销售仅限查看进度」场景（区域可重叠，不要求上下级部门）
    id: "u-zhouqian",
    name: "周倩",
    account: "zhouqian",
    phone: "13901350131",
    email: "zhouqian@baiyee.com",
    orgId: "org-dept-sales",
    orgName: "销售部",
    accountStatus: "enabled",
    createdAt: "2026-10-27 09:00",
  },
  {
    id: "u-wutong",
    name: "吴桐",
    account: "wutong",
    phone: "13901350132",
    email: "wutong@baiyee.com",
    orgId: "org-dept-sales",
    orgName: "销售部",
    accountStatus: "enabled",
    createdAt: "2026-10-27 09:00",
  },
  {
    id: "u-zhengnan",
    name: "郑楠",
    account: "zhengnan",
    phone: "13901350133",
    email: "zhengnan@baiyee.com",
    orgId: "org-dept-sales",
    orgName: "销售部",
    accountStatus: "enabled",
    createdAt: "2026-10-27 09:00",
  },
  {
    // 演示：账号已停用但成员身份仍在——组织人数照常计入（2026-10-28 组织架构改造）
    id: "u-suhang",
    name: "苏航",
    account: "suhang",
    phone: "13901350135",
    email: "suhang@baiyee.com",
    orgId: "org-dept-sales",
    orgName: "销售部",
    accountStatus: "disabled",
    createdAt: "2026-03-20 10:00",
    lastLoginAt: "2026-08-15 09:30",
  },
  {
    // 演示：待归属成员——成员身份有效但 orgUnit 指向已不存在的节点（原东北大区裁撤）
    id: "u-linyiming",
    name: "林一鸣",
    account: "linyiming",
    phone: "13901350136",
    email: "linyiming@baiyee.com",
    orgId: "org-dept-sales",
    orgName: "销售部",
    accountStatus: "enabled",
    createdAt: "2026-05-09 14:00",
    lastLoginAt: "2026-09-20 16:10",
  },
  {
    // 药厂企业管理员演示账号：本药厂组织/用户/角色/授权与数据范围管理
    id: "u-shenyue",
    name: "沈悦",
    account: "shenyue",
    phone: "13901350121",
    email: "shenyue@baiyee.com",
    orgId: "org-dept-it",
    orgName: "信息技术部",
    accountStatus: "enabled",
    createdAt: "2026-04-01 09:00",
    lastLoginAt: "2026-09-14 15:20",
  },
  {
    // 多租户整改批次①演示：服务商侧待激活新成员（首次短信登录自动激活）
    id: "u-hejing",
    name: "何静",
    account: "hejing",
    phone: "13809120113",
    email: "hejing@eastpromo.cn",
    orgId: "org-group-3",
    orgName: "华东推广部",
    accountStatus: "enabled",
    createdAt: "2026-09-10 09:00",
  },
  {
    // 多租户整改批次①演示：企业级冻结（东方恒业冻结、百益身份不受影响）
    id: "u-hanlei",
    name: "韩磊",
    account: "hanlei",
    phone: "13809120114",
    email: "hanlei@eastpromo.cn",
    orgId: "org-provider-east",
    orgName: "东方恒业推广有限公司",
    accountStatus: "enabled",
    createdAt: "2026-05-12 10:30",
    lastLoginAt: "2026-09-05 16:20",
  },
  {
    // 多租户整改批次①演示：名下服务药厂全部不可用的服务专员（门页空态）
    id: "u-sunqi",
    name: "孙琪",
    account: "sunqi",
    phone: "13809120115",
    email: "sunqi@eastpromo.cn",
    orgId: "org-group-3",
    orgName: "华东推广部",
    accountStatus: "enabled",
    createdAt: "2026-09-08 14:00",
  },
]

/**
 * 系统角色绑定（软件服务方权限域；独立于租户授权）。软件服务方人员不是任何企业的租户成员。
 */
export const PLATFORM_BINDINGS: PlatformRoleBinding[] = [
  {
    id: "pb-01",
    userId: "u-wangmin",
    platformRoleId: "role-sys-admin",
    dutyScope: "系统管理：租户开通与企业码、租户套餐、菜单管理、系统审计",
    effectiveFrom: "2026-01-01",
    grantedBy: "系统预置",
    grantedAt: "2026-01-01 09:00",
    status: "active",
  },
]

/**
 * 企业成员身份（TenantMembership）：自然人 × 租户。同一手机号可在多个企业
 * 持有不同成员身份、组织归属与权限（陈伟/韩磊为双企业演示）。
 * 软件服务方工作人员无租户成员身份；软件服务方侧运行时建租户的成员在登录链路按用户归属
 * 派生（见 cooperationModel.membershipsOfUser）。
 */
export const TENANT_MEMBERSHIPS: TenantMembership[] = [
  { id: "mb-01", userId: "u-lihang", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-northwest", jobTitle: "大区经理", status: "active", joinedAt: "2026-03-01", responsibleRegions: ["陕西", "甘肃", "青海", "宁夏"] },
  { id: "mb-02", userId: "u-zhaoning", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-compliance", jobTitle: "合规主管", status: "active", joinedAt: "2026-03-01", responsibleRegions: ["全国"] },
  { id: "mb-03", userId: "u-zhoukai", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-shaanxi", jobTitle: "地区销售经理", status: "active", joinedAt: "2026-03-12", responsibleRegions: ["陕西", "宁夏"] },
  { id: "mb-04", userId: "u-shenyue", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-it", jobTitle: "信息化经理", status: "active", joinedAt: "2026-04-01", responsibleRegions: ["全国"] },
  { id: "mb-05", userId: "u-chenwei", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-provider-east", jobTitle: "总经理", status: "active", joinedAt: "2026-04-12" },
  { id: "mb-06", userId: "u-chenwei", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-compliance", jobTitle: "合规顾问", status: "active", joinedAt: "2026-06-01", responsibleRegions: ["全国"] },
  { id: "mb-07", userId: "u-liuyang", tenantId: "org-provider-smart", tenantName: "智联科技有限公司", orgUnitId: "org-group-1", jobTitle: "业务主管", employeeNo: "ZN-008", status: "active", joinedAt: "2026-05-08" },
  { id: "mb-08", userId: "u-yangming", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", employeeNo: "DF-021", status: "active", joinedAt: "2026-06-01" },
  { id: "mb-09", userId: "u-huangfeng", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", employeeNo: "DF-022", status: "active", joinedAt: "2026-06-01" },
  { id: "mb-10", userId: "u-wuchao", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", employeeNo: "DF-023", status: "active", joinedAt: "2026-05-28" },
  { id: "mb-11", userId: "u-sunli", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-provider-east", secondaryOrgUnitIds: ["org-group-east-1"], jobTitle: "运营主管", employeeNo: "DF-011", status: "active", joinedAt: "2026-07-14" },
  { id: "mb-12", userId: "u-lichen", tenantId: "org-provider-smart", tenantName: "智联科技有限公司", orgUnitId: "org-provider-smart", jobTitle: "服务专员", status: "active", joinedAt: "2026-07-30" },
  { id: "mb-13", userId: "u-hejing", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", employeeNo: "DF-031", status: "pending_activation", joinedAt: "2026-09-10" },
  { id: "mb-14", userId: "u-hanlei", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-provider-east", jobTitle: "副总经理", status: "frozen", joinedAt: "2026-05-12" },
  { id: "mb-15", userId: "u-hanlei", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-northwest", jobTitle: "销售支持专员", status: "active", joinedAt: "2026-06-15", responsibleRegions: ["全国"] },
  { id: "mb-16", userId: "u-sunqi", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", status: "active", joinedAt: "2026-09-08" },
  // 双服务商演示：李晨同属智联（mb-12）与东方恒业——两边的角色、药厂范围互不串台
  { id: "mb-17", userId: "u-lichen", tenantId: "org-provider-east", tenantName: "东方恒业推广有限公司", orgUnitId: "org-group-3", jobTitle: "服务专员", status: "active", joinedAt: "2026-09-12" },
  // 区域演示三人组（同在销售部，区域各不相同且允许重叠；不带企业管理员）
  { id: "mb-18", userId: "u-zhouqian", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-sales", jobTitle: "区域销售", status: "active", joinedAt: "2026-10-27", responsibleRegions: ["陕西", "宁夏"] },
  { id: "mb-19", userId: "u-wutong", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-sales", jobTitle: "区域销售", status: "active", joinedAt: "2026-10-27", responsibleRegions: ["四川", "重庆", "陕西"] },
  { id: "mb-20", userId: "u-zhengnan", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-sales", jobTitle: "销售总监", status: "active", joinedAt: "2026-10-27", responsibleRegions: ["全国"] },
  // 组织架构改造演示（2026-10-28）：停用账号仍计入部门人数；待归属成员 orgUnit 指向已裁撤节点 → 进入「未分配成员」
  { id: "mb-21", userId: "u-suhang", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-sales", jobTitle: "区域销售", status: "active", joinedAt: "2026-03-20", responsibleRegions: ["上海", "浙江"] },
  { id: "mb-22", userId: "u-linyiming", tenantId: "org-pharma", tenantName: "百益制药", orgUnitId: "org-dept-northeast-legacy", jobTitle: "区域销售", status: "active", joinedAt: "2026-05-09", responsibleRegions: ["辽宁", "吉林"] },
]

/**
 * 租户企业内的角色授权（UserRoleAssignment）。tenantId 为稳定租户边界；
 * 服务商侧的「可处理药厂」唯一数据源 = pharmaTenantIds（由药厂授予服务商的
 * 合作与业务授权限定上限，员工范围只能收窄，见「角色与数据范围 · 已授权成员」页签）。
 */
export const seedAssignments: RoleAssignment[] = [
  // 2026-10-27 方向修订：删除 g-03（李航 × 企业管理员）——区域演示账号不得持有管理员角色，
  // 否则被「管理员固定全国」例外覆盖，无法验证区域限制。李航保留 g-11 区域销售角色。
  {
    id: "g-04",
    tenantId: "org-pharma",
    userId: "u-zhaoning",
    roleId: "role-pharma-admin",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-03-01",
    grantedBy: "沈悦",
    grantedAt: "2026-03-01 10:18",
    status: "active",
  },
  {
    id: "g-04b",
    tenantId: "org-pharma",
    userId: "u-shenyue",
    roleId: "role-pharma-admin",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-04-01",
    grantedBy: "系统预置",
    grantedAt: "2026-04-01 09:00",
    status: "active",
    reason: "租户创建 · 首位企业管理员预置授权",
  },
  {
    id: "g-05",
    tenantId: "org-provider-east",
    userId: "u-chenwei",
    roleId: "role-provider-admin",
    scopeOrgId: "org-provider-east",
    scopeOrgName: "东方恒业推广有限公司",
    scope: "PROVIDER",
    effectiveFrom: "2026-04-12",
    grantedBy: "沈悦",
    grantedAt: "2026-04-12 14:22",
    status: "active",
  },
  {
    // 多租户演示：陈伟同时持有百益制药的企业管理员授权（独立成员身份 mb-06），
    // 登录时按认证企业只出本企业身份，双企业换企业编码演示
    id: "g-05b",
    tenantId: "org-pharma",
    userId: "u-chenwei",
    roleId: "role-pharma-admin",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-06-01",
    grantedBy: "沈悦",
    grantedAt: "2026-06-01 09:30",
    status: "active",
  },
  {
    // 2026-11 工作组下线迁移：原 role-group-lead/GROUP 授权 → 自定义「业务主管」× 本部门及以下
    //（动态组织范围：刘洋调岗后数据范围自动跟随新部门）
    id: "g-06",
    tenantId: "org-provider-smart",
    userId: "u-liuyang",
    roleId: "role-custom-biz-lead",
    scopeOrgId: "org-group-1",
    scopeOrgName: "西北推广一部",
    scope: "DEPT_AND_CHILD",
    scopeMode: "dynamic",
    pharmaTenantIds: ["org-pharma"],
    effectiveFrom: "2026-05-08",
    grantedBy: "陈伟",
    grantedAt: "2026-05-08 09:30",
    status: "active",
    reason: "工作组下线迁移：原组长授权转为业务主管 · 本部门及以下",
  },
  {
    // 杨明：可处理百益/华康/康宁/泽康——药厂侧合作暂停与业务授权撤销会实时
    // 反映为不可进入（员工范围不扩大原则的演示样本）；
    // extraOrgIds 演示：例外兼管市场推广部（调岗时可勾选同步清空）
    id: "g-07",
    tenantId: "org-provider-east",
    userId: "u-yangming",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    scopeMode: "dynamic",
    extraOrgIds: ["org-group-east-1"],
    pharmaTenantIds: ["org-pharma", "org-pharma-huakang", "org-pharma-kangning", "org-pharma-haichuan", "org-pharma-zekang"],
    regionCodes: ["陕西省", "甘肃省"],
    projectNames: ["百益陕西推广项目", "华康甘肃试点项目"],
    effectiveFrom: "2026-06-01",
    grantedBy: "陈伟",
    grantedAt: "2026-06-01 11:05",
    status: "active",
  },
  {
    // 黄峰：仅百益一家 → 登录单药厂直达
    id: "g-08",
    tenantId: "org-provider-east",
    userId: "u-huangfeng",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma"],
    regionCodes: ["陕西省"],
    effectiveFrom: "2026-06-01",
    grantedBy: "陈伟",
    grantedAt: "2026-06-01 11:06",
    status: "active",
  },
  {
    id: "g-09",
    tenantId: "org-provider-east",
    userId: "u-wuchao",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma"],
    effectiveFrom: "2026-06-01",
    effectiveTo: "2026-08-01",
    grantedBy: "陈伟",
    grantedAt: "2026-06-01 11:07",
    status: "expired",
  },
  {
    id: "g-10",
    tenantId: "org-provider-east",
    userId: "u-sunli",
    roleId: "role-specialist",
    scopeOrgId: "org-provider-east",
    scopeOrgName: "东方恒业推广有限公司",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma"],
    effectiveFrom: "2026-07-15",
    grantedBy: "陈伟",
    grantedAt: "2026-07-15 16:40",
    status: "revoked",
    reason: "人员停用回收",
    revokedBy: "陈伟",
    revokedAt: "2026-08-19 09:50",
  },
  {
    id: "g-11",
    tenantId: "org-pharma",
    userId: "u-lihang",
    roleId: "role-custom-region-sales",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-08-24",
    grantedBy: "沈悦",
    grantedAt: "2026-08-24 15:20",
    status: "active",
    reason: "区域销售授权 · 西北大区",
  },
  {
    id: "g-12",
    tenantId: "org-provider-smart",
    userId: "u-lichen",
    roleId: "role-specialist",
    scopeOrgId: "org-provider-smart",
    scopeOrgName: "智联科技有限公司",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma"],
    regionCodes: ["江苏省"],
    effectiveFrom: "2026-08-01",
    effectiveTo: "2026-09-30",
    grantedBy: "李晨",
    grantedAt: "2026-08-01 10:00",
    status: "active",
    reason: "临时支援 · 服务提供方专员",
  },
  {
    // 待激活新成员（东方恒业）的生效授权
    id: "g-14",
    tenantId: "org-provider-east",
    userId: "u-hejing",
    // 2026-11 工作组下线迁移：原组长授权 → 服务专员（业务范围=继承部门，华东推广部已收窄至陕西省）
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    scopeMode: "dynamic",
    bizScopeMode: "inherit_org",
    pharmaTenantIds: ["org-pharma", "org-pharma-huakang"],
    effectiveFrom: "2026-09-10",
    grantedBy: "陈伟",
    grantedAt: "2026-09-10 09:20",
    status: "active",
  },
  {
    // 韩磊双企业身份：东方恒业服务商管理员（该成员身份被冻结，见 mb-14/AUTH_PROFILES）
    id: "g-15",
    tenantId: "org-provider-east",
    userId: "u-hanlei",
    roleId: "role-provider-admin",
    scopeOrgId: "org-provider-east",
    scopeOrgName: "东方恒业推广有限公司",
    scope: "PROVIDER",
    effectiveFrom: "2026-05-12",
    grantedBy: "陈伟",
    grantedAt: "2026-05-12 10:40",
    status: "active",
  },
  {
    // 韩磊双企业身份：百益制药企业管理员（不受东方恒业冻结影响）
    id: "g-16",
    tenantId: "org-pharma",
    userId: "u-hanlei",
    roleId: "role-pharma-admin",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-06-15",
    grantedBy: "沈悦",
    grantedAt: "2026-06-15 09:00",
    status: "active",
  },
  {
    // 李晨在东方恒业的名下药厂：仅华康（生效）；百益为 future 授权（2026-12-01 起，不提前生效）
    id: "g-18",
    tenantId: "org-provider-east",
    userId: "u-lichen",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma-huakang"],
    regionCodes: ["甘肃省"],
    effectiveFrom: "2026-09-12",
    grantedBy: "陈伟",
    grantedAt: "2026-09-12 10:30",
    status: "active",
    reason: "东方恒业甘肃试点支援",
  },
  {
    // future 授权演示：生效日在未来 → 门页不得提前出现百益
    id: "g-19",
    tenantId: "org-provider-east",
    userId: "u-lichen",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma"],
    regionCodes: ["陕西省"],
    effectiveFrom: "2026-12-01",
    grantedBy: "陈伟",
    grantedAt: "2026-09-12 10:32",
    status: "active",
    reason: "冬季 campaign 预授权（2026-12-01 生效）",
  },
  {
    // 孙琪：被授予的康宁（合作暂停）与泽康（业务授权已撤销）均不可进入 → 门页空态
    id: "g-17",
    tenantId: "org-provider-east",
    userId: "u-sunqi",
    roleId: "role-specialist",
    scopeOrgId: "org-group-3",
    scopeOrgName: "华东推广部",
    scope: "SELF",
    pharmaTenantIds: ["org-pharma-kangning", "org-pharma-zekang"],
    effectiveFrom: "2026-09-08",
    grantedBy: "陈伟",
    grantedAt: "2026-09-08 14:10",
    status: "active",
  },
  // 区域演示授权（2026-10-27）：周倩/吴桐 = 只读「区域进度查看」；郑楠 = 销售管理 + 全国区域
  {
    id: "g-20",
    tenantId: "org-pharma",
    userId: "u-zhouqian",
    roleId: "role-pharma-region-view",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-10-27",
    grantedBy: "沈悦",
    grantedAt: "2026-10-27 09:30",
    status: "active",
    reason: "区域进度查看 · 陕西、宁夏",
  },
  {
    id: "g-21",
    tenantId: "org-pharma",
    userId: "u-wutong",
    roleId: "role-pharma-region-view",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-10-27",
    grantedBy: "沈悦",
    grantedAt: "2026-10-27 09:30",
    status: "active",
    reason: "区域进度查看 · 四川、重庆、陕西（与周倩区域重叠，验证共管）",
  },
  {
    id: "g-22",
    tenantId: "org-pharma",
    userId: "u-zhengnan",
    roleId: "role-custom-region-sales",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-10-27",
    grantedBy: "沈悦",
    grantedAt: "2026-10-27 09:30",
    status: "active",
    reason: "销售总监 · 负责区域全国（配置值，非管理员例外）",
  },
  // 角色改为必选（2026-11-25）：补齐此前未持有任何角色的区域成员，列表不再出现「—」
  {
    id: "g-23",
    tenantId: "org-pharma",
    userId: "u-zhoukai",
    roleId: "role-custom-region-sales",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-03-12",
    grantedBy: "沈悦",
    grantedAt: "2026-03-12 10:05",
    status: "active",
    reason: "地区销售经理 · 陕西、宁夏",
  },
  {
    id: "g-24",
    tenantId: "org-pharma",
    userId: "u-suhang",
    roleId: "role-pharma-region-view",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-03-20",
    grantedBy: "沈悦",
    grantedAt: "2026-03-20 11:20",
    status: "active",
    reason: "区域进度查看 · 上海、浙江",
  },
  {
    id: "g-25",
    tenantId: "org-pharma",
    userId: "u-linyiming",
    roleId: "role-pharma-region-view",
    scopeOrgId: "org-pharma",
    scopeOrgName: "百益制药",
    scope: "PHARMA",
    effectiveFrom: "2026-05-09",
    grantedBy: "沈悦",
    grantedAt: "2026-05-09 14:30",
    status: "active",
    reason: "区域进度查看 · 辽宁、吉林",
  },
]

export const seedChangeLogs: RoleChangeLog[] = [
  {
    id: "cl-02",
    roleId: "role-custom-region-sales",
    time: "2026-08-24 15:06",
    actor: "李航",
    action: "复制角色",
    summary: "从企业管理员复制，数据范围改为本部门及以下",
    afterSummary: "数据范围=本部门及以下",
    version: 1,
  },
  {
    id: "cl-03",
    roleId: "role-custom-region-sales",
    time: "2026-08-24 15:20",
    actor: "王敏",
    action: "授权用户",
    summary: "授权李航 · 组织=西北大区 · 本部门及以下",
    version: 2,
  },
]

export const seedPermAudit: PermAuditEvent[] = [
  {
    id: "PE00083",
    time: "2026-09-16 09:42",
    actor: "吴超",
    actorRole: "未认证",
    org: "百益制药",
    target: "138****4012",
    module: "登录认证",
    action: "密码登录",
    resource: "auth.login",
    decision: "拒绝",
    reason: "ACCOUNT_FROZEN",
    afterSummary: "phone=138****4012 · device=web-chrome-mac · 近24小时第7次失败",
    requestId: "req-9160942",
    ip: "10.4.21.96",
    result: "失败",
  },
  {
    id: "PE00082",
    time: "2026-09-15 10:02",
    actor: "王敏",
    actorRole: "贝医系统管理员",
    org: "贝医信息科技",
    target: "服务提供方 · 合作管理分组",
    roleName: "贝医系统管理员",
    module: "菜单管理",
    action: "菜单排序",
    resource: "menus.edit",
    decision: "允许",
    reason: "调整服务提供方侧目录排序",
    beforeSummary: "排序权重：5",
    afterSummary: "排序权重：3",
    requestId: "req-9151002",
    ip: "10.2.18.41",
    result: "成功",
  },
  {
    id: "PE00081",
    time: "2026-09-12 14:15",
    actor: "王敏",
    actorRole: "贝医系统管理员",
    org: "贝医信息科技",
    target: "智联科技 · 9K4M2P7X",
    roleName: "贝医系统管理员",
    module: "租户管理",
    action: "正式租户创建",
    resource: "tenant.management",
    decision: "允许",
    reason: "TENANT_CREATED",
    afterSummary: "推广服务提供方 · 首位管理员已创建待激活",
    requestId: "req-9121415",
    ip: "10.2.18.41",
    result: "成功",
  },
  {
    id: "PE00079",
    time: "2026-08-25 18:04",
    actor: "陈伟",
    actorRole: "服务提供方管理员",
    org: "东方恒业推广有限公司",
    target: "预算计划",
    roleName: "服务提供方管理员",
    module: "预算计划",
    action: "越权访问",
    resource: "budget-plan.view",
    decision: "拒绝",
    reason: "当前角色无页面查看权限",
    requestId: "req-8251804",
    ip: "10.8.3.19",
    result: "失败",
  },
  {
    id: "PE00078",
    time: "2026-08-25 16:22",
    actor: "李航",
    actorRole: "企业管理员",
    org: "百益制药",
    target: "张伟 × 药厂区域销售经理",
    roleName: "药厂区域销售经理",
    module: "用户授权",
    action: "授予角色",
    resource: "user-grants.create",
    decision: "允许",
    reason: "区域销售授权 · 西北大区",
    afterSummary: "有效 / 西北大区 · 本部门及以下",
    requestId: "req-8251622",
    ip: "10.4.21.8",
    result: "成功",
  },
  {
    id: "PE00077",
    time: "2026-08-24 15:06",
    actor: "李航",
    actorRole: "企业管理员",
    org: "百益制药",
    target: "药厂区域销售经理",
    roleName: "企业管理员",
    module: "角色管理",
    action: "复制角色",
    resource: "roles.create",
    decision: "允许",
    reason: "从预置角色复制",
    beforeSummary: "企业管理员",
    afterSummary: "定制 / 本部门及以下",
    requestId: "req-8241506",
    ip: "10.4.21.8",
    result: "成功",
  },
  {
    id: "PE00076",
    time: "2026-08-24 11:40",
    actor: "赵宁",
    actorRole: "企业管理员",
    org: "百益制药",
    target: "证据链复审导出",
    roleName: "企业管理员",
    module: "证据链复审",
    action: "导出",
    resource: "evidence-chain.export",
    decision: "允许",
    reason: "抽检底稿导出",
    requestId: "req-8241140",
    ip: "10.4.21.33",
    result: "成功",
  },
  {
    id: "PE00074",
    time: "2026-08-22 10:05",
    actor: "王敏",
    actorRole: "贝医系统管理员",
    org: "贝医信息科技",
    target: "系统审计日志",
    roleName: "贝医系统管理员",
    module: "菜单管理",
    action: "编辑菜单",
    resource: "menus.edit",
    decision: "允许",
    reason: "更新系统管理后台菜单名称",
    beforeSummary: "名称：平台审计日志",
    afterSummary: "名称：系统审计日志",
    requestId: "req-8221005",
    ip: "10.2.18.41",
    result: "成功",
  },
  {
    id: "PE00073",
    time: "2026-08-20 16:08",
    actor: "李航",
    actorRole: "企业管理员",
    org: "百益制药",
    target: "企业管理员",
    roleName: "企业管理员",
    module: "角色管理",
    action: "编辑角色",
    resource: "roles.edit",
    decision: "允许",
    reason: "发布权限 v3",
    beforeSummary: "结算无导出",
    afterSummary: "结算含导出",
    requestId: "req-8201608",
    ip: "10.4.21.8",
    result: "成功",
  },
  {
    id: "PE00072",
    time: "2026-08-19 09:50",
    actor: "陈伟",
    actorRole: "服务提供方管理员",
    org: "东方恒业推广有限公司",
    target: "孙丽 × 服务专员",
    roleName: "服务专员",
    module: "用户授权",
    action: "回收授权",
    resource: "user-grants.delete",
    decision: "允许",
    reason: "人员停用回收",
    beforeSummary: "有效",
    afterSummary: "已回收",
    requestId: "req-8190950",
    ip: "10.8.3.19",
    result: "成功",
  },
  {
    id: "PE00071",
    time: "2026-08-18 09:40",
    actor: "赵宁",
    actorRole: "企业管理员",
    org: "百益制药",
    target: "企业管理员（合规） / 精确结算金额",
    roleName: "企业管理员",
    module: "角色管理",
    action: "字段策略",
    resource: "roles.edit",
    decision: "允许",
    reason: "业绩字段脱敏",
    beforeSummary: "可见",
    afterSummary: "脱敏",
    requestId: "req-8180940",
    ip: "10.4.21.33",
    result: "成功",
  },
]

/**
 * 真实授权角色（SysRole）→ 旧三类页面视角（Role）的兼容映射。
 * 菜单显示与路由拦截已统一按「权限域 + 功能权限（pagePerms）」判定，
 * 不再使用本映射；此映射仅服务于尚未迁移的页面内「视角分支」
 * （如任务执行按销售/服务商渲染不同操作），属过渡层。
 * 系统角色没有业务视角：仅为工作台兼容渲染给中性值，不代表业务操作权。
 */
export const PERSPECTIVE_BY_ROLE_ID: Record<string, Role> = {
  "role-custom-region-sales": "药厂销售部门",
  "role-pharma-admin": "药厂销售部门",
  "role-provider-admin": "服务提供商",
  "role-specialist": "服务提供商",
}

/**
 * 运行期新建的定制角色按数据范围与页面能力推导视角（无登记时兜底）。
 * 系统角色没有业务视角：返回 null。系统管理后台页面一律以 realm + platformRoleId 判断，
 * 旧视角兼容逻辑只允许在 TENANT 域的业务页面内使用。
 */
export function perspectiveRoleOf(role: SysRole): Role | null {
  if (role.realm === "PLATFORM") return null
  const mapped = PERSPECTIVE_BY_ROLE_ID[role.id]
  if (mapped) return mapped
  if (role.defaultScope === "PROVIDER" || role.defaultScope === "SELF")
    return "服务提供商"
  if (pageHasAction(role, "vendor-access", "approve") || role.name.includes("合规"))
    return "药厂合规部门"
  return "药厂销售部门"
}

/** 按权限域过滤角色（系统角色与租户角色永不混列） */
export function rolesOfRealm(roles: SysRole[], realm: AccessRealm): SysRole[] {
  return roles.filter((r) => r.realm === realm)
}

/**
 * 租户可见角色（2026-11 拍板三重隔离）：realm + tenantKind(appliesTo) + tenantId。
 * 药厂只看到药厂预置角色 + 本药厂自定义角色；服务商只看到服务商预置角色 +
 * 本服务商自定义角色；自定义角色跨租户互相不可见。
 */
export function rolesOfTenant(
  roles: SysRole[],
  realm: AccessRealm,
  tenantId: string | null,
  tenantKind?: TenantKind | null,
): SysRole[] {
  return roles.filter(
    (r) =>
      r.realm === realm &&
      (r.tenantId == null || (tenantId != null && r.tenantId === tenantId)) &&
      (!tenantKind || !r.appliesTo || r.appliesTo.includes(tenantKind)),
  )
}

/** 可授予某租户类型的角色（系统角色不出现在企业授权可选列表） */
export function tenantRolesForKind(roles: SysRole[], kind: TenantKind): SysRole[] {
  return roles.filter((r) => r.realm === "TENANT" && (!r.appliesTo || r.appliesTo.includes(kind)))
}

/** 企业租户根节点（药厂/服务商；软件服务方不是租户） */
export function tenantRoots(orgs: PermOrg[]): PermOrg[] {
  return orgs.filter((o) => o.type === "pharma" || o.type === "provider")
}

export function tenantKindOfRoot(org: PermOrg | undefined): TenantKind | null {
  if (!org) return null
  if (org.type === "pharma") return "pharma"
  if (org.type === "provider") return "provider"
  return null
}

export const VARIETY_OPTIONS = [
  "阿托伐他汀钙片",
  "氨氯地平片",
  "奥美拉唑肠溶胶囊",
]
export const REGION_SCOPE_OPTIONS = REGION_OPTIONS.slice(0, 12)

/** 本地时区当天日期（YYYY-MM-DD），统一登录网关、权限校验与页面默认日期口径 */
export function localTodayIso(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/**
 * 授权状态判定（精简口径：授予即生效，移除即失效；不再按生效期/到期日切分）。
 */
export function resolveGrantStatus(
  a: Pick<RoleAssignment, "status" | "effectiveFrom" | "effectiveTo">,
  _today: string = localTodayIso(),
): ResolvedGrantStatus {
  if (a.status === "revoked") return "revoked"
  if (a.status === "expired") return "expired"
  return "active"
}

/** 当前日期是否已实际授予权限（仅 active 且在起止日期窗口内为 true；未来生效不提前授权限） */
export function isGrantEffective(
  a: Pick<RoleAssignment, "status" | "effectiveFrom" | "effectiveTo">,
  today: string = localTodayIso(),
): boolean {
  return resolveGrantStatus(a, today) === "active"
}

/** 授权是否仍处于有效或待生效状态（允许调整/回收，且视为占用该角色名额） */
export function isGrantActiveOrPending(
  a: Pick<RoleAssignment, "status" | "effectiveFrom" | "effectiveTo">,
  today: string = localTodayIso(),
): boolean {
  const st = resolveGrantStatus(a, today)
  return st === "active" || st === "pending"
}

export function grantStatusLabel(status: GrantStatus | ResolvedGrantStatus): string {
  return {
    active: "生效",
    pending: "未生效",
    expired: "已过期",
    revoked: "已移除",
    pending_review: "待复核",
  }[status]
}

export function roleStatusLabel(status: SysRoleStatus): string {
  return { enabled: "启用", disabled: "停用", draft: "停用" }[status]
}

export function fieldPolicyLabel(policy: FieldPolicyKind): string {
  return { visible: "可见", mask: "脱敏", hidden: "隐藏" }[policy]
}

export function countGrantedUsers(
  roleId: string,
  assignments: RoleAssignment[],
  today: string = localTodayIso(),
): number {
  return new Set(
    assignments
      .filter((a) => a.roleId === roleId && isGrantEffective(a, today))
      .map((a) => a.userId),
  ).size
}

/** 含高危操作的角色按高危角色处理（授权需理由、走待复核） */
export function isHighRiskRole(role: SysRole): boolean {
  return RESOURCE_PAGES.some((p) =>
    (role.pagePerms[p.id] ?? []).some((key) =>
      p.actions.some((a) => a.key === key && a.risk),
    ),
  )
}

export function pageHasAction(
  role: SysRole,
  pageId: string,
  action: PageAction,
): boolean {
  const list = role.pagePerms[pageId] ?? []
  if (action === "view") return list.includes("view") || list.length > 0
  return list.includes("view") && list.includes(action)
}

/**
 * 多角色权限合并（2026-09-18 拍板：同企业多角色自动合并，登录不再选角色）：
 * - pagePerms 按权限点取并集（view/edit/approve 独立判定，不构造升级——
 *   一个角色给 view、另一个给 approve，并集后两者并存，不会凭空新增动作）；
 * - fieldPolicies 从严合并（hidden > mask > visible）：任一角色从严则从严，
 *   敏感字段脱敏不因角色叠加而放开（合规口径）。
 */
export function mergeRolePerms(roleList: SysRole[]): {
  pagePerms: Record<string, PageAction[]>
  fieldPolicies: Record<string, FieldPolicyKind>
} {
  const pagePerms: Record<string, PageAction[]> = {}
  for (const r of roleList) {
    for (const [pageId, actions] of Object.entries(r.pagePerms)) {
      const merged = new Set(pagePerms[pageId] ?? [])
      for (const a of actions) merged.add(a)
      pagePerms[pageId] = [...merged]
    }
  }
  const strictRank: Record<FieldPolicyKind, number> = { visible: 0, mask: 1, hidden: 2 }
  const fieldPolicies: Record<string, FieldPolicyKind> = {}
  for (const r of roleList) {
    for (const [field, kind] of Object.entries(r.fieldPolicies)) {
      const cur = fieldPolicies[field]
      if (!cur || strictRank[kind] > strictRank[cur]) fieldPolicies[field] = kind
    }
  }
  return { pagePerms, fieldPolicies }
}

export function visiblePageIds(role: SysRole): string[] {
  return Object.entries(role.pagePerms)
    .filter(([, actions]) => actions.includes("view") || actions.length > 0)
    .map(([id]) => id)
}

export function summarizePerms(role: SysRole): string {
  const pages = visiblePageIds(role).length
  const writes = Object.values(role.pagePerms)
    .flat()
    .filter((a) => a !== "view").length
  // 药厂角色不再携带范围档位（负责区域按成员配置、调岗不变）；保持三段式，登录身份页按末段裁切的逻辑不受影响
  const scopePart = role.appliesTo?.includes("pharma") ? "负责区域按成员配置" : scopeLabel(role.defaultScope)
  return `${pages} 个页面 · ${writes} 项操作 · ${scopePart}`
}

export function applyActionToggle(
  pagePerms: Record<string, PageAction[]>,
  page: ResourcePage,
  action: PageAction,
  checked: boolean,
): Record<string, PageAction[]> {
  const next = { ...pagePerms }
  const current = new Set(next[page.id] ?? [])
  if (action === "view" && !checked) {
    delete next[page.id]
    return next
  }
  if (checked) {
    current.add("view")
    current.add(action)
  } else {
    current.delete(action)
    if (action === "view") current.clear()
  }
  if (current.size === 0) delete next[page.id]
  else
    next[page.id] = page.actions.map((a) => a.key).filter((k) => current.has(k))
  return next
}

export function hasHighRiskGrant(
  prev: Record<string, PageAction[]>,
  next: Record<string, PageAction[]>,
): boolean {
  const riskKeys = new Set(
    RESOURCE_PAGES.flatMap((p) =>
      p.actions.filter((a) => a.risk).map((a) => `${p.id}.${a.key}`),
    ),
  )
  for (const [pageId, actions] of Object.entries(next)) {
    for (const action of actions) {
      const key = `${pageId}.${action}`
      if (!riskKeys.has(key)) continue
      if (!(prev[pageId] ?? []).includes(action)) return true
    }
  }
  return false
}

export const ORG_TYPE_LABEL: Record<PermOrg["type"], string> = {
  platform: "软件服务方",
  pharma: "药厂",
  provider: "服务提供方",
  department: "部门",
}

/** 企业成员状态展示标签（租户级成员状态，绝不连坐其他企业） */
export function membershipStatusLabel(status: MembershipStatus | undefined): string {
  return {
    active: "正常",
    frozen: "已冻结",
    pending_activation: "待激活",
    removed: "已移除",
    left: "已离职",
  }[status ?? "active"]
}

/** 成员状态是否占用有效名额/参与权限计算（frozen/removed/left 均不参与） */
export function membershipStatusEffective(status: MembershipStatus | undefined): boolean {
  return status === "active" || status === "pending_activation"
}

// ─── 服务商业务范围纯函数（登录门页 / 业务页过滤 / 成员页预览三处统一调用） ───

/**
 * 成员授权的有效业务范围（药厂 → 品种 → 收窄区域）：
 * - bizScopeMode === 'custom'：直接取个人 bizScopes（可能为空 = 未配置，默认拒绝）；
 * - bizScopeMode === 'inherit_org'：按成员主+兼职部门向上回溯「最近配置了 bizScope
 *   的部门节点」，多部门继承取并集（宽集合），运行时再与上游药厂有效授权取交集收窄；
 * - 其余（旧快照口径 / 未配置）：返回 null，调用方走兼容路径。
 * 本函数为纯函数：只看授权 + 成员身份 + 组织树，不读合作与授权 store——
 * 上游有效授权交集由 cooperationModel.servingBizScopeOfAssignment 统一完成，
 * 保证登录门页、业务页过滤、成员页预览三处结果 100% 一致。
 */
export function resolveEffectiveBizScopes(
  assignment: Pick<RoleAssignment, "bizScopeMode" | "bizScopes">,
  membership: Pick<TenantMembership, "orgUnitId" | "secondaryOrgUnitIds"> | undefined,
  orgs: PermOrg[],
): BizScopeItem[] | null {
  if (assignment.bizScopeMode === "custom") {
    return assignment.bizScopes ? assignment.bizScopes.map((s) => ({ ...s, varietyNames: [...s.varietyNames], regionCodes: [...s.regionCodes] })) : []
  }
  if (assignment.bizScopeMode !== "inherit_org" || !membership) return null
  const merged = new Map<string, BizScopeItem>()
  const orgIds = [membership.orgUnitId, ...(membership.secondaryOrgUnitIds ?? [])]
  for (const orgId of orgIds) {
    for (const scope of nearestBizScopeOfOrg(orgs, orgId)) {
      const cur = merged.get(scope.pharmaTenantId)
      if (!cur) {
        merged.set(scope.pharmaTenantId, { ...scope, varietyNames: [...scope.varietyNames], regionCodes: [...scope.regionCodes] })
        continue
      }
      // 多部门继承取并集（空数组 = 不收窄 = 全量，并集后仍为全量）
      merged.set(scope.pharmaTenantId, {
        pharmaTenantId: scope.pharmaTenantId,
        varietyNames: cur.varietyNames.length === 0 || scope.varietyNames.length === 0
          ? []
          : [...new Set([...cur.varietyNames, ...scope.varietyNames])],
        regionCodes: cur.regionCodes.length === 0 || scope.regionCodes.length === 0
          ? []
          : [...new Set([...cur.regionCodes, ...scope.regionCodes])],
      })
    }
  }
  return [...merged.values()]
}

/** 部门节点向上回溯最近一层配置了 bizScope 的祖先（含自身）；企业根缺省无 bizScope */
function nearestBizScopeOfOrg(orgs: PermOrg[], orgId: string): BizScopeItem[] {
  let current = orgs.find((o) => o.id === orgId)
  const guard = new Set<string>()
  while (current && !guard.has(current.id)) {
    guard.add(current.id)
    if (current.bizScope && current.bizScope.length > 0) return current.bizScope
    current = current.parentId ? orgs.find((o) => o.id === current!.parentId) : undefined
  }
  return []
}

/**
 * 租户权限矩阵过滤（角色详情页面矩阵与「全选全部页面」唯一口径）：
 * 只返回当前权限域 + 当前租户类型可配置的页面——药厂/服务商绝不可见软件服务方
 * 平台页（租户管理、菜单管理、合作关系监管、系统审计日志）及对方租户专属页面。
 */
export function filterResourcePagesForTenant(
  realm: AccessRealm,
  tenantKind: TenantKind | null,
): ResourcePage[] {
  return RESOURCE_PAGES.filter((p) => {
    if (p.realms && !p.realms.includes(realm)) return false
    if (tenantKind && p.tenantTypes && !p.tenantTypes.includes(tenantKind)) return false
    return true
  })
}

/**
 * 身份展示统一格式（2026-09-15 拍板）：`角色名称 · 所属部门`，
 * 例如「企业管理员 · 销售部」「业务主管 · 西北推广一部」。
 * 中点是展示分隔符，不是角色名称的一部分；顶部身份区、用户详情、
 * 组织直属人员、任务承接人等所有身份位置统一使用。
 */
export function identityLabel(roleName: string, orgName?: string): string {
  return orgName && orgName.trim() ? `${roleName} · ${orgName.trim()}` : roleName
}

export function orgChildren(orgs: PermOrg[], parentId?: string): PermOrg[] {
  if (!parentId) return orgs.filter((o) => !o.parentId)
  return orgs.filter((o) => o.parentId === parentId)
}

export function orgDescendantIds(orgs: PermOrg[], orgId: string): string[] {
  const ids = [orgId]
  const walk = (id: string) => {
    for (const child of orgs.filter((o) => o.parentId === id)) {
      ids.push(child.id)
      walk(child.id)
    }
  }
  walk(orgId)
  return ids
}

export function orgPathLabel(orgs: PermOrg[], orgId: string): string {
  const parts: string[] = []
  let current = orgs.find((o) => o.id === orgId)
  const guard = new Set<string>()
  while (current && !guard.has(current.id)) {
    guard.add(current.id)
    parts.unshift(current.name)
    current = current.parentId
      ? orgs.find((o) => o.id === current!.parentId)
      : undefined
  }
  return parts.join(" / ")
}

export function usersInSubtree(
  users: PermUser[],
  orgs: PermOrg[],
  orgId: string,
): PermUser[] {
  const ids = new Set(orgDescendantIds(orgs, orgId))
  return users.filter((u) => ids.has(u.orgId))
}

/** 可挂部门的企业节点类型：药厂根、服务商根、部门（2026-11 起服务商根下可建多级部门） */
export function isDeptParentType(type: PermOrg["type"]): boolean {
  return type === "pharma" || type === "provider" || type === "department"
}

/** 节点直属人员（不含下级部门） */
export function directUsers(users: PermUser[], orgId: string): PermUser[] {
  return users.filter((u) => u.orgId === orgId)
}

/** 用户最近一次角色授予/回收时间（人员列表「最近授权」列） */
export function latestAssignmentAt(
  assignments: RoleAssignment[],
  userId: string,
): string | undefined {
  const mine = assignments.filter(
    (a) => a.userId === userId && (a.grantedAt || a.revokedAt),
  )
  if (mine.length === 0) return undefined
  return mine.reduce((latest, a) => {
    const t = a.revokedAt ?? a.grantedAt
    return t > latest ? t : latest
  }, mine[0].revokedAt ?? mine[0].grantedAt)
}

/** 向上找企业实体根节点（软件服务方/药厂/服务商），用于「同企业」规则 */
export function enterpriseRootOf(
  orgs: PermOrg[],
  orgId: string,
): PermOrg | undefined {
  let current = orgs.find((o) => o.id === orgId)
  const guard = new Set<string>()
  while (current && !guard.has(current.id)) {
    guard.add(current.id)
    if (current.type === "platform" || current.type === "pharma" || current.type === "provider") {
      return current
    }
    current = current.parentId
      ? orgs.find((o) => o.id === current!.parentId)
      : undefined
  }
  return undefined
}

/**
 * 成员的主属部门是否已不在本企业组织树内（原部门被删除/裁撤）——
 * 用户管理据此显示「待分配」，组织架构企业根人数据此把待分配成员算进来。
 */
export function isMembershipUnassigned(
  orgs: PermOrg[],
  membership: TenantMembership | undefined,
  tenantRootId: string,
): boolean {
  if (!membership) return false
  return !orgDescendantIds(orgs, tenantRootId).includes(membership.orgUnitId)
}

/** 同一上级下是否已存在同名部门（新建/改名实时校验） */
export function sameLevelDeptNameExists(
  orgs: PermOrg[],
  parentId: string,
  name: string,
  excludeOrgId?: string,
): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  return orgs.some(
    (o) =>
      o.type === "department" &&
      o.parentId === parentId &&
      o.id !== excludeOrgId &&
      o.name.trim() === trimmed,
  )
}

export function validateDeptParent(
  orgs: PermOrg[],
  parentId: string,
  movingId?: string,
): { ok: boolean; error?: string } {
  const parent = orgs.find((o) => o.id === parentId)
  if (!parent) return { ok: false, error: "父节点不存在" }
  // 药厂/服务商企业根与部门均可挂下级部门（服务商多级部门树）；系统管理后台根也可挂
  const parentOk = isDeptParentType(parent.type) || parent.type === "platform"
  if (!parentOk) {
    return { ok: false, error: "部门只能挂在药厂、服务提供方或部门下（跨企业不可移动）" }
  }
  if (movingId) {
    const moving = orgs.find((o) => o.id === movingId)
    if (!moving) return { ok: false, error: "部门不存在" }
    if (moving.type !== "department") {
      return { ok: false, error: "只能调整部门节点的名称和上级" }
    }
    if (parentId === movingId) return { ok: false, error: "不能把部门挂到自己下面" }
    if (orgDescendantIds(orgs, movingId).includes(parentId)) {
      return { ok: false, error: "不能把部门挂到自己的下级下面" }
    }
  }
  return { ok: true }
}

/**
 * 被当前生效验收配置按名引用的部门：禁止改名/删除，并指明处理入口。
 * 组织架构改名与删除共用同一句文案，避免两处口径漂移。
 */
export function acceptanceDeptRefBlocker(orgName: string): string {
  return `「${orgName}」正被验收配置引用，请先到「执行链路配置」调整并发布`
}

/**
 * 部门删除前置检查（2026-10-28 组织架构改造）：企业根不可删；本部门及全部下级
 * 内仍有成员、仍有直接下级节点、或被业务配置（验收链等）按名引用时，删除被阻止。
 * 返回的每条 blocker 自带面向用户的处理提示；空数组 = 允许进入二次确认。
 */
export interface DeptDeleteBlocker {
  kind: "root" | "members" | "children" | "business-ref"
  message: string
  /** business-ref：可查看的引用位置（页面 · 配置项），供弹窗列出 */
  refs?: string[]
}

export function deptDeleteBlockers(input: {
  orgs: PermOrg[]
  memberships: TenantMembership[]
  orgId: string
  /** 业务配置当前引用的部门名集合（调用方从各配置页收集，如验收链配置） */
  businessRefDeptNames: string[]
}): DeptDeleteBlocker[] {
  const org = input.orgs.find((o) => o.id === input.orgId)
  if (!org) return [{ kind: "root", message: "部门不存在或已被删除，请刷新后重试" }]
  if (org.type !== "department") {
    return [{ kind: "root", message: "企业根节点不可删除（如需调整企业信息请联系软件服务方）" }]
  }
  const blockers: DeptDeleteBlocker[] = []
  const subtreeIds = new Set(orgDescendantIds(input.orgs, org.id))
  // 已离职 / 已移除同为终止态：不计入现有人数、也不阻止删除；冻结或停用账号仍计入
  const memberCount = input.memberships.filter(
    (m) => m.status !== "removed" && m.status !== "left" && subtreeIds.has(m.orgUnitId),
  ).length
  if (memberCount > 0) {
    blockers.push({
      kind: "members",
      message: `「${org.name}」及其下级仍有 ${memberCount} 名成员，请先调整这些成员的所属部门`,
    })
  }
  if (input.orgs.some((o) => o.parentId === org.id)) {
    blockers.push({
      kind: "children",
      message: `「${org.name}」存在下级部门，请先调整或删除下级部门`,
    })
  }
  if (input.businessRefDeptNames.includes(org.name)) {
    blockers.push({
      kind: "business-ref",
      message: acceptanceDeptRefBlocker(org.name),
      refs: [`执行链路配置 · 验收部门「${org.name}」`],
    })
  }
  return blockers
}

let idSeq = 100
export function nextId(prefix: string): string {
  idSeq += 1
  return `${prefix}-${idSeq}`
}

/**
 * 部门 id 生成（2026-11 组织架构整改）：取现有组织树（含运行时持久化节点）中
 * 同前缀的最大序号 +1，不依赖进程内自增计数器——刷新/重新登录后计数器归零也
 * 不会与已持久化部门撞 id，已存在部门及其关联数据不会被覆盖。
 */
export function nextOrgId(orgs: PermOrg[], prefix = "org-dept"): string {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`)
  let max = 100
  for (const org of orgs) {
    const hit = pattern.exec(org.id)
    if (!hit) continue
    const seq = Number(hit[1])
    if (Number.isFinite(seq) && seq > max) max = seq
  }
  return `${prefix}-${max + 1}`
}

export function nowStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
