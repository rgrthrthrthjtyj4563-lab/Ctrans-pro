/**
 * 品种授权查重（2026-12-01）：同一服务商下，同一品种的同一规格 × 同一区域只能有一条现役授权
 */
import { beforeEach, describe, expect, it } from "vitest"
import {
  authorizationsOfRelationship,
  findVarietyAuthConflicts,
  grantBusinessAuth,
  resetCooperationModel,
  revokeBusinessAuth,
  updateBusinessAuth,
} from "./cooperationModel"

const EAST = "rel-baiyi-east" // 种子：东方恒业 × 百益。ba-01 = 阿托伐他汀钙片 @ 陕西省（整品种），ba-02 = 区域授权 陕西省
const TAIHE = "rel-baiyi-taihe" // 种子：泰合 × 百益，无任何授权
// 立普妥的品规档案 ID：V-001 / DEMO-V-104 = 20mg（两种包装），DEMO-V-103 = 10mg
const TWENTY = ["V-001", "DEMO-V-104"]
const TEN = ["DEMO-V-103"]

function grant(items: string[], lineRegions?: string[], relationshipId = EAST, itemSpecs?: Record<string, string[]>) {
  return grantBusinessAuth({ relationshipId, kind: "variety", items, itemSpecs, lineRegions, reason: "测试", actor: "李航" })
}

beforeEach(() => {
  resetCooperationModel()
})

describe("grantBusinessAuth · 同一品种 × 同一区域不可重复授予", () => {
  it("完全相同的品种 × 区域：拒绝且不新增记录", () => {
    const before = authorizationsOfRelationship(EAST).length
    const res = grant(["阿托伐他汀钙片"], ["陕西省"])
    expect(res.ok).toBe(false)
    expect(res.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["陕西省"], specIds: [] }])
    expect(res.error).toContain("无需重复授予")
    expect(authorizationsOfRelationship(EAST).length).toBe(before)
  })

  it("同一品种授权到不同区域：允许", () => {
    expect(grant(["阿托伐他汀钙片"], ["北京"]).ok).toBe(true)
  })

  it("多品种 / 多区域只要有一处重叠：整单拒绝，按品种列出重叠区域", () => {
    // ba-01d = 13 个品种 @ 陕西省；ba-01c = 奥美拉唑肠溶胶囊 @ 广东省
    const res = grant(["二甲双胍缓释片", "奥美拉唑肠溶胶囊", "全新品种"], ["陕西省", "广东省"])
    expect(res.ok).toBe(false)
    expect(res.conflicts).toHaveLength(2)
    expect(res.conflicts).toContainEqual({ item: "二甲双胍缓释片", regions: ["陕西省"], specIds: [] })
    expect(res.conflicts).toContainEqual({ item: "奥美拉唑肠溶胶囊", regions: ["广东省"], specIds: [] })
  })

  it("已撤销的授权不占位：撤销后可重新授予", () => {
    expect(revokeBusinessAuth("ba-01", "调整", "李航").ok).toBe(true)
    expect(grant(["阿托伐他汀钙片"], ["陕西省"]).ok).toBe(true)
  })

  it("未指定行级区域时回退关系级区域授权，与之重叠即拒绝", () => {
    // ba-02 区域授权 = 陕西省；不带区域授予阿托伐他汀钙片 = 陕西省，撞 ba-01
    const res = grant(["阿托伐他汀钙片"])
    expect(res.ok).toBe(false)
    expect(res.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["陕西省"], specIds: [] }])
  })

  it("不限区域（无行级区域且关系无区域授权）与任何区域都算重叠", () => {
    expect(grant(["阿托伐他汀钙片"], undefined, TAIHE).ok).toBe(true)
    const byRegion = grant(["阿托伐他汀钙片"], ["北京"], TAIHE)
    expect(byRegion.ok).toBe(false)
    expect(byRegion.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["北京"], specIds: [] }])
    const unrestricted = grant(["阿托伐他汀钙片"], undefined, TAIHE)
    expect(unrestricted.ok).toBe(false)
    expect(unrestricted.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: [], specIds: [] }])
  })
})

