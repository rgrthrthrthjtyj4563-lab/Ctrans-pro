/**
 * 合作模型 · 外部准入整批导入（importRelationshipsBatch）测试
 * 针对真实 store（localStorage 垫片见 vitest.setup.ts）：验证拦截规则、
 * 整批原子性（任一行失败不写入任何行）与终止重建的历史保留。
 */
import { beforeEach, describe, expect, it } from "vitest"
import {
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  getCooperationSnapshot,
  grantBusinessAuth,
  grantablePharmasForProvider,
  hasActiveAuthorization,
  importRelationshipsBatch,
  latestRelationshipsOfPharma,
  latestRelationshipsOfProvider,
  pauseRelationship,
  relationshipHistoryBetween,
  relationshipSourceLabel,
  resetCooperationModel,
  resumeRelationship,
  revokeBusinessAuth,
  servingScopeOfPrincipal,
  terminateRelationship,
  updateBusinessAuth,
  visiblePharmasForUser,
} from "./cooperationModel"
import { enterablePharma, type TenantPrincipal } from "../auth/authTypes"
import { allAssignments } from "./tenantRegistry"

const PHARMA = "org-pharma"
const EAST = "org-provider-east" // 种子：与百益 active
const TAIHE = "org-rt-taihe" // 种子：与百益 active（用于终止→重建场景）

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

describe("importRelationshipsBatch · 整批原子导入", () => {
  it("无历史关系方向：建立生效合作，写入 source=manual 与可追溯 importMeta", () => {
    terminateRelationship(
      getCooperationSnapshot().relationships.find((r) => r.id === "rel-baiyi-taihe")!.id,
      "测试腾出方向",
      "tester",
    )
    const before = getCooperationSnapshot().relationships.length
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: TAIHE }],
      actor: "李航",
      importBatchId: "imp-test-1",
      declaration: "本批次服务商均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。",
    })
    expect(res.ok).toBe(true)
    const after = getCooperationSnapshot().relationships
    expect(after.length).toBe(before + 1)
    const created = res.created![0]!
    expect(created.source).toBe("manual")
    expect(created.status).toBe("active")
    expect(created.importMeta?.importBatchId).toBe("imp-test-1")
    expect(created.importMeta?.importedBy).toBe("李航")
    expect(created.importMeta?.declaration).toContain("审核责任由本厂承担")
    // 历史终止记录保留（同一方向两条）
    const ofPair = after.filter((r) => r.providerTenantId === TAIHE && r.pharmaTenantId === PHARMA)
    expect(ofPair).toHaveLength(2)
    expect(ofPair[0]!.status).toBe("terminated")
    // 审计：重建场景 reasonCode
    expect(res.audits[0]!.reasonCode).toBe("COOPERATION_RECREATED_BY_MANUAL_IMPORT")
  })

  it("已生效方向被拦截：整批不写入", () => {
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

  it("暂停方向被拦截并引导恢复合作", () => {
    pauseRelationship("rel-baiyi-east", "测试暂停", "tester")
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: EAST }],
      actor: "李航",
      importBatchId: "imp-test-3",
      declaration: "声明",
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain("请恢复合作而非重复导入")
  })

  it("名单内重复 → 整批拒绝，不产生任何写入", () => {
    const before = getCooperationSnapshot().relationships.length
    terminateRelationship("rel-baiyi-taihe", "测试腾出方向", "tester")
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: TAIHE }, { providerTenantId: TAIHE }],
      actor: "李航",
      importBatchId: "imp-test-4",
      declaration: "声明",
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain("名单内重复")
    expect(getCooperationSnapshot().relationships.length).toBe(before)
  })

  it("混合批任一行失败（后行已生效）→ 整批原子不写入（先行不落库）", () => {
    terminateRelationship("rel-baiyi-taihe", "测试腾出方向", "tester")
    const before = getCooperationSnapshot().relationships.length
    const res = importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      // 泰合（已终止可重建）+ 东方恒业（active 必拦截）
      rows: [{ providerTenantId: TAIHE }, { providerTenantId: EAST }],
      actor: "李航",
      importBatchId: "imp-test-5",
      declaration: "声明",
    })
    expect(res.ok).toBe(false)
    expect(getCooperationSnapshot().relationships.length).toBe(before)
  })

  it("空名单 / 空声明拒绝", () => {
    expect(importRelationshipsBatch({ pharmaTenantId: PHARMA, rows: [], actor: "a", importBatchId: "x", declaration: "d" }).ok).toBe(false)
    expect(
      importRelationshipsBatch({ pharmaTenantId: PHARMA, rows: [{ providerTenantId: TAIHE }], actor: "a", importBatchId: "x", declaration: " " }).ok,
    ).toBe(false)
  })
})

