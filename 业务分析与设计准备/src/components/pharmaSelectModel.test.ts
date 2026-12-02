/**
 * 服务商选药厂纯逻辑模型 · 单测（极简收口版 2026-12-01）
 * 覆盖：
 *   1. 合作状态极简二态（「合作中」/「已停止合作」，不混排个人备案警告、不拼接内部停用备注）；
 *   2. 0 家可进入的根因三情形（无合作药厂 / 未分配服务药厂 / 暂无可用合作药厂）；
 *   3. 门禁分支派生（active 含 canSwitch、auto、pick 仅含可进入合作药厂、empty）；
 *   4. 受控页面判定。
 */
import { describe, expect, it } from "vitest"
import type { ServingPharma, TenantPrincipal } from "../auth/authTypes"
import { enterablePharma } from "../auth/authTypes"
import {
  classifyNoPharmaState,
  needsPharmaScope,
  noPharmaStateOf,
  pharmaGuardPhaseOf,
  pharmaStateMeta,
  staleSelectionNotice,
} from "./pharmaSelectModel"
import {
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  resetCooperationModel,
  revokeBusinessAuth,
  visiblePharmasForUser,
} from "../data/cooperationModel"

const pharma = (partial: Partial<ServingPharma> & Pick<ServingPharma, "id" | "name">): ServingPharma => ({
  status: "active",
  ...partial,
})

const BAIYI = pharma({ id: "org-pharma", name: "百益制药" })
const HUAKANG = pharma({ id: "org-pharma-huakang", name: "华康医药", warningKind: "filing_pending" })
const KANGNING = pharma({ id: "org-pharma-kangning", name: "康宁制药", status: "stopped", pausedReason: "协议到期" })
const ZEKANG = pharma({ id: "org-pharma-zekang", name: "泽康生物", blockedKind: "no_valid_variety" })

describe("pharmaStateMeta · 极简合作状态二态口径", () => {
  it("合作中药厂统一展示「合作中」（个人备案状态不篡改企业合作标签）", () => {
    expect(pharmaStateMeta(BAIYI)).toEqual({ tag: "合作中", tone: "ok", tip: "" })
    expect(pharmaStateMeta(HUAKANG)).toEqual({ tag: "合作中", tone: "ok", tip: "" })
  })

  it("已停止合作药厂统一展示「已停止合作」，不拼接内部停用备注，且不阻断进入", () => {
    const meta = pharmaStateMeta(KANGNING)
    expect(meta).toEqual({ tag: "已停止合作", tone: "muted", tip: "" })
    expect(enterablePharma(KANGNING)).toBe(true)
  })

  it("不可进入记录归类为 block，供底层识别", () => {
    const blocked = pharmaStateMeta(ZEKANG)
    expect(blocked.tone).toBe("block")
    expect(enterablePharma(ZEKANG)).toBe(false)
  })
})

describe("classifyNoPharmaState · 0 家可进入按根因给简洁空态", () => {
  it("情形 A：本服务商尚无任何合作药厂 → 引导去服务提供方准入", () => {
    const state = classifyNoPharmaState({ pharmas: [], hasRelationship: false, grantedEmpty: true })
    expect(state.kind).toBe("no_relationship")
    expect(state.title).toBe("暂无合作药厂")
    expect(state.description).toContain("服务提供方准入")
  })

  it("情形 B：有合作药厂但当前员工未获分配药厂范围 → 引导找管理员", () => {
    const state = classifyNoPharmaState({ pharmas: [], hasRelationship: true, grantedEmpty: true })
    expect(state.kind).toBe("no_scope")
    expect(state.title).toBe("尚未分配服务药厂")
    expect(state.description).toContain("无需重新登录")
  })

  it("情形 C：名下合作药厂暂无有效品种授权 → 说明授权生效后即可进入", () => {
    const state = classifyNoPharmaState({ pharmas: [ZEKANG], hasRelationship: true, grantedEmpty: false })
    expect(state.kind).toBe("all_blocked")
    expect(state.title).toBe("暂无可用的合作药厂")
    expect(state.description).toContain("无需重新登录")
  })

  it("noPharmaStateOf：数据层现查——黄峰仅负责百益，百益撤销全部品种授权后落入情形 C", () => {
    resetCooperationModel()
    expect(visiblePharmasForUser("u-huangfeng", "org-provider-east").some((p) => enterablePharma(p))).toBe(true)

    for (const auth of authorizationsOfRelationship("rel-baiyi-east")) {
      if (auth.kind === "variety" && businessAuthRuntimeStatus(auth) === "active") {
        expect(revokeBusinessAuth(auth.id, "品种授权全部撤销", "李航").ok).toBe(true)
      }
    }
    const after = noPharmaStateOf("u-huangfeng", "org-provider-east")
    expect(after.kind).toBe("all_blocked")
  })
})

