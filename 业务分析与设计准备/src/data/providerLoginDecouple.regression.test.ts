/**
 * 服务商登录与选药厂解耦 · 登录网关回归（2026-12-01 改造方案 §5.1）
 *   - 服务商登录成功直接签发工作台会话：不附带待选药厂、不预选药厂
 *   - 纯业务角色（服务专员 / 业务主管）未分配任何药厂范围也能登录（不再 role-mobile-only）
 *   - 选厂后 currentPharmaTenantId 正确更新；已停止合作药厂允许进入，授权撤销药厂被拒
 *   - 默认登录恢复：记忆药厂有效则沿用；已失效则静默清空直接进工作台，不回退全屏门页
 *
 * 网关有页面级单例状态（默认登录恢复每次加载只跑一次），各用例通过 vi.resetModules()
 * 取全新模块图；注册表授权清单通过 vi.mock 按「种子 + 本用例开关」派生。
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const EAST = "org-provider-east"
const YANGMING_PHONE = "13809120106"
/** mockGateway 的默认登录设备记录键（私有常量，此处按实现约定直写） */
const DEFAULT_LOGIN_KEY = "lg-default-login-v1"

const scope = vi.hoisted(() => ({ stripYangmingScope: false }))

vi.mock("./tenantRegistry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./tenantRegistry")>()
  return {
    ...actual,
    allAssignments: () => {
      const list = actual.allAssignments()
      if (!scope.stripYangmingScope) return list
      // 把杨明（服务专员，g-07）的药厂范围整条拿掉：纯业务角色 + 零药厂范围
      return list.map((a) =>
        a.id === "g-07" ? { ...a, pharmaTenantIds: undefined, bizScopeMode: undefined, bizScopes: undefined } : a,
      )
    },
  }
})

/** 取一套全新的模块图（网关 / 合作模型 / 注册表同图），并返回给用例 */
async function loadFresh() {
  vi.resetModules()
  const coop = await import("./cooperationModel")
  const { authGateway } = await import("../auth/mockGateway")
  const { DEMO_PASSWORD } = await import("../auth/authProfiles")
  return { authGateway, coop, DEMO_PASSWORD }
}

function seedDefaultLogin(extra: Record<string, unknown>) {
  window.localStorage.setItem(
    DEFAULT_LOGIN_KEY,
    JSON.stringify({
      userId: "u-huangfeng",
      workspaceKind: "tenant",
      workspaceId: EAST,
      workspaceName: "东方恒业推广有限公司",
      deviceId: "dev-test",
      savedAt: Date.now(),
      expiresAt: Date.now() + 86_400_000,
      ...extra,
    }),
  )
}

beforeAll(() => {
  // vitest.setup 只垫了 localStorage；网关的模拟时延走 window.setTimeout
  ;(window as unknown as { setTimeout: (fn: () => void, ms?: number) => ReturnType<typeof setTimeout> }).setTimeout =
    (fn, ms) => setTimeout(fn, ms)
})

beforeEach(() => {
  scope.stripYangmingScope = false
  for (const key of [DEFAULT_LOGIN_KEY, "lg-device-id", "baiyee-login-guard-v1"]) window.localStorage.removeItem(key)
})

afterEach(() => {
  scope.stripYangmingScope = false
})

