/**
 * 药厂业务开关状态 hook：
 * - live / drafts / history 三段状态 + 按药厂作用域持久化
 * - saveRule 只写草稿（与生效值相同则移除，不产生虚假修改）
 * - publish：先校验冲突，通过后合并草稿 → 版本递增 → 保留快照 → 清空草稿
 * - activateVersion：把任一历史快照切为当前生效配置（草稿非空时拒绝）
 * 成果验收共享上下文的同步由页面在发布成功后执行（草稿阶段不提前生效）。
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import {
  conflictsOf,
  getRule,
  loadSwitchState,
  nowSwitchStamp,
  persistSwitchState,
  sameRule,
  switchKey,
  type SwitchRule,
  type SwitchState,
} from "../data/pharmaSwitchRules"

export interface PublishResult {
  ok: boolean
  /** 冲突明细（ok=false 且非空时展示） */
  errors: string[]
  version?: number
  count?: number
}

export function usePharmaSwitchConfig(pharmaId: string) {
  const [state, setState] = useState<SwitchState>(() => loadSwitchState(pharmaId))
  const [storageError, setStorageError] = useState(false)

  // 药厂作用域切换（会话重建之外的兜底）：整体换装载入，避免串药厂数据
  useEffect(() => {
    setState(loadSwitchState(pharmaId))
  }, [pharmaId])

  useEffect(() => {
    setStorageError(!persistSwitchState(pharmaId, state).ok)
  }, [pharmaId, state])

  const merged = useMemo(() => ({ ...state.live, ...state.drafts }), [state])
  // 生效版本 = 当前启用的快照（缺省最新一版）；新版本号始终取历史最大值 + 1，切回旧版后再发布不会撞号
  const version = state.activeVersion ?? state.history[0]?.version ?? 1
  const nextVersion = useMemo(
    () => state.history.reduce((max, h) => Math.max(max, h.version), 0) + 1,
    [state.history],
  )
  const draftCount = Object.keys(state.drafts).length
  const conflicts = useMemo(() => conflictsOf(merged), [merged])

  const saveRule = useCallback(
    (scene: string, rule: SwitchRule, base?: SwitchRule) => {
      setState((prev) => {
        const key = switchKey(scene, rule.name)
        const fallback = base ?? rule
        // 与当前生效解析值相同 → 不入草稿；已在草稿中则移除（还原"无修改"）
        if (sameRule(getRule(prev.live, scene, fallback), rule)) {
          if (!prev.drafts[key]) return prev
          const drafts = { ...prev.drafts }
          delete drafts[key]
          return { ...prev, drafts }
        }
        return { ...prev, drafts: { ...prev.drafts, [key]: rule } }
      })
    },
    [],
  )

  const discardDrafts = useCallback(() => {
    setState((prev) => ({ ...prev, drafts: {} }))
  }, [])

  const publish = useCallback((): PublishResult => {
    const count = Object.keys(state.drafts).length
    if (!count) return { ok: false, errors: ["暂无待发布修改"] }
    const config = { ...state.live, ...state.drafts }
    const errors = conflictsOf(config)
    if (errors.length) return { ok: false, errors }
    setState({
      live: config,
      drafts: {},
      activeVersion: nextVersion,
      history: [
        {
          version: nextVersion,
          date: nowSwitchStamp(),
          config,
          note: `发布${count}项配置调整`,
        },
        ...state.history,
      ],
    })
    return { ok: true, errors: [], version: nextVersion, count }
  }, [state, nextVersion])

  /** 切换生效版本：把指定历史快照设为当前生效配置；有未发布草稿时拒绝，避免草稿叠在另一版规则上 */
  const activateVersion = useCallback(
    (target: number): PublishResult => {
      const count = Object.keys(state.drafts).length
      if (count) return { ok: false, errors: ["有未发布的草稿修改，请先发布或放弃后再切换生效版本"] }
      const snapshot = state.history.find((h) => h.version === target)
      if (!snapshot) return { ok: false, errors: [`未找到版本 V${target}`] }
      if (target === version) return { ok: false, errors: [`V${target} 已是当前生效版本`] }
      setState((prev) => ({ ...prev, live: snapshot.config, activeVersion: target }))
      return { ok: true, errors: [], version: target }
    },
    [state, version],
  )

  return {
    state,
    merged,
    version,
    nextVersion,
    draftCount,
    conflicts,
    storageError,
    saveRule,
    discardDrafts,
    publish,
    activateVersion,
  }
}
