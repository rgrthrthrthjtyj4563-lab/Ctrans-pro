/**
 * 合作关系删除规则（2026-12-01 简化版）：只要本药厂向该服务商发出过任务（任何状态：
 * 待确认 / 执行中 / 已结算 / 已撤销），就不能删除；其余一律可删。
 * 纯判定，不读写合作数据；实际删除走 cooperationModel.deleteRelationships。
 */
import type { Task } from "../types"

export interface RelationshipDeletionVerdict {
  deletable: boolean
  /** 不可删除的原因（只提示存在任务记录，不列明细） */
  reason: string
}

export function evaluateRelationshipDeletion(input: {
  pharmaName: string
  providerName: string
  /** 本药厂任务全集（按持有方药厂 + 服务商名称匹配） */
  tasks: Task[]
}): RelationshipDeletionVerdict {
  const hasTasks = input.tasks.some((t) => t.holderPharma === input.pharmaName && t.provider === input.providerName)
  return hasTasks ? { deletable: false, reason: "已向该服务提供方发出过任务，无法删除" } : { deletable: true, reason: "" }
}
