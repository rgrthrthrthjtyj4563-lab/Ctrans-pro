/**
 * 合作模型 · 二态收口（合作中 / 已停止）与发包闸门单元测试（2026-12-01 变更单）
 */
import { beforeEach, describe, expect, it } from "vitest"
import {
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  checkProviderDispatchable,
  effectiveProviderAuthRows,
  getCooperationSnapshot,
  grantBusinessAuth,
  grantablePharmasForProvider,
  hasActiveAuthorization,
  importRelationshipsBatch,
  latestRelationshipsOfPharma,
  latestRelationshipsOfProvider,
  relationshipSourceLabel,
  resetCooperationModel,
  resumeRelationship,
  revokeBusinessAuth,
  servingScopeOfPrincipal,
  stopRelationship,
  updateBusinessAuth,
  visiblePharmasForUser,
} from "./cooperationModel"
import { enterablePharma, type TenantPrincipal } from "../auth/authTypes"
import { allAssignments } from "./tenantRegistry"

const PHARMA = "org-pharma"
const HUAKANG = "org-pharma-huakang"
const EAST = "org-provider-east" // 种子：与百益、华康均 active
const SMART = "org-provider-smart" // 种子：与百益 active
const TAIHE = "org-rt-taihe" // 种子：与百益 active

beforeEach(() => {
  resetCooperationModel()
})

describe("relationshipSourceLabel · 来源展示口径", () => {
  it("manual=外部准入 / access（含缺省）=平台准入", () => {
    expect(relationshipSourceLabel("manual")).toBe("外部准入")
    expect(relationshipSourceLabel("access")).toBe("平台准入")
    expect(relationshipSourceLabel(undefined)).toBe("平台准入")
  })
})

describe("importRelationshipsBatch · 外部已准入整批导入", () => {
  it("已合作中方向被拦截：整批不写入", () => {
    const before = getCooperationSnapshot().relationships.length
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: EAST }],
      actor: "李航",
      importBatchId: "imp-test-2",
      declaration: "声明",
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain("无需重复导入")
    expect(getCooperationSnapshot().relationships.length).toBe(before)
  })

  it("已停止方向被拦截并引导恢复合作（不重建重复记录）", () => {
    stopRelationship("rel-baiyi-east", "协议待续签", "李航")
    const before = getCooperationSnapshot().relationships.length
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: EAST }],
      actor: "李航",
      importBatchId: "imp-test-3",
      declaration: "声明",
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain("恢复合作")
    expect(getCooperationSnapshot().relationships.length).toBe(before)
  })

  it("空名单 / 空声明拒绝", () => {
    expect(
      importRelationshipsBatch({ pharmaTenantId: PHARMA, rows: [], actor: "a", importBatchId: "x", declaration: "d" }).ok,
    ).toBe(false)
    expect(
      importRelationshipsBatch({ pharmaTenantId: PHARMA, rows: [{ providerTenantId: TAIHE }], actor: "a", importBatchId: "x", declaration: " " }).ok,
    ).toBe(false)
  })
})