describe("合作关系生命周期聚合与业务授权联动整改", () => {
  it("终止后重建：latestRelationshipsOfPharma 保持一家服务商一行，历史周期可追溯", () => {
    terminateRelationship("rel-baiyi-taihe", "年度到期", "李航")
    importRelationshipsBatch({
      pharmaTenantId: PHARMA,
      rows: [{ providerTenantId: TAIHE }],
      actor: "李航",
      importBatchId: "imp-recreate-1",
      declaration: "声明",
    })
    const latest = latestRelationshipsOfPharma(PHARMA).filter((r) => r.providerTenantId === TAIHE)
    expect(latest).toHaveLength(1)
    expect(latest[0]!.status).toBe("active")
    const history = relationshipHistoryBetween(PHARMA, TAIHE)
    expect(history).toHaveLength(2)
    expect(history[0]!.status).toBe("active")
    expect(history[1]!.status).toBe("terminated")
  })

  it("暂停/恢复写入 statusLogs，恢复不抹除历史变更流水", () => {
    pauseRelationship("rel-baiyi-east", "合规核查暂停", "李航")
    resumeRelationship("rel-baiyi-east", "核查通过恢复", "李航")
    const rel = getCooperationSnapshot().relationships.find((r) => r.id === "rel-baiyi-east")!
    expect(rel.status).toBe("active")
    expect(rel.statusLogs?.length).toBe(2)
    expect(rel.statusLogs?.[0]?.action).toBe("resumed")
    expect(rel.statusLogs?.[1]?.action).toBe("paused")
  })

  it("暂停期：禁止新增业务授权，但允许撤销既有授权", () => {
    pauseRelationship("rel-baiyi-east", "合规核查暂停", "李航")
    const addRes = grantBusinessAuth({
      relationshipId: "rel-baiyi-east",
      kind: "project",
      items: ["新增合作试点"],
      reason: "测试暂停新增",
      actor: "李航",
    })
    expect(addRes.ok).toBe(false)

    const existing = authorizationsOfRelationship("rel-baiyi-east").find((a) => businessAuthRuntimeStatus(a) === "active")!
    const revokeRes = revokeBusinessAuth(existing.id, "暂停期清理风险品种", "李航")
    expect(revokeRes.ok).toBe(true)
  })

  it("编辑品种授权：合作中在原记录上调整且编号/授权时间不变；暂停期只能缩减；已撤销不可调整", () => {
    const before = authorizationsOfRelationship("rel-baiyi-east").find((a) => a.id === "ba-01d")!
    const editRes = updateBusinessAuth(before.id, {
      items: ["二甲双胍缓释片", "缬沙坦胶囊"],
      lineRegions: ["陕西省", "江苏省"],
      actor: "李航",
    })
    expect(editRes.ok).toBe(true)
    const edited = authorizationsOfRelationship("rel-baiyi-east").find((a) => a.id === "ba-01d")!
    expect(edited.items).toEqual(["二甲双胍缓释片", "缬沙坦胶囊"])
    expect(edited.lineRegions).toEqual(["陕西省", "江苏省"])
    expect(edited.grantedAt).toBe(before.grantedAt)
    expect(businessAuthRuntimeStatus(edited)).toBe("active")

    pauseRelationship("rel-baiyi-east", "合规核查暂停", "李航")
    const expandRes = updateBusinessAuth(before.id, {
      items: ["二甲双胍缓释片", "缬沙坦胶囊", "奥美拉唑肠溶胶囊"],
      lineRegions: ["陕西省"],
      actor: "李航",
    })
    expect(expandRes.ok).toBe(false)
    const shrinkRes = updateBusinessAuth(before.id, { items: ["缬沙坦胶囊"], lineRegions: ["陕西省"], actor: "李航" })
    expect(shrinkRes.ok).toBe(true)

    revokeBusinessAuth(before.id, "暂停期清理风险品种", "李航")
    const revokedRes = updateBusinessAuth(before.id, { items: ["缬沙坦胶囊"], lineRegions: ["陕西省"], actor: "李航" })
    expect(revokedRes.ok).toBe(false)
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

describe("合作关系三态口径（禁新增、放收尾、保历史）与服务商聚合", () => {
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

  it("visiblePharmasForUser：paused 与 terminated 门页放行，no_valid_variety 仍拦截对照", () => {
    const pharmas = visiblePharmasForUser("u-yangming", EAST)
    expect(pharmas.map((p) => p.id)).toEqual(
      expect.arrayContaining([
        "org-pharma",
        "org-pharma-huakang",
        "org-pharma-kangning",
        "org-pharma-haichuan",
        "org-pharma-zekang",
      ]),
    )
    const kangning = pharmas.find((p) => p.id === "org-pharma-kangning")!
    expect(kangning.status).toBe("paused")
    expect(kangning.blockedKind).toBeUndefined()
    expect(enterablePharma(kangning)).toBe(true)
    expect(kangning.pausedReason).toContain("暂停新业务")

    const haichuan = pharmas.find((p) => p.id === "org-pharma-haichuan")!
    expect(haichuan.status).toBe("terminated")
    expect(haichuan.blockedKind).toBeUndefined()
    expect(enterablePharma(haichuan)).toBe(true)
    expect(haichuan.pausedReason).toContain("只读归档")

    const zekang = pharmas.find((p) => p.id === "org-pharma-zekang")!
    expect(zekang.blockedKind).toBe("no_valid_variety")
    expect(enterablePharma(zekang)).toBe(false)
  })

  it("servingScopeOfPrincipal：paused 与 terminated 均返回非空业务范围与历史品种，不触发白屏", () => {
    const assignments = allAssignments()
    const knPrincipal = makeProviderPrincipal("u-yangming", "org-pharma-kangning", "康宁制药", ["g-07"])
    const knScope = servingScopeOfPrincipal(knPrincipal, assignments)
    expect(knScope).not.toBeNull()
    expect(knScope!.cooperationStatus).toBe("paused")
    expect(knScope!.cooperationReason).toContain("暂停新业务")
    expect(knScope!.varietyNames).toContain("氨氯地平片")
    expect(knScope!.regions).toContain("陕西省")

    const hcPrincipal = makeProviderPrincipal("u-yangming", "org-pharma-haichuan", "海川医药", ["g-07"])
    const hcScope = servingScopeOfPrincipal(hcPrincipal, assignments)
    expect(hcScope).not.toBeNull()
    expect(hcScope!.cooperationStatus).toBe("terminated")
    expect(hcScope!.cooperationReason).toContain("只读归档")
    expect(hcScope!.varietyNames).toContain("瑞舒伐他汀钙片")
    expect(hcScope!.regions).toContain("陕西省")

    const zkPrincipal = makeProviderPrincipal("u-yangming", "org-pharma-zekang", "泽康药业", ["g-07"])
    expect(servingScopeOfPrincipal(zkPrincipal, assignments)).toBeNull()
  })

  it("latestRelationshipsOfProvider：同一药厂终止后重建只聚合返回最新一条周期", () => {
    const res = importRelationshipsBatch({
      pharmaTenantId: "org-pharma-haichuan",
      rows: [{ providerTenantId: EAST }],
      actor: "海川-周明",
      importBatchId: "imp-haichuan-recreate",
      declaration: "本批次服务商已完成准入审核",
    })
    expect(res.ok).toBe(true)
    const latest = latestRelationshipsOfProvider(EAST).filter((r) => r.pharmaTenantId === "org-pharma-haichuan")
    expect(latest).toHaveLength(1)
    expect(latest[0]!.status).toBe("active")
    expect(relationshipHistoryBetween("org-pharma-haichuan", EAST)).toHaveLength(2)
  })

  it("服务商管理员可见全部合作药厂（含暂停、终止），但 grantablePharmasForProvider 仅含有效可授药厂", () => {
    const adminPharmas = visiblePharmasForUser("u-chenwei", EAST)
    const adminIds = adminPharmas.map((p) => p.id)
    expect(adminIds).toEqual(
      expect.arrayContaining([
        "org-pharma",
        "org-pharma-huakang",
        "org-pharma-kangning",
        "org-pharma-haichuan",
        "org-pharma-zekang",
      ]),
    )
    expect(enterablePharma(adminPharmas.find((p) => p.id === "org-pharma-kangning")!)).toBe(true)
    expect(enterablePharma(adminPharmas.find((p) => p.id === "org-pharma-haichuan")!)).toBe(true)

    const grantable = grantablePharmasForProvider(EAST)
    expect(grantable).toContain("org-pharma")
    expect(grantable).toContain("org-pharma-huakang")
    expect(grantable).not.toContain("org-pharma-kangning")
    expect(grantable).not.toContain("org-pharma-haichuan")
    expect(grantable).not.toContain("org-pharma-zekang")
  })
})
