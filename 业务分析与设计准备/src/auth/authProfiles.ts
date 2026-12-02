/**
 * 原型认证资料层：按 userId 保存「默认主角色 + 演示密码 + 扫码身份绑定」。
 * 只补充认证所需配置，不复制用户主数据（账号事实源仍是 PERM_USERS，
 * 角色事实源仍是 RoleAssignment），登录页也不得维护独立账号清单。
 */

import type { EnterpriseCodeEntry, QrIdentity } from "./authTypes"
import { PERM_USERS, PERM_ORGS } from "../data/permissions"
import { enterpriseRootOf } from "../data/permissions"

/** 演示环境统一固定密码（登录页明示，不作为真实安全能力；密码入口本期隐藏，代码保留） */
export const DEMO_PASSWORD = "demo123"

/**
 * 系统角色 id 集合（realm=PLATFORM 的全部预置角色，即软件服务方「贝医信息科技」侧）。
 * 仅作种子校验/兜底；
 * 运行时一律以 AuthPrincipal.realm 与 SysRole.realm 判定，不再按角色 id 集合推断。
 */
export const PLATFORM_ROLE_IDS = new Set(["role-sys-admin"])

/**
 * 企业编码登记表（原型口径：生产由贝医系统管理员在租户管理生成，8 位大写字母数字、
 * 排除易混字符 0/O、1/I、无业务语义；系统管理后台/药厂/服务商共用同一编号空间）。
 * 2026-09-15 拍板：一个企业只有一个主码，别名码全链路删除。
 * 软件服务方侧运行时新建租户的主码由 tenantRegistry 生成并即时并入解析。
 */
export const ENTERPRISE_CODES: EnterpriseCodeEntry[] = [
  { code: "M8QT3ZRN", enterpriseId: "org-platform", enabled: true },
  { code: "E9K4P7X2", enterpriseId: "org-pharma", enabled: true },
  { code: "W6HK2T9V", enterpriseId: "org-provider-east", enabled: true },
  { code: "F3JN7QX4", enterpriseId: "org-provider-smart", enabled: true },
]

export interface AuthProfile {
  userId: string
  password: string
  /**
   * 企业级成员状态（原型口径，不改 PERM_USERS.accountStatus 枚举）：
   * 待激活 = 首次短信登录放行并激活（内存态，刷新回到待激活为预期）；
   * 冻结 = 该企业内拒绝登录，不影响同一自然人在其他企业的身份。
   * 披露时点 = 验证码校验成功之后。
   */
  memberStatusByEnterprise?: Record<string /*enterpriseId*/, "pending_activation" | "frozen">
}

/**
 * 仅覆盖「预期可登录演示」的账号；未列出的账号登录时走通用校验：
 * 停用 / 无生效授权 / 过期 / 已回收 —— 拒绝并给出原因。
 * 2026-09-18 起不再维护 defaultRoleId：同企业多角色自动合并进同一会话（角色=权限集合）。
 */
export const AUTH_PROFILES: Record<string, AuthProfile> = {
  "u-wangmin": { userId: "u-wangmin", password: DEMO_PASSWORD },
  "u-shenyue": { userId: "u-shenyue", password: DEMO_PASSWORD },
  "u-lihang": { userId: "u-lihang", password: DEMO_PASSWORD },
  "u-zhaoning": { userId: "u-zhaoning", password: DEMO_PASSWORD },
  "u-chenwei": { userId: "u-chenwei", password: DEMO_PASSWORD },
  "u-liuyang": { userId: "u-liuyang", password: DEMO_PASSWORD },
  "u-yangming": { userId: "u-yangming", password: DEMO_PASSWORD },
  "u-huangfeng": { userId: "u-huangfeng", password: DEMO_PASSWORD },
  "u-lichen": { userId: "u-lichen", password: DEMO_PASSWORD },
  // 待激活新成员（东方恒业）：首次短信登录自动激活并 toast「账号已激活」
  "u-hejing": {
    userId: "u-hejing",
    password: DEMO_PASSWORD,
    memberStatusByEnterprise: { "org-provider-east": "pending_activation" },
  },
  // 企业级冻结演示：在东方恒业被冻结，百益制药身份不受影响
  "u-hanlei": {
    userId: "u-hanlei",
    password: DEMO_PASSWORD,
    memberStatusByEnterprise: { "org-provider-east": "frozen" },
  },
  // 服务商演示四态 · 终止合作了（孙琪：名下唯一可进入的康宁制药已停止合作，旧任务照常处理）
  "u-sunqi": { userId: "u-sunqi", password: DEMO_PASSWORD },
  // 服务商演示四态 · 准入审核中（唐悦：恒达推广管理员，已提交准入材料、等待百益审核）
  "u-rt-tangyue": { userId: "u-rt-tangyue", password: DEMO_PASSWORD },
}

/** 演示账号按其使用的后台身份分组。手机号和企业码只用于登录与切换。 */
export const DEMO_ACCOUNT_GROUPS = [
  { key: "platform", label: "软件服务方", roleName: "系统管理员" },
  { key: "pharma", label: "药厂", roleName: "企业管理员" },
  { key: "provider", label: "服务提供方", roleName: "服务提供方管理员" },
] as const

type DemoAccountGroupKey = (typeof DEMO_ACCOUNT_GROUPS)[number]["key"]
type DemoAccountStatus = "未准入" | "准入审核中" | "已准入" | "已停止合作" | "首次激活" | "登录被拦截"

export interface DemoAccountHint {
  userId: string
  account: string
  name: string
  orgName: string
  group: DemoAccountGroupKey
  /** 该账号用于演示的状态。 */
  demoStatus?: DemoAccountStatus
  enterpriseCode: string
  phone: string
}