describe("合作关系二态收口（合作中 / 已停止）与发包闸门验收场景", () => {
  it("停止合作只改状态不撤权，恢复后按当前有效授权重新参与发包；单独撤销的品种恢复后仍无效", () => {
    const activeBefore = authorizationsOfRelationship("rel-baiyi-east").filter(
      (a) => a.kind === "variety" && businessAuthRuntimeStatus(a) === "active",
    )
    expect(activeBefore.length).toBeGreaterThan(0)

    // 停止合作：不撤销授权
    const stopRes = stopRelationship("rel-baiyi-east", "暂停发包", "李航")
    expect(stopRes.ok).toBe(true)
    const relAfterStop = getCooperationSnapshot().relationships.find((r) => r.id === "rel-baiyi-east")!
    expect(relAfterStop.status).toBe("stopped")
    expect(relAfterStop.statusLogs?.[0]?.action).toBe("stopped")

    const activeAfterStop = authorizationsOfRelationship("rel-baiyi-east").filter(
      (a) => a.kind === "variety" && businessAuthRuntimeStatus(a) === "active",
    )
    expect(activeAfterStop.length).toBe(activeBefore.length)

    // 停止期间：发包筛选不含甲（东方恒业），仅含乙（智联等）；提交二次复核拦截甲
    const baiyiDispatchRows = effectiveProviderAuthRows(PHARMA)
    expect(baiyiDispatchRows.some((r) => r.providerTenantId === EAST)).toBe(false)
    expect(baiyiDispatchRows.some((r) => r.providerTenantId === SMART)).toBe(true)

    const checkEast = checkProviderDispatchable(PHARMA, EAST)
    expect(checkEast.ok).toBe(false)
    expect(checkEast.error).toBe("与该服务提供方的合作已停止，请重新选择服务提供方")

    // 跨药厂隔离：百益停止东方恒业，不影响华康向东方恒业发包
    const huakangDispatchRows = effectiveProviderAuthRows(HUAKANG)
    expect(huakangDispatchRows.some((r) => r.providerTenantId === EAST)).toBe(true)
    expect(checkProviderDispatchable(HUAKANG, EAST).ok).toBe(true)

    // 停止期间单独撤销某项品种授权，并可独立新增/编辑授权
    const revokedTarget = activeAfterStop[0]!
    expect(revokeBusinessAuth(revokedTarget.id, "单独下线该品种", "李航").ok).toBe(true)
    expect(
      grantBusinessAuth({
        relationshipId: "rel-baiyi-east",
        kind: "variety",
        items: ["独立维护新品种"],
        lineRegions: ["陕西省"],
        reason: "停止期间独立维护授权",
        actor: "李航",
      }).ok,
    ).toBe(true)

    // 恢复合作：保留历史流水，未撤销的品种重新参与发包，已单独撤销的品种仍无效
    const resumeRes = resumeRelationship("rel-baiyi-east", "恢复发包", "李航")
    expect(resumeRes.ok).toBe(true)
    const relAfterResume = getCooperationSnapshot().relationships.find((r) => r.id === "rel-baiyi-east")!
    expect(relAfterResume.status).toBe("active")
    expect(relAfterResume.statusLogs?.[0]?.action).toBe("resumed")
    expect(relAfterResume.statusLogs?.[1]?.action).toBe("stopped")

    const afterResumeRows = effectiveProviderAuthRows(PHARMA).filter((r) => r.providerTenantId === EAST)
    expect(afterResumeRows.some((r) => r.id === revokedTarget.id)).toBe(false)
    expect(afterResumeRows.some((r) => r.varietyNames.includes("独立维护新品种"))).toBe(true)
    expect(checkProviderDispatchable(PHARMA, EAST).ok).toBe(true)
  })

  it("品种授权独立维护：已停止期间同样支持扩大或缩减编辑", () => {
    stopRelationship("rel-baiyi-east", "暂停发包", "李航")
    const before = authorizationsOfRelationship("rel-baiyi-east").find((a) => a.id === "ba-01d")!
    const editRes = updateBusinessAuth(before.id, {
      items: ["二甲双胍缓释片", "缬沙坦胶囊", "奥美拉唑肠溶胶囊"],
      lineRegions: ["陕西省", "江苏省"],
      actor: "李航",
    })
    expect(editRes.ok).toBe(true)
    const edited = authorizationsOfRelationship("rel-baiyi-east").find((a) => a.id === "ba-01d")!
    expect(edited.items).toContain("奥美拉唑肠溶胶囊")
    expect(edited.lineRegions).toEqual(["陕西省", "江苏省"])
  })

  it("业务授权有效期：未到生效日返回 pending 且不计入有效授权，已过期返回 expired", () => {
    const futureRes = grantBusinessAuth({
      relationshipId: "rel-baiyi-taihe",
      kind: "variety",
      items: ["阿托伐他汀钙片"],
      effectiveFrom: "2099-01-01",
      reason: "未来生效测试",
      actor: "李航",
    })
    expect(futureRes.ok).toBe(true)
    const futureAuth = authorizationsOfRelationship("rel-baiyi-taihe")[0]!
    expect(businessAuthRuntimeStatus(futureAuth)).toBe("pending")
    expect(hasActiveAuthorization("rel-baiyi-taihe", "variety")).toBeUndefined()

    const expiredRes = grantBusinessAuth({
      relationshipId: "rel-baiyi-taihe",
      kind: "region",
      items: ["陕西省"],
      effectiveFrom: "2020-01-01",
      effectiveTo: "2020-12-31",
      reason: "已过期测试",
      actor: "李航",
    })
    expect(expiredRes.ok).toBe(true)
    const expiredAuth = authorizationsOfRelationship("rel-baiyi-taihe").find((a) => a.kind === "region")!
    expect(businessAuthRuntimeStatus(expiredAuth)).toBe("expired")
    expect(hasActiveAuthorization("rel-baiyi-taihe", "region")).toBeUndefined()
  })
})

