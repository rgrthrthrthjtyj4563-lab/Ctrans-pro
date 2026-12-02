/**
 * 合作关系删除规则（2026-12-01 简化版）：有任务记录就不能删，其余可删 · model 级删除
 */
import { beforeEach, describe, expect, it } from "vitest"
import type { Task } from "../types"
import { evaluateRelationshipDeletion } from "./cooperationDeleteRules"
import {
  authorizationsOfRelationship,
  deleteRelationships,
  getCooperationSnapshot,
  grantBusinessAuth,
  importRelationshipsBatch,
  latestRelationshipsOfPharma,
  latestRelationshipsOfProvider,
  relationshipBetween,
  resetCooperationModel,
  tenantNameOf,
} from "./cooperationModel"

const PHARMA = "org-pharma"
const PHARMA_NAME = tenantNameOf(PHARMA)
const QICHEN = "org-rt-qichen" // 种子：预置的可删演示行（无任务）
const TAIHE = "org-rt-taihe" // 种子：平台准入、无任务
const HENGDA = "org-rt-hengda" // 与百益无关系：用于导入后构造带授权的关系

function task(providerTenantId: string, taskStatus: Task["taskStatus"], holderPharma = PHARMA_NAME): Task {
  return {
    id: `t-${providerTenantId}-${taskStatus}-${holderPharma}`,
    taskNo: `T-${taskStatus}`,
    provider: tenantNameOf(providerTenantId),
    holderPharma,
    taskStatus,
  } as unknown as Task
}

beforeEach(() => {
  resetCooperationModel()
})

describe("evaluateRelationshipDeletion · 有任务记录就不能删", () => {
  it("没有任务记录 → 可删除（授权记录、准入来源都不影响）", () => {
    for (const id of [QICHEN, TAIHE]) {
      const v = evaluateRelationshipDeletion({ pharmaName: PHARMA_NAME, providerName: tenantNameOf(id), tasks: [] })
      expect(v).toEqual({ deletable: true, reason: "" })
    }
  })

  it("任一状态的任务记录都阻止删除，只提示一句、不列明细", () => {
    for (const status of ["待确认", "执行中", "已结算", "已撤销"] as const) {
      const v = evaluateRelationshipDeletion({
        pharmaName: PHARMA_NAME,
        providerName: tenantNameOf(QICHEN),
        tasks: [task(QICHEN, status)],
      })
      expect(v).toEqual({ deletable: false, reason: "已向该服务提供方发出过任务，无法删除" })
    }
  })

  it("其他药厂发给同一服务商的任务不计", () => {
    const v = evaluateRelationshipDeletion({
      pharmaName: PHARMA_NAME,
      providerName: tenantNameOf(QICHEN),
      tasks: [task(QICHEN, "执行中", "华康制药有限公司")],
    })
    expect(v.deletable).toBe(true)
  })
})

describe("deleteRelationships · model 级删除", () => {
  it("删除关系：双方台账同步移除，不计入已停止合作", () => {
    const before = getCooperationSnapshot().relationships.length
    const res = deleteRelationships(["rel-baiyi-qichen"], "王敏")
    expect(res.ok).toBe(true)
    expect(res.deleted).toEqual(["rel-baiyi-qichen"])
    expect(getCooperationSnapshot().relationships.length).toBe(before - 1)
    expect(relationshipBetween(PHARMA, QICHEN)).toBeUndefined()
    expect(latestRelationshipsOfProvider(QICHEN).some((r) => r.pharmaTenantId === PHARMA)).toBe(false)
    expect(latestRelationshipsOfPharma(PHARMA).some((r) => r.providerTenantId === QICHEN)).toBe(false)
  })

  it("关系上的业务授权随关系一并移除，不留无主记录", () => {
    const created = importRelationships()
    const relId = created.id
    grantBusinessAuth({ relationshipId: relId, kind: "variety", items: ["阿托伐他汀钙片"], reason: "测试", actor: "测试" })
    expect(authorizationsOfRelationship(relId)).toHaveLength(1)

    const res = deleteRelationships([relId], "王敏")
    expect(res.ok).toBe(true)
    expect(authorizationsOfRelationship(relId)).toEqual([])
    expect(relationshipBetween(PHARMA, HENGDA)).toBeUndefined()
  })

  it("不存在的 id 逐条返回原因，不影响其他记录", () => {
    const res = deleteRelationships(["rel-not-exist", "rel-baiyi-qichen"], "王敏")
    expect(res.deleted).toEqual(["rel-baiyi-qichen"])
    expect(res.rejected).toEqual([{ relationshipId: "rel-not-exist", error: "合作关系不存在（可能已被删除）" }])
    expect(relationshipBetween(PHARMA, QICHEN)).toBeUndefined()
  })
})

/** 导入恒达为外部准入合作，返回新建关系 */
function importRelationships() {
  const res = importRelationshipsBatch({
    pharmaTenantId: PHARMA,
    rows: [{ providerTenantId: HENGDA }],
    actor: "测试",
    importBatchId: "imp-test",
    declaration: "本批次服务商均已由本厂完成准入审核。",
  })
  if (!res.ok || !res.created) throw new Error(res.error ?? "导入失败")
  return res.created[0]!
}
