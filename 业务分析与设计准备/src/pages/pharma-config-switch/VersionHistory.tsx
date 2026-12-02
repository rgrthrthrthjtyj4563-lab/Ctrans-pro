/**
 * 版本记录时间轴与通用要求开关快照对比（纯净对齐 Stitch 版本对比设计，无多余装饰卡片）：
 * 1. VersionTimelinePanel：右侧侧栏垂直快照时间轴（标出当前生效版本，生效版本可经「使用该版本」切换到任一快照）
 * 2. VersionDiffInspector：左侧主工作区内嵌式宽幅「版本快照详情 · 通用要求开关变更明细」，头部带「使用该版本」开关
 */
import { useMemo, useState } from "react"
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, GitCompare, ShieldCheck } from "lucide-react"
import {
  GENERAL_SCENE,
  GENERAL_SWITCH_BASE_RULES,
  getRule,
  sameRule,
  type SwitchRule,
  type SwitchSnapshot,
} from "../../data/pharmaSwitchRules"
import { ModernRichSelect, ModernToggleSwitch } from "./ModernSwitchControls"

export interface SnapshotRow {
  rule: SwitchRule
  current: SwitchRule
  previous?: SwitchRule
  changed: boolean
}

export function snapshotRowsOfGeneral(
  snapshot: SwitchSnapshot,
  previous?: SwitchSnapshot,
): SnapshotRow[] {
  return GENERAL_SWITCH_BASE_RULES.map((base) => {
    const current = getRule(snapshot.config, GENERAL_SCENE, base)
    const prev = previous ? getRule(previous.config, GENERAL_SCENE, base) : undefined
    return {
      rule: base,
      current,
      previous: prev,
      changed: !!prev && !sameRule(prev, current),
    }
  })
}