describe("服务商业务页解耦（停止合作不阻断门页进入与旧单范围）", () => {
  const makeProviderPrincipal = (
    userId: string,
    pharmaTenantId: string,
    pharmaName: string,
    assignmentIds: string[],
  ): TenantPrincipal => ({
    realm: "TENANT",
    userId,
    name: userId === "u-chenwei" ? "陈伟" : "杨明",
    account: userId === "u-chenwei" ? "chenwei" : "yangming",
    phone: "13809120106",
    orgId: "org-group-3",
    orgName: "华东推广部",
    workspaceId: EAST,
    tenantId: EAST,
    tenantName: "东方恒业推广有限公司",
    tenantKind: "provider",
    membershipId: userId === "u-chenwei" ? "mb-05" : "mb-08",
    roleIds: [userId === "u-chenwei" ? "role-provider-admin" : "role-specialist"],
    roleNames: [userId === "u-chenwei" ? "服务商管理员" : "服务专员"],
    effectiveAssignmentIds: assignmentIds,
    dataScopeSummary: "测试范围",
    perspective: "服务提供商",
    currentPharmaTenantId: pharmaTenantId,
    currentPharmaName: pharmaName,
  })

  it("visiblePharmasForUser：已停止合作药厂（康宁、海川）回传 stopped 且照常放行进入", () => {
    const pharmas = visiblePharmasForUser("u-yangming", EAST)
    const kangning = pharmas.find((p) => p.id === "org-pharma-kangning")!
    expect(kangning.status).toBe("stopped")
    expect(kangning.blockedKind).toBeUndefined()
    expect(enterablePharma(kangning)).toBe(true)
    // 停止原因随记录带出，供选厂卡片与业务页上下文条展示
    expect(typeof kangning.pausedReason).toBe("string")

    const haichuan = pharmas.find((p) => p.id === "org-pharma-haichuan")!
    expect(haichuan.status).toBe("stopped")
    expect(haichuan.blockedKind).toBeUndefined()
    expect(enterablePharma(haichuan)).toBe(true)

    // 合作中药厂仍为 active；业务授权撤销的药厂才是硬阻断
    expect(pharmas.find((p) => p.id === PHARMA)!.status).toBe("active")
    const zekang = pharmas.find((p) => p.id === "org-pharma-zekang")!
    expect(zekang.blockedKind).toBe("no_valid_variety")
    expect(enterablePharma(zekang)).toBe(false)
  })

  it("停止合作 / 恢复合作后 status 即时翻转（不再伪装成 active）", () => {
    stopRelationship("rel-baiyi-east", "协议到期", "李航")
    const stopped = visiblePharmasForUser("u-huangfeng", EAST).find((p) => p.id === PHARMA)!
    expect(stopped.status).toBe("stopped")
    expect(stopped.pausedReason).toBe("协议到期")
    expect(enterablePharma(stopped)).toBe(true)

    resumeRelationship("rel-baiyi-east", "续签完成", "李航")
    const resumed = visiblePharmasForUser("u-huangfeng", EAST).find((p) => p.id === PHARMA)!
    expect(resumed.status).toBe("active")
    expect(resumed.pausedReason).toBeUndefined()
  })

  it("servingScopeOfPrincipal：已停止药厂返回正常业务范围，旧版终止已撤权的历史药厂不白屏", () => {
    const assignments = allAssignments()
    const knPrincipal = makeProviderPrincipal("u-yangming", "org-pharma-kangning", "康宁制药", ["g-07"])
    const knScope = servingScopeOfPrincipal(knPrincipal, assignments)
    expect(knScope).not.toBeNull()
    expect(knScope!.cooperationStatus).toBe("stopped")
    expect(knScope!.varietyNames).toContain("氨氯地平片")

    // 海川历史已撤销授权不批量恢复，但旧数据可查不白屏
    const hcAuths = authorizationsOfRelationship("rel-haichuan-east")
    expect(hcAuths.every((a) => a.status === "revoked")).toBe(true)
    const hcPrincipal = makeProviderPrincipal("u-yangming", "org-pharma-haichuan", "海川医药", ["g-07"])
    const hcScope = servingScopeOfPrincipal(hcPrincipal, assignments)
    expect(hcScope).not.toBeNull()
    expect(hcScope!.cooperationStatus).toBe("stopped")
    expect(hcScope!.varietyNames).toContain("瑞舒伐他汀钙片")
  })

  it("聚合查询保持一家企业一行；grantablePharmasForProvider 允许分配有有效授权的已停止药厂（康宁）", () => {
    expect(latestRelationshipsOfPharma(PHARMA).filter((r) => r.providerTenantId === EAST)).toHaveLength(1)
    expect(latestRelationshipsOfProvider(EAST).filter((r) => r.pharmaTenantId === "org-pharma-kangning")).toHaveLength(1)

    const grantable = grantablePharmasForProvider(EAST)
    expect(grantable).toContain("org-pharma")
    expect(grantable).toContain("org-pharma-huakang")
    expect(grantable).toContain("org-pharma-kangning")
    // 海川/泽康均无有效品种授权
    expect(grantable).not.toContain("org-pharma-haichuan")
    expect(grantable).not.toContain("org-pharma-zekang")
  })
})