describe("按规格查重 · 同一品种不同规格可以分别授权", () => {
  it("同品种、同区域、不同规格：各自成一条，互不冲突", () => {
    const twenty = grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: TWENTY })
    expect(twenty.ok).toBe(true)
    const ten = grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: TEN })
    expect(ten.ok).toBe(true)
    expect(authorizationsOfRelationship(EAST).filter((a) => a.lineRegions?.includes("北京"))).toHaveLength(2)
  })

  it("同品种、同区域、同规格（品规档案 ID 有交集）：拒绝，并指出重叠的品规", () => {
    expect(grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: TWENTY }).ok).toBe(true)
    // 28片/盒 与 14片/盒 是同一行（同规格、同文号）的两个品规，再授其中一个也算重复
    const again = grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: ["DEMO-V-104"] })
    expect(again.ok).toBe(false)
    expect(again.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["北京"], specIds: ["DEMO-V-104"] }])
  })

  it("按品种整体授权的记录（没记品规）与该品种任何规格都算重叠", () => {
    // ba-01 = 整品种 @ 陕西省：再授 10mg @ 陕西省 应被拒
    const clash = grant(["阿托伐他汀钙片"], ["陕西省"], EAST, { 阿托伐他汀钙片: TEN })
    expect(clash.ok).toBe(false)
    expect(clash.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["陕西省"], specIds: TEN }])
    // 反过来：已有按规格的记录，再按整品种授同一区域也被拒
    expect(grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: TEN }).ok).toBe(true)
    const whole = grant(["阿托伐他汀钙片"], ["北京"])
    expect(whole.ok).toBe(false)
    expect(whole.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["北京"], specIds: TEN }])
  })
})

describe("updateBusinessAuth · 编辑不得改出重复", () => {
  it("把另一条改成已有的品种 × 区域：拒绝且原记录不变", () => {
    // ba-01b = 氨氯地平片 @ 广东省 → 改成 阿托伐他汀钙片 @ 陕西省，撞 ba-01
    const res = updateBusinessAuth("ba-01b", { items: ["阿托伐他汀钙片"], lineRegions: ["陕西省"], actor: "李航" })
    expect(res.ok).toBe(false)
    expect(res.conflicts).toEqual([{ item: "阿托伐他汀钙片", regions: ["陕西省"], specIds: [] }])
    const kept = authorizationsOfRelationship(EAST).find((a) => a.id === "ba-01b")!
    expect(kept.items).toEqual(["氨氯地平片"])
  })

  it("排除正在编辑的记录本身；其余品种 × 区域仍要查", () => {
    // ba-01e = 雷贝拉唑钠肠溶片 @ 陕西省
    const clash = updateBusinessAuth("ba-01b", { items: ["氨氯地平片", "雷贝拉唑钠肠溶片"], lineRegions: ["广东省", "陕西省"], actor: "李航" })
    expect(clash.ok).toBe(false)
    expect(clash.conflicts).toEqual([{ item: "雷贝拉唑钠肠溶片", regions: ["陕西省"], specIds: [] }])
    // 保留自己原有的品种 × 区域不算重复
    expect(updateBusinessAuth("ba-01b", { items: ["氨氯地平片"], lineRegions: ["广东省"], actor: "李航" }).ok).toBe(true)
  })

  it("编辑保存记下勾选的品规", () => {
    expect(grant(["阿托伐他汀钙片"], ["北京"], EAST, { 阿托伐他汀钙片: TWENTY }).ok).toBe(true)
    const created = authorizationsOfRelationship(EAST).find((a) => a.lineRegions?.includes("北京"))!
    expect(created.itemSpecs).toEqual({ 阿托伐他汀钙片: TWENTY })
    const edited = updateBusinessAuth(created.id, { items: ["阿托伐他汀钙片"], itemSpecs: { 阿托伐他汀钙片: TEN }, lineRegions: ["北京"], actor: "李航" })
    expect(edited.ok).toBe(true)
    expect(authorizationsOfRelationship(EAST).find((a) => a.id === created.id)!.itemSpecs).toEqual({ 阿托伐他汀钙片: TEN })
  })
})

describe("findVarietyAuthConflicts · 纯查询", () => {
  it("无重叠返回空数组，不带区域按回退区域计算", () => {
    expect(findVarietyAuthConflicts(EAST, ["阿托伐他汀钙片"], ["北京"])).toEqual([])
    expect(findVarietyAuthConflicts(EAST, ["氨氯地平片"], undefined)).toEqual([])
    expect(findVarietyAuthConflicts(EAST, ["阿托伐他汀钙片"], undefined)).toEqual([{ item: "阿托伐他汀钙片", regions: ["陕西省"], specIds: [] }])
  })

  it("纯查询同样按规格比对", () => {
    // ba-01 是整品种 @ 陕西省：10mg 与之重叠
    expect(findVarietyAuthConflicts(EAST, ["阿托伐他汀钙片"], ["陕西省"], undefined, { 阿托伐他汀钙片: TEN })[0]!.specIds).toEqual(TEN)
  })
})