describe("pharmaGuardPhaseOf · 门禁分支派生", () => {
  const base = { hasRelationship: true, grantedEmpty: false }

  it("分支 1：已选且可进入药厂 ≥ 2 家 → active 且 canSwitch=true", () => {
    const phase = pharmaGuardPhaseOf({ ...base, current: { id: BAIYI.id, name: BAIYI.name }, pharmas: [BAIYI, HUAKANG] })
    expect(phase).toEqual({ kind: "active", target: BAIYI, canSwitch: true })
  })

  it("分支 1：已选且仅 1 家可进入（含已停止合作）→ active 且 canSwitch=false（隐藏多余切换按钮）", () => {
    const phase = pharmaGuardPhaseOf({ ...base, current: { id: KANGNING.id, name: KANGNING.name }, pharmas: [KANGNING, ZEKANG] })
    expect(phase).toEqual({ kind: "active", target: KANGNING, canSwitch: false })
  })

  it("分支 2：已选药厂失效 → 不再显示旧厂数据，落入未选中态并记录 stale", () => {
    const revoked = { ...BAIYI, blockedKind: "no_valid_variety" as const }
    const phase = pharmaGuardPhaseOf({ ...base, current: { id: BAIYI.id, name: BAIYI.name }, pharmas: [revoked, HUAKANG, KANGNING] })
    expect(phase.kind).toBe("pick")
    if (phase.kind !== "pick") return
    expect(phase.options.map((p) => p.id)).toEqual(["org-pharma-huakang", "org-pharma-kangning"])
    expect(phase.stale).toEqual({ id: BAIYI.id, name: BAIYI.name })
    expect(staleSelectionNotice(phase.stale)).toContain("百益制药")
  })

  it("分支 3：未选且可进入恰 1 家 → auto", () => {
    const phase = pharmaGuardPhaseOf({ ...base, pharmas: [KANGNING, ZEKANG] })
    expect(phase).toEqual({ kind: "auto", target: KANGNING })
  })

  it("分支 4：未选且可进入 ≥ 2 家 → pick（只保留可进入合作药厂，不混排禁用废卡）", () => {
    const phase = pharmaGuardPhaseOf({ ...base, pharmas: [BAIYI, HUAKANG, KANGNING, ZEKANG] })
    expect(phase.kind).toBe("pick")
    if (phase.kind !== "pick") return
    expect(phase.options.map((p) => p.id)).toEqual([BAIYI.id, HUAKANG.id, KANGNING.id])
    expect(phase.stale).toBeUndefined()
  })

  it("分支 5：可进入 0 家 → empty 并带根因", () => {
    const phase = pharmaGuardPhaseOf({ ...base, pharmas: [ZEKANG] })
    expect(phase.kind).toBe("empty")
    if (phase.kind !== "empty") return
    expect(phase.state.kind).toBe("all_blocked")

    const noScope = pharmaGuardPhaseOf({ hasRelationship: true, grantedEmpty: true, pharmas: [] })
    expect(noScope.kind === "empty" && noScope.state.kind).toBe("no_scope")
  })
})

describe("needsPharmaScope · 只有服务商的药厂业务页需要门禁", () => {
  const provider: TenantPrincipal = {
    realm: "TENANT",
    userId: "u-yangming",
    name: "杨明",
    account: "yangming",
    phone: "13809120106",
    orgId: "org-group-3",
    orgName: "华东推广部",
    workspaceId: "org-provider-east",
    tenantId: "org-provider-east",
    tenantName: "东方恒业推广有限公司",
    tenantKind: "provider",
    membershipId: "mb-08",
    roleIds: ["role-specialist"],
    roleNames: ["服务专员"],
    effectiveAssignmentIds: ["g-07"],
    dataScopeSummary: "测试",
    perspective: "服务提供商",
  }
  const pharmaPrincipal = { ...provider, tenantKind: "pharma" as const }

  it("服务商：任务执行 / 医院拜访 / 团队评价 / 导出需要门禁；工作台、企业管理与合作与授权页不需要", () => {
    for (const page of ["task-dispatch", "hospital-visits", "performance-team", "biz-detail-export"] as const) {
      expect(needsPharmaScope(provider, page)).toBe(true)
    }
    for (const page of ["dashboard", "performance-settings", "rep-filing", "vendor-access", "provider-cooperation", "provider-variety-auth", "rep-maintenance", "org-structure", "user-manage", "roles", "audit-log"] as const) {
      expect(needsPharmaScope(provider, page)).toBe(false)
    }
  })

  it("药厂 / 平台 / 空会话一律不介入", () => {
    expect(needsPharmaScope(pharmaPrincipal, "task-dispatch")).toBe(false)
    expect(needsPharmaScope(null, "task-dispatch")).toBe(false)
    const platform = { realm: "PLATFORM" as const } as unknown as TenantPrincipal
    expect(needsPharmaScope(platform, "task-dispatch")).toBe(false)
  })
})