export function VersionTimelinePanel({
  history,
  activeVersion,
  inspectingVersion,
  onInspectSnapshot,
  onExitInspect,
}: {
  history: SwitchSnapshot[]
  /** 当前生效版本号（不一定是最新一版） */
  activeVersion: number
  inspectingVersion: number | null
  onInspectSnapshot: (snapshot: SwitchSnapshot, compareTo?: SwitchSnapshot) => void
  onExitInspect: () => void
}) {
  const [filterMode, setFilterMode] = useState<"all" | "changed">("all")

  const enriched = useMemo(
    () =>
      history.map((snap, idx) => {
        const prev = history[idx + 1]
        const changedCount = prev
          ? snapshotRowsOfGeneral(snap, prev).filter((r) => r.changed).length
          : 0
        return { snap, idx, prev, changedCount }
      }),
    [history],
  )

  const visibleList = useMemo(
    () =>
      filterMode === "changed"
        ? enriched.filter((x) => x.changedCount > 0 || x.snap.version === activeVersion)
        : enriched,
    [enriched, filterMode, activeVersion],
  )

  return (
    <div className="pcs-collab-pane">
      <div className="pcs-collab-scroll">
        <div className="pcs-ai-context-card">
          <div className="pcs-ai-context-left">
            <strong>快照时间轴</strong>
            <span>· 共 {history.length} 个快照</span>
          </div>
          <div className="pcs-ai-mode-links">
            <button
              type="button"
              className={filterMode === "all" ? "is-active" : ""}
              onClick={() => setFilterMode("all")}
            >
              全部版本 ({history.length})
            </button>
            <span>·</span>
            <button
              type="button"
              className={filterMode === "changed" ? "is-active" : ""}
              onClick={() => setFilterMode("changed")}
            >
              含变更
            </button>
          </div>
        </div>

        <div className="pcs-vtimeline">
          {visibleList.map(({ snap, idx, prev }) => {
            // 生效版本由「使用该版本」决定，不一定是最新一版
            const isCurrent = snap.version === activeVersion
            const isLatest = idx === 0
            const isInspecting = inspectingVersion === snap.version
            return (
              <div
                key={snap.version}
                className={`pcs-vtimeline-item${isCurrent ? " is-live" : ""}${isInspecting ? " is-inspecting" : ""}`}
              >
                <div className="pcs-vtimeline-rail" aria-hidden="true">
                  <span className={`pcs-vtimeline-dot${isCurrent || isInspecting ? " is-active" : ""}`} />
                  {idx < visibleList.length - 1 && <span className="pcs-vtimeline-line" />}
                </div>

                <div className="pcs-vtimeline-card">
                  <div className="pcs-vtimeline-top">
                    <div className="pcs-vtimeline-ver">
                      <strong>V{snap.version}</strong>
                      <span className={`pcs-ver-badge ${isCurrent ? "is-live" : "is-hist"}`}>
                        {isCurrent ? "当前生效" : "历史快照"}
                      </span>
                    </div>
                    {isCurrent && <span className="pcs-live-status">运行中</span>}
                  </div>

                  <div className="pcs-vtimeline-meta">
                    <span>{snap.date}</span>
                    {snap.author && <span> · {snap.author.replace(/（.+）/, "")}</span>}
                  </div>

                  <div className="pcs-vtimeline-actions">
                    {isInspecting ? (
                      <>
                        <button
                          type="button"
                          className="pcs-vt-btn is-primary"
                          onClick={onExitInspect}
                        >
                          <Eye size={13} />
                          <span>正在查看快照</span>
                        </button>
                        <button type="button" className="pcs-vt-btn" onClick={onExitInspect}>
                          返回开关配置
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="pcs-vt-btn is-outline"
                          onClick={() => onInspectSnapshot(snap, prev)}
                        >
                          <Eye size={13} />
                          <span>查看完整快照</span>
                        </button>
                        {prev && (
                          <button
                            type="button"
                            className="pcs-vt-btn"
                            onClick={() => onInspectSnapshot(snap, prev)}
                          >
                            <GitCompare size={13} />
                            <span>与 V{prev.version} 对比</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="pcs-composer-dock">
        <div className="pcs-audit-foot-card">
          <ShieldCheck size={15} />
          <span>每次发布自动保存全量不可变快照，仅作用于发布后新发起的业务，已提交记录不追溯修改。</span>
        </div>
      </div>
    </div>
  )
}

export function VersionDiffInspector({
  snapshot,
  history,
  activeVersion,
  compareVersion,
  onChangeCompareVersion,
  onRequestActivate,
  activateDisabled = false,
  onBackToEdit,
}: {
  snapshot: SwitchSnapshot
  history: SwitchSnapshot[]
  /** 当前生效版本号（不一定是最新一版） */
  activeVersion: number
  compareVersion: number | null
  onChangeCompareVersion: (ver: number | null) => void
  /** 打开「使用该版本」开关：交给页面弹二次确认，确认后才切换 */
  onRequestActivate: () => void
  /** 当前身份仅查看时禁用开关 */
  activateDisabled?: boolean
  onBackToEdit: () => void
}) {
  // 生效版本由「使用该版本」决定，不一定是最新一版
  const isCurrent = snapshot.version === activeVersion
  const compareCandidates = history.filter((h) => h.version !== snapshot.version)
  const baseline =
    compareVersion != null
      ? history.find((h) => h.version === compareVersion)
      : history[history.findIndex((h) => h.version === snapshot.version) + 1]

  const [onlyChanged, setOnlyChanged] = useState(() => !!baseline)

  const rows = useMemo(() => snapshotRowsOfGeneral(snapshot, baseline), [snapshot, baseline])
  const changedCount = rows.filter((r) => r.changed).length
  const visibleRows = onlyChanged && baseline ? rows.filter((r) => r.changed) : rows

  const baselineOptions = compareCandidates.map((c) => ({
    value: String(c.version),
    label: `基准对比版本：V${c.version} (${c.date.slice(0, 10)})`,
    tone: "brand" as const,
  }))

  return (
    <div className="pcs-stitch-center">
      {/* 快照详情头部卡 */}
      <div className="pcs-inspector-head-card">
        <div className="pcs-inspector-top-row">
          <div className="pcs-inspector-title-group">
            <h2>版本 V{snapshot.version} 快照详情</h2>
            <span className={`pcs-ver-badge ${isCurrent ? "is-live" : "is-hist"}`}>
              {isCurrent ? "● 当前生效" : "历史快照"}
            </span>
            {baseline && (
              <span className="pcs-count-pill">
                较 V{baseline.version} 变更 {changedCount} 项
              </span>
            )}
          </div>

          <div className="pcs-inspector-toolbar">
            {baseline && (
              <ModernToggleSwitch
                variant="pill"
                checked={onlyChanged}
                label="只看本版本变更"
                ariaLabel="只看本版本变更"
                onChange={setOnlyChanged}
              />
            )}

            {baselineOptions.length > 0 && baseline && (
              <ModernRichSelect
                value={String(baseline.version)}
                menuTitle="切换对比基准快照"
                options={baselineOptions}
                ariaLabel="选择对比基准版本"
                minWidth={240}
                onChange={(val) => onChangeCompareVersion(Number(val))}
              />
            )}

            <button type="button" className="pcs-back-edit-btn" onClick={onBackToEdit}>
              <ArrowLeft size={14} />
              <span>返回开关配置</span>
            </button>
          </div>
        </div>

        <div className="pcs-inspector-meta-line">
          <span>
            发布时间：<strong>{snapshot.date}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            发布审批人：<strong>{snapshot.author ?? "药厂合规管理员"}</strong>
          </span>
          <span className="pcs-inspector-meta-spacer" aria-hidden="true" />
          <span
            className={`pcs-use-version${isCurrent ? " is-on" : ""}${activateDisabled ? " is-disabled" : ""}`}
            title={isCurrent ? "该版本已是当前生效版本" : "打开后需二次确认，确认后该版本成为当前生效版本"}
          >
            <span>使用该版本</span>
            <button
              type="button"
              role="switch"
              aria-checked={isCurrent}
              aria-label="使用该版本"
              className="pcs-use-version-switch"
              disabled={isCurrent || activateDisabled}
              onClick={() => onRequestActivate()}
            >
              <span className="pcs-use-version-thumb" />
            </button>
          </span>
        </div>
      </div>

      {/* 三列红绿胶囊对比表 */}
      <section className="pcs-stitch-card">
        <div className="pcs-diff-card-head">
          <div>
            <h3>通用要求 · V{snapshot.version} {onlyChanged && baseline ? "变更明细" : "完整快照"}</h3>
            <span>
              {baseline
                ? `较 V${baseline.version} 共 ${changedCount} 项规则变更`
                : `共 ${rows.length} 项初始基线规则`}
            </span>
          </div>
          {changedCount > 0 && <span className="pcs-count-pill">{changedCount}项变更</span>}
        </div>

        <div className="pcs-vdiff-table-head" aria-hidden="true">
          <span>规则名称与业务定义</span>
          <span>
            {baseline
              ? `对比详情 (V${baseline.version} 原配置值 → V${snapshot.version} 新配置值)`
              : `V${snapshot.version} 配置值`}
          </span>
          <span>触发逻辑与执行后果变化</span>
        </div>

        {visibleRows.length > 0 ? (
          <div className="pcs-vdiff-list">
            {visibleRows.map(({ rule, current, previous: prev, changed }) => (
              <div className={`pcs-vdiff-row${changed ? " is-changed" : ""}`} key={rule.name}>
                <div className="pcs-vdiff-col-name">
                  {changed && <span className="pcs-dirty-bar-mark" aria-hidden="true" />}
                  <strong>{rule.name}</strong>
                  {changed && <span className="pcs-dirty-pill">变更</span>}
                </div>

                <div className="pcs-vdiff-col-val">
                  {changed && prev && baseline ? (
                    <div className="pcs-vdiff-pills">
                      <span className="pcs-vdiff-old-pill">
                        <em>V{baseline.version}</em>
                        <span>{prev.value}</span>
                      </span>
                      <ArrowRight size={14} className="pcs-val-arrow" aria-hidden="true" />
                      <span className="pcs-vdiff-new-pill">
                        <em>V{snapshot.version}</em>
                        <span>{current.value}</span>
                      </span>
                    </div>
                  ) : (
                    <span className="pcs-vdiff-static-pill">{current.value}</span>
                  )}
                </div>

                <div className="pcs-vdiff-col-res">
                  <span>{current.result}</span>
                  {changed && prev && prev.result !== current.result && (
                    <small>原：{prev.result}</small>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="pcs-empty-card">
            本版本较 V{baseline?.version} 无通用要求变更项。
            <button type="button" onClick={() => setOnlyChanged(false)}>
              查看全部 {rows.length} 项快照配置
            </button>
          </div>
        )}
      </section>

      <div className="pcs-scope-notice-card">
        <CheckCircle2 size={17} />
        <div>
          <strong>生效范围说明：</strong>
          新版本仅影响发布后新发起的业务；进行中与已提交归档的记录保留历史生效快照规则，不追溯重新计算。
        </div>
      </div>
    </div>
  )
}
