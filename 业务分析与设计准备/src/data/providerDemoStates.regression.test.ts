/**
 * 服务商演示四态账号回归（2026-12-01）：服务商侧演示账号只保留四种合作状态，
 * 每个账号必须真实落在对应状态——种子数据或演示清单任一方改动破坏对应关系时在此失败。
 *   ① 没准入      林晓芸 · 瑞行推广   （无合作关系、无在途准入任务）
 *   ② 准入审核中  唐悦 · 恒达推广     （有「审核中」在途任务、尚无合作关系）
 *   ③ 准入合作了  黄峰 · 东方恒业     （名下恰 1 家可进入且合作中 → 业务页自动选中）
 *   ④ 终止合作了  孙琪 · 东方恒业     （名下恰 1 家可进入且已停止合作 → 可进入、旧任务继续）
 */
import { beforeAll, describe, expect, it } from "vitest"
import { authGateway } from "../auth/mockGateway"
import { DEMO_ACCOUNT_GROUPS, DEMO_ACCOUNT_HINTS, DEMO_PASSWORD } from "../auth/authProfiles"
import { enterablePharma } from "../auth/authTypes"
import { latestRelationshipsOfProvider, resetCooperationModel, visiblePharmasForUser } from "./cooperationModel"
import { resolveEnterpriseByCode } from "./tenantRegistry"
import { seedRecords } from "../context/VendorAccessContext"
import { providerAdmissionStateOf } from "../pages/vendor-access/providerAdmission"

const EAST = "org-provider-east"
const RUIXING = "org-rt-ruixing"
const HENGDA = "org-rt-hengda"

beforeAll(() => {
  // vitest.setup 只垫了 localStorage；网关的模拟时延走 window.setTimeout
  ;(window as unknown as { setTimeout: (fn: () => void, ms?: number) => ReturnType<typeof setTimeout> }).setTimeout =
    (fn, ms) => setTimeout(fn, ms)
})

describe("演示账号准入、合作及登录状态", () => {
  it("三类身份共用一份名单，只标注准入、合作、激活和登录拦截", () => {
    expect(DEMO_ACCOUNT_GROUPS.map((g) => g.label)).toEqual(["软件服务方", "药厂", "服务提供方"])
    expect(DEMO_ACCOUNT_GROUPS.find((g) => g.key === "provider")?.roleName).toBe("服务提供方管理员")
    expect(DEMO_ACCOUNT_HINTS.filter((hint) => hint.demoStatus).map(({ account, demoStatus }) => [account, demoStatus])).toEqual([
      ["rt-zhouting", "首次激活"],
      ["rt-linxiaoyun", "未准入"],
      ["rt-tangyue", "准入审核中"],
      ["huangfeng", "已准入"],
      ["sunqi", "已停止合作"],
      ["hanlei", "登录被拦截"],
    ])
  })

  it("① 没准入（林晓芸 · 瑞行推广）：无合作关系、无在途准入任务，可正常登录", async () => {
    expect(latestRelationshipsOfProvider(RUIXING)).toEqual([])
    expect(providerAdmissionStateOf(RUIXING, seedRecords()).phase).toBe("none")
    const res = await authGateway.loginPassword({ account: "rt-linxiaoyun", password: DEMO_PASSWORD, workspaceId: RUIXING })
    expect(res.ok).toBe(true)
  })

  it("② 准入审核中（唐悦 · 恒达推广）：有「审核中」在途任务、尚无合作关系，企业码可解析且可登录", async () => {
    expect(resolveEnterpriseByCode("D2XV6RZL")?.enterpriseId).toBe(HENGDA)
    expect(latestRelationshipsOfProvider(HENGDA)).toEqual([])
    const state = providerAdmissionStateOf(HENGDA, seedRecords())
    expect(state.phase).toBe("pending")
    expect(state.inflight.map((t) => `${t.pharmaName}:${t.status}`)).toEqual(["百益制药:审核中"])
    const res = await authGateway.loginPassword({ account: "rt-tangyue", password: DEMO_PASSWORD, workspaceId: HENGDA })
    if (!res.ok) throw new Error(res.failure.message)
    const p = res.session.principal
    if (p.realm !== "TENANT") throw new Error("应为租户身份")
    expect(p.tenantKind).toBe("provider")
    expect(p.roleIds).toEqual(["role-provider-admin"])
  })

  it("③ 准入合作了（黄峰 · 东方恒业）：名下恰 1 家可进入且合作中 → 打开业务页自动选中", () => {
    resetCooperationModel()
    const pharmas = visiblePharmasForUser("u-huangfeng", EAST)
    const enterable = pharmas.filter((p) => enterablePharma(p))
    expect(enterable).toHaveLength(1)
    expect(enterable[0]!.status).toBe("active")
  })

  it("④ 终止合作了（孙琪 · 东方恒业）：名下恰 1 家可进入且已停止合作 → 仍可进入", () => {
    resetCooperationModel()
    const pharmas = visiblePharmasForUser("u-sunqi", EAST)
    const enterable = pharmas.filter((p) => enterablePharma(p))
    expect(enterable).toHaveLength(1)
    expect(enterable[0]!.status).toBe("stopped")
    expect(enterable[0]!.blockedKind).toBeUndefined()
  })
})