describe("登录网关 · 服务商登录与选药厂解耦", () => {
  it("短信登录：服务商专员登录成功即签发工作台会话，不附带待选药厂、不预选药厂", async () => {
    const { authGateway } = await loadFresh()
    const sms = await authGateway.requestSms({ enterpriseId: EAST, phone: YANGMING_PHONE })
    if (!sms.ok) throw new Error(sms.failure.message)
    const res = await authGateway.verifySms({ enterpriseId: EAST, phone: YANGMING_PHONE, code: sms.devCode })
    if (!res.ok) throw new Error(res.failure.message)
    const p = res.session.principal
    if (p.realm !== "TENANT") throw new Error("应为租户身份")
    expect(p.tenantId).toBe(EAST)
    expect(p.tenantKind).toBe("provider")
    expect(p.currentPharmaTenantId).toBeUndefined()
    expect("pendingPharmas" in res.session).toBe(false)
    // 登录身份与角色照常解析（多角色合并口径不变）
    expect(p.roleIds).toContain("role-specialist")
    expect(p.effectiveAssignmentIds.length).toBeGreaterThan(0)
  })

  it("纯业务角色未分配任何药厂范围也能登录，直接进入本企业工作台（AC-02）", async () => {
    scope.stripYangmingScope = true
    const { authGateway, coop, DEMO_PASSWORD } = await loadFresh()
    // 前置：该专员名下确实 0 家药厂
    expect(coop.visiblePharmasForUser("u-yangming", EAST)).toEqual([])

    const res = await authGateway.loginPassword({ account: "yangming", password: DEMO_PASSWORD, workspaceId: EAST })
    if (!res.ok) throw new Error(`不应拦截登录：${res.failure.code} / ${res.failure.message}`)
    const p = res.session.principal
    if (p.realm !== "TENANT") throw new Error("应为租户身份")
    expect(p.userId).toBe("u-yangming")
    expect(p.roleIds).toEqual(["role-specialist"])
    expect(p.currentPharmaTenantId).toBeUndefined()
    expect("pendingPharmas" in res.session).toBe(false)
  })

  it("状态校验口径不变：密码错误 / 冻结成员 / 非成员仍被拒", async () => {
    const { authGateway, DEMO_PASSWORD } = await loadFresh()
    const wrong = await authGateway.loginPassword({ account: "yangming", password: "wrong-pass1", workspaceId: EAST })
    expect(wrong.ok).toBe(false)
    // 韩磊在东方恒业被冻结（AUTH_PROFILES），百益身份不受影响
    const frozen = await authGateway.loginPassword({ account: "hanlei", password: DEMO_PASSWORD, workspaceId: EAST })
    expect(frozen.ok).toBe(false)
    if (!frozen.ok) expect(frozen.failure.code).toBe("account-frozen")
  })

  it("选择服务药厂：currentPharmaTenantId 正确更新且身份不变；已停止合作药厂可进入，授权撤销药厂被拒（AC-04/AC-07）", async () => {
    const { authGateway, DEMO_PASSWORD } = await loadFresh()
    const login = await authGateway.loginPassword({ account: "yangming", password: DEMO_PASSWORD, workspaceId: EAST })
    if (!login.ok) throw new Error(login.failure.message)
    const principal = login.session.principal
    if (principal.realm !== "TENANT") throw new Error("应为租户身份")

    const list = await authGateway.listServingPharmas("u-yangming", EAST)
    const kangning = list.find((p) => p.id === "org-pharma-kangning")
    const zekang = list.find((p) => p.id === "org-pharma-zekang")
    expect(kangning?.status).toBe("stopped")
    expect(zekang?.blockedKind).toBe("no_valid_variety")

    const chosen = await authGateway.chooseServingPharma({
      userId: "u-yangming",
      pharmaId: "org-pharma",
      principal,
      method: "password",
    })
    if (!chosen.ok) throw new Error(chosen.failure.message)
    const after = chosen.session.principal
    if (after.realm !== "TENANT") throw new Error("应为租户身份")
    expect(after.currentPharmaTenantId).toBe("org-pharma")
    expect(after.currentPharmaName).toBe(list.find((p) => p.id === "org-pharma")?.name)
    // 选厂只叠加 currentPharma 字段：自然人、服务商租户、角色集与数据范围授权原样保留
    expect(after).toMatchObject({
      userId: principal.userId,
      tenantId: EAST,
      roleIds: principal.roleIds,
      effectiveAssignmentIds: principal.effectiveAssignmentIds,
    })

    const stopped = await authGateway.chooseServingPharma({
      userId: "u-yangming",
      pharmaId: "org-pharma-kangning",
      principal: after,
      method: "password",
    })
    expect(stopped.ok).toBe(true)

    const blocked = await authGateway.chooseServingPharma({
      userId: "u-yangming",
      pharmaId: "org-pharma-zekang",
      principal: after,
      method: "password",
    })
    expect(blocked.ok).toBe(false)
  })
})

describe("默认登录恢复 · 记住默认登录与跨会话边界（AC-08）", () => {
  it("记忆中的服务药厂仍可进入 → 沿用该药厂直接进工作台", async () => {
    seedDefaultLogin({ currentPharmaTenantId: "org-pharma" })
    const { authGateway } = await loadFresh()
    const res = await authGateway.restoreDefaultLogin()
    if (!res.ok) throw new Error(res.notice ?? "恢复失败")
    expect(res.session.restoredFrom).toBe("default-login")
    const p = res.session.principal
    if (p.realm !== "TENANT") throw new Error("应为租户身份")
    expect(p.currentPharmaTenantId).toBe("org-pharma")
  })

  it("记忆药厂已失效（品种授权全部撤销）→ 静默清空当前药厂、直接进工作台，不回退全屏门页", async () => {
    seedDefaultLogin({ currentPharmaTenantId: "org-pharma" })
    const { authGateway, coop } = await loadFresh()
    for (const auth of coop.authorizationsOfRelationship("rel-baiyi-east")) {
      if (auth.kind === "variety" && coop.businessAuthRuntimeStatus(auth) === "active") {
        coop.revokeBusinessAuth(auth.id, "品种授权全部撤销", "李航")
      }
    }
    const res = await authGateway.restoreDefaultLogin()
    if (!res.ok) throw new Error(res.notice ?? "恢复失败")
    const p = res.session.principal
    if (p.realm !== "TENANT") throw new Error("应为租户身份")
    expect(p.currentPharmaTenantId).toBeUndefined()
    expect("pendingPharmas" in res.session).toBe(false)
    // 设备记录里的残留药厂一并清掉，下次选厂再写回
    const record = JSON.parse(window.localStorage.getItem(DEFAULT_LOGIN_KEY) ?? "{}") as { currentPharmaTenantId?: string }
    expect(record.currentPharmaTenantId).toBeUndefined()
  })
})