export const DEMO_ACCOUNT_HINTS: DemoAccountHint[] = [
  { userId: "u-wangmin", account: "wangmin", name: "王敏", orgName: "贝医信息科技", group: "platform", enterpriseCode: "M8QT3ZRN", phone: "13901350101" },
  { userId: "u-shenyue", account: "shenyue", name: "沈悦", orgName: "百益制药", group: "pharma", enterpriseCode: "E9K4P7X2", phone: "13901350121" },
  { userId: "u-zhaoning", account: "zhaoning", name: "赵宁", orgName: "百益制药", group: "pharma", enterpriseCode: "E9K4P7X2", phone: "13901350103" },
  { userId: "u-rt-zhouting", account: "rt-zhouting", name: "周婷", orgName: "云杏生物医药有限公司", group: "pharma", demoStatus: "首次激活", enterpriseCode: "R8NV3KQ2", phone: "13809120116" },
  // 无准入、审核中、合作中、已停止合作四个场景按服务提供方身份进入演示。
  { userId: "u-rt-linxiaoyun", account: "rt-linxiaoyun", name: "林晓芸", orgName: "瑞行推广服务有限公司", group: "provider", demoStatus: "未准入", enterpriseCode: "T6KW4ZQP", phone: "13809120118" },
  { userId: "u-rt-tangyue", account: "rt-tangyue", name: "唐悦", orgName: "恒达推广服务有限公司", group: "provider", demoStatus: "准入审核中", enterpriseCode: "D2XV6RZL", phone: "13809120121" },
  { userId: "u-huangfeng", account: "huangfeng", name: "黄峰", orgName: "东方恒业推广有限公司", group: "provider", demoStatus: "已准入", enterpriseCode: "W6HK2T9V", phone: "13809120107" },
  { userId: "u-sunqi", account: "sunqi", name: "孙琪", orgName: "东方恒业推广有限公司", group: "provider", demoStatus: "已停止合作", enterpriseCode: "W6HK2T9V", phone: "13809120115" },
  { userId: "u-hanlei", account: "hanlei", name: "韩磊", orgName: "东方恒业推广有限公司", group: "provider", demoStatus: "登录被拦截", enterpriseCode: "W6HK2T9V", phone: "13809120114" },
]

/**
 * 服务专员名下的服务药厂不在本文件静态维护：可进入药厂由 cooperationModel
 * 实时派生（员工被授予 ∧ 合作关系存在 ∧ 药厂对服务商业务授权有效）。
 * 状态口径：status = 合作语义（active 合作中 / stopped 已停止合作，两者都可进入）；
 * blockedKind = 硬阻断（无合作关系、业务授权撤销、未分配范围）；warningKind = 备案类警告
 * （不阻断进入，仅拦学术拜访）。员工可处理药厂的唯一配置入口 =
 * 「角色与数据范围」页的「已授权成员」页签（pharmaTenantIds / varietyNames）。
 */

/**
 * 模拟的外部扫码身份池（真实产品分别来自企业微信通讯录与微信开放平台 unionid）。
 * 未绑定身份演示「联系管理员完成绑定」；绑定到停用/过期账号的身份演示登录阻断。
 */
export const QR_IDENTITIES: QrIdentity[] = [
  // 企业微信
  { id: "wm-chenwei", source: "wecom", label: "陈伟 · 东方恒业（企业微信）", detail: "userid: CHEN_WEI", userId: "u-chenwei" },
  { id: "wm-wangmin", source: "wecom", label: "王敏 · 贝医信息（企业微信）", detail: "userid: WANG_MIN", userId: "u-wangmin", roleId: "role-sys-admin" },
  { id: "wm-zhaoning", source: "wecom", label: "赵宁 · 百益制药（企业微信）", detail: "userid: ZHAO_NING", userId: "u-zhaoning" },
  { id: "wm-unbound", source: "wecom", label: "外部成员（未绑定系统账号）", detail: "userid: EXTERNAL_9527" },
  // 微信开放平台
  { id: "wx-lihang", source: "wechat", label: "李航（微信）", detail: "unionid: oX9…-LH", userId: "u-lihang", roleId: "role-custom-region-sales" },
  { id: "wx-yangming", source: "wechat", label: "杨明（微信）", detail: "unionid: oX9…-YM", userId: "u-yangming" },
  { id: "wx-wuchao", source: "wechat", label: "吴超（微信）", detail: "unionid: oX9…-WC", userId: "u-wuchao" },
  { id: "wx-unbound", source: "wechat", label: "微信用户（未绑定系统账号）", detail: "unionid: oX9…-UN" },
]

export function enterpriseNameOfOrg(orgId: string): { id: string; name: string } {
  const root = enterpriseRootOf(PERM_ORGS, orgId)
  return { id: root?.id ?? "org-platform", name: root?.name ?? "贝医信息科技" }
}

const ENTERPRISE_TYPE_LABEL: Record<string, string> = {
  platform: "软件服务方",
  pharma: "药厂",
  provider: "服务提供方",
}

/** 企业根节点（含类型文案）：登录身份选择器展示「企业类型」用 */
export function enterpriseOfOrg(orgId: string): { id: string; name: string; type: string } {
  const root = enterpriseRootOf(PERM_ORGS, orgId)
  return {
    id: root?.id ?? "org-platform",
    name: root?.name ?? "贝医信息科技",
    type: ENTERPRISE_TYPE_LABEL[root?.type ?? "platform"] ?? "软件服务方",
  }
}

export function findUserById(userId: string) {
  return PERM_USERS.find((u) => u.id === userId)
}
