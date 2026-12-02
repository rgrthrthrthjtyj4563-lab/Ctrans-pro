/**
 * 药厂配置开关（完整三栏版：参考 `5fa411f7e801444d993abb05a641a8c4` 配置目录 + 墨绿主题拜访开关板块 + AI/版本协同侧栏）：
 * - 左栏（212px）：配置目录（搜索框 + 「全局与流程」可折叠组 + 「业务场景」列表，带模块图标、规则数与待发布角标）
 * - 中栏（自适应宽画布）：通用要求（含迁入的拜访照片张数、备案校验两项开关）、医院 / 商业 / 药房拜访与问卷、成果验收、版本快照 Diff 对比
 * - 右栏（336px）：常驻协同侧栏，面板由顶栏「AI 配置助手 / 版本记录 (V3)」按钮切换
 */
import { useCallback, useMemo, useState } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  History,
  Hospital,
  LockKeyhole,
  PanelRightClose,
  PanelRightOpen,
  Pill,
  Search,
  SlidersHorizontal,
  Sparkles,
  Store,
  UploadCloud,
  X,
} from "lucide-react"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { Tag } from "../components/StatusTag"
import type { ToastMessage } from "../components/Toast"
import { useAcceptance } from "../context/AcceptanceContext"
import { usePermission } from "../context/PermissionContext"
import { PHARMA_ACCEPT_DEPARTMENTS } from "../data/acceptanceData"
import {
  GENERAL_SCENE,
  GENERAL_SWITCHES,
  GENERAL_SWITCH_BASE_RULES,
  PHARMA_RULE_GROUPS,
  PHARMA_SWITCH_SCENARIOS,
  REVIEW_BASE_RULE,
  REVIEW_SCENE,
  encodeAcceptanceRule,
  getRule,
  isFixedRule,
  parseAcceptanceRule,
  rulesForScene,
  sameRule,
  switchKey,
  type SwitchRule,
  type SwitchSnapshot,
} from "../data/pharmaSwitchRules"
import { usePharmaSwitchConfig } from "../hooks/usePharmaSwitchConfig"
import type { NavigateFn, Role } from "../types"
import { AIConfigAssistant, type AIProposalItem } from "./pharma-config-switch/AIConfigAssistant"
import { GeneralSwitchRows } from "./pharma-config-switch/GeneralSwitchRows"
import { InlineRuleRow } from "./pharma-config-switch/InlineRuleRow"
import { PublishDialog } from "./pharma-config-switch/PublishDialog"
import { ReviewFlow } from "./pharma-config-switch/ReviewFlow"
import { VersionDiffInspector, VersionTimelinePanel } from "./pharma-config-switch/VersionHistory"
import "./pharma-config-switch/pharma-config-switch.css"

type NavId = "__review__" | (typeof PHARMA_SWITCH_SCENARIOS)[number]

const BUSINESS_SCENARIOS = PHARMA_SWITCH_SCENARIOS.filter((s) => s !== GENERAL_SCENE)

const SCENARIO_ICONS: Record<string, typeof Hospital> = {
  医院拜访: Hospital,
  商业拜访: Store,
  药房拜访: Pill,
  问卷: ClipboardList,
}

interface Props {
  addToast: (msg: Omit<ToastMessage, "id">) => void
  currentRole?: Role
  navigate?: NavigateFn
}

export function PharmaConfigSwitch({ addToast, navigate }: Props) {
  const { principal, can, logAudit } = usePermission()
  const readOnly = !can("business-switch", "edit")
  const pharmaTenantId = principal.realm === "TENANT" ? principal.tenantId : ""
  const pharmaName = principal.realm === "TENANT" ? principal.tenantName : ""

  const {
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
  } = usePharmaSwitchConfig(pharmaTenantId)

  const [activeNav, setActiveNav] = useState<NavId>(GENERAL_SCENE)
  const [query, setQuery] = useState("")
  const [globalNavOpen, setGlobalNavOpen] = useState(true)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    () => Object.fromEntries(PHARMA_RULE_GROUPS.map((g) => [g.title, true])),
  )
  const [highlightedRule, setHighlightedRule] = useState<string | null>(null)
  const [dialog, setDialog] = useState<null | "publish" | "diff" | "discard" | "activate">(null)

  const [panelOpen, setPanelOpen] = useState(true)
  const [panelTab, setPanelTab] = useState<"ai" | "version">("ai")

  const [inspectingSnapshot, setInspectingSnapshot] = useState<SwitchSnapshot | null>(null)
  const [compareVersion, setCompareVersion] = useState<number | null>(null)

  // ── 成果验收配置联动 ──
  const { config: acceptConfig, saveConfig: saveAcceptanceConfig } = useAcceptance()
  const acceptBase = useMemo(
    () => encodeAcceptanceRule(acceptConfig.levels, acceptConfig.departments),
    [acceptConfig],
  )
  const acceptRule = getRule(merged, REVIEW_SCENE, acceptBase)
  const acceptParsed = parseAcceptanceRule(acceptRule)
  const acceptDepartments = Array.from({ length: 3 }, (_, i) => {
    if (acceptParsed && i < acceptParsed.levels) return acceptParsed.departments[i] ?? "销售部"
    return acceptConfig.departments[i] ?? PHARMA_ACCEPT_DEPARTMENTS[i] ?? "销售部"
  })
  // 页面只提供一级 / 两级：旧数据若为三级，按两级展示，发布时即落为两级
  const acceptEditing = {
    levels: Math.min(acceptParsed?.levels ?? acceptConfig.levels, 2),
    departments: acceptDepartments,
  }
  const acceptanceDirty = !sameRule(acceptRule, acceptBase)

  const resolveBase = useCallback(
    (scene: string, name: string, next: SwitchRule): SwitchRule => {
      // 通用要求里迁入的两项开关不在 rulesForScene 内，基线单独解析
      const generalSwitch =
        scene === GENERAL_SCENE ? GENERAL_SWITCH_BASE_RULES.find((r) => r.name === name) : undefined
      if (generalSwitch) return generalSwitch
      if (scene === REVIEW_SCENE) return name === REVIEW_BASE_RULE.name ? REVIEW_BASE_RULE : acceptBase
      return rulesForScene(scene).find((r) => r.name === name) ?? next
    },
    [acceptBase],
  )

  const autoReviewRule = getRule(merged, REVIEW_SCENE, REVIEW_BASE_RULE)
  const autoReview = autoReviewRule.value === "合格自动通过"
  const autoReviewDirty = !!state.drafts[switchKey(REVIEW_SCENE, REVIEW_BASE_RULE.name)]

  /** 各目录节点待发布草稿数 */
  const dirtyCountOf = useCallback(
    (nav: NavId): number => {
      if (nav === GENERAL_SCENE) {
        const switchDirty = GENERAL_SWITCH_BASE_RULES.filter(
          (r) => !!state.drafts[switchKey(GENERAL_SCENE, r.name)],
        ).length
        const inlineDirty = rulesForScene(nav).filter((r) => !!state.drafts[switchKey(nav, r.name)]).length
        return switchDirty + inlineDirty
      }
      if (nav === "__review__") {
        return (autoReviewDirty ? 1 : 0) + (acceptanceDirty ? 1 : 0)
      }
      return rulesForScene(nav).filter(
        (r) => r.name !== "计费方式" && !!state.drafts[switchKey(nav, r.name)],
      ).length
    },
    [state.drafts, autoReviewDirty, acceptanceDirty],
  )

  /** 目录项规则总数（用于配置目录右侧灰字展示） */
  const ruleCountOf = useCallback((nav: NavId): number => {
    if (nav === GENERAL_SCENE) {
      const editable = rulesForScene(nav).filter((r) => !isFixedRule(r)).length
      return editable + GENERAL_SWITCHES.length
    }
    if (nav === "__review__") return 2
    return rulesForScene(nav).filter((r) => r.name !== "计费方式" && !isFixedRule(r)).length
  }, [])

  const keyword = query.trim().toLowerCase()
  const matchNav = useCallback(
    (nav: NavId): boolean => {
      if (!keyword) return true
      if (nav === "__review__") {
        return "成果验收审核方式默认人工合格自动通过部门".includes(keyword)
      }
      if (
        nav === GENERAL_SCENE &&
        GENERAL_SWITCHES.some((m) => `${m.name} ${m.description}`.toLowerCase().includes(keyword))
      ) {
        return true
      }
      return (
        nav.toLowerCase().includes(keyword) ||
        rulesForScene(nav).some((r) => r.name.toLowerCase().includes(keyword))
      )
    },
    [keyword],
  )

  const handleSaveSceneRule = (scene: string, base: SwitchRule, next: SwitchRule) => {
    saveRule(scene, next, base)
  }

  const handleResetSceneRule = (scene: string, base: SwitchRule) => {
    const active = getRule(state.live, scene, base)
    saveRule(scene, active, base)
  }

  const handleAutoReviewChange = (auto: boolean) => {
    saveRule(
      REVIEW_SCENE,
      { ...REVIEW_BASE_RULE, value: auto ? "合格自动通过" : "默认人工" },
      REVIEW_BASE_RULE,
    )
  }

  /**
   * 验收级数变更。页面上的验收方固定展示为「第 1 级服务提供方 / 第 2 级药厂」，不再选部门；
   * 底层 departments 维持原值不动——任务执行、拜访管理等页面的审核权限仍按它判断。
   */
  const handleAcceptanceChange = (levels: number) => {
    saveRule(REVIEW_SCENE, encodeAcceptanceRule(levels, acceptDepartments), acceptBase)
  }

  const handleApplyAIProposals = (items: AIProposalItem[]) => {
    if (items.length === 0) return
    for (const item of items) {
      saveRule(item.scene, item.next, resolveBase(item.scene, item.base.name, item.base))
    }
    const first = items[0]
    setInspectingSnapshot(null)
    setActiveNav(first.scene as NavId)
    setHighlightedRule(`${first.scene}::${first.base.name}`)
    window.setTimeout(() => {
      const el = document.getElementById(`switch-row-${first.base.name}`)
      el?.scrollIntoView({ behavior: "smooth", block: "center" })
    }, 80)
    window.setTimeout(() => setHighlightedRule(null), 3600)
    addToast({
      type: "success",
      title: `已采纳 ${items.length} 项建议至草稿`,
      description: `已定位至「${first.base.name}」，核对无误后请点击底部发布配置生效。`,
    })
  }

  const doPublish = () => {
    if (!draftCount) return
    const errors = [...conflicts]
    // 验收方已固定，级数切换不再需要逐级补部门，仅校验级数值本身可解析
    if (acceptanceDirty) {
      const parsed = parseAcceptanceRule(acceptRule)
      if (!parsed) {
        errors.push("成果验收流程配置不完整：请重新选择验收级数")
      }
    }
    if (errors.length) {
      addToast({ type: "error", title: "暂不能发布", description: errors[0] })
      return
    }
      if (acceptanceDirty) {
        try {
          // 级数超过两级的旧值落为两级（页面已无三级选项）
          const nextLevels = Math.min(acceptEditing.levels, 2)
          saveAcceptanceConfig({ levels: nextLevels, departments: acceptEditing.departments.slice(0, nextLevels) })
      } catch {
        addToast({ type: "error", title: "发布失败", description: "成果验收流程保存失败，发布已中止，请重试。" })
        return
      }
    }
    const result = publish()
    if (!result.ok) {
      addToast({ type: "error", title: "发布失败", description: result.errors[0] ?? "未知错误" })
      return
    }
    logAudit({
      module: "药厂配置开关",
      action: "发布配置",
      target: `V${result.version}（${result.count}项调整）`,
      resource: "business-switch.edit",
      decision: "允许",
      reason: "药厂管理员发布配置开关草稿",
      result: "成功",
    })
    setDialog(null)
    addToast({
      type: "success",
      title: `V${result.version} 已发布生效`,
      description: "仅影响新发起的业务；进行中与已提交记录保留原规则。",
    })
  }

  /** 「使用该版本」二次确认后切换生效版本 */
  const doActivateVersion = () => {
    const target = inspectingSnapshot?.version
    if (target == null) {
      setDialog(null)
      return
    }
    const result = activateVersion(target)
    if (!result.ok) {
      addToast({ type: "error", title: "切换失败", description: result.errors[0] ?? "未知错误" })
      setDialog(null)
      return
    }
    logAudit({
      module: "药厂配置开关",
      action: "切换生效版本",
      target: `V${result.version}`,
      resource: "business-switch.edit",
      decision: "允许",
      reason: "药厂管理员将历史快照设为当前生效版本",
      result: "成功",
    })
    setDialog(null)
    addToast({
      type: "success",
      title: `V${result.version} 已设为当前生效版本`,
      description: "仅影响切换后新发起的业务；进行中与已提交记录保留原规则。",
    })
  }

  /** 渲染单个细分业务场景画布 */
  const renderSceneContent = (scene: (typeof PHARMA_SWITCH_SCENARIOS)[number]) => {
    const allRules = rulesForScene(scene).filter((r) => r.name !== "计费方式")
    const fixedRules = allRules.filter(isFixedRule)
    const editableRules = allRules.filter((r) => !isFixedRule(r))

    const renderEditableRow = (base: SwitchRule) => {
      const active = getRule(state.live, scene, base)
      const current = getRule(merged, scene, base)
      const changed = !sameRule(active, current)
      const isHit =
        highlightedRule === `${scene}::${base.name}` ||
        (!!keyword && base.name.toLowerCase().includes(keyword))

      return (
        <InlineRuleRow
          key={base.name}
          base={base}
          active={active}
          current={current}
          changed={changed}
          readOnly={readOnly}
          highlighted={isHit}
          onChange={(next) => handleSaveSceneRule(scene, base, next)}
          onReset={() => handleResetSceneRule(scene, base)}
        />
      )
    }

    return (
      <div className="pcs-stitch-center">
        <div className="pcs-banner-card">
          <div className="pcs-banner-left">
            <div className="pcs-banner-titles">
              <h2>{scene}</h2>
              <span className="pcs-count-pill">
                {editableRules.length + (scene === GENERAL_SCENE ? GENERAL_SWITCHES.length : 0)} 项可配置
              </span>
            </div>
            <p>
              {scene === GENERAL_SCENE
                ? "适用于全部业务场景的基础提交要求；调整后自动暂存草稿，发布后生效。"
                : "本场景的提交校验规则；直接修改即暂存草稿，无需逐项弹窗。"}
            </p>
          </div>
          {readOnly && <Tag color="default" label="当前身份仅查看" />}
        </div>

        {scene === "医院拜访" ? (
          <div className="pcs-cards-stack">
            {PHARMA_RULE_GROUPS.map((group) => {
              const groupEditable = group.rules.filter((r) => !isFixedRule(r))
              if (!groupEditable.length) return null
              const groupDirtyCount = groupEditable.filter(
                (r) => !!state.drafts[switchKey(scene, r.name)],
              ).length
              const isOpen = !!keyword || openGroups[group.title]
              return (
                <section className="pcs-stitch-card" key={group.title}>
                  <button
                    type="button"
                    className="pcs-stitch-card-head"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpenGroups((prev) => ({ ...prev, [group.title]: !prev[group.title] }))
                    }
                  >
                    <div className="pcs-stitch-card-title">
                      <span className="pcs-card-icon-box" aria-hidden="true">
                        <SlidersHorizontal size={15} />
                      </span>
                      <strong>{group.title}</strong>
                      <span>{group.description}</span>
                    </div>
                    <div className="pcs-stitch-card-right">
                      {groupDirtyCount > 0 ? (
                        <span className="pcs-dirty-summary-pill">{groupDirtyCount}项待发布</span>
                      ) : (
                        <span className="pcs-neutral-count-pill">{groupEditable.length} 项规则</span>
                      )}
                      <ChevronUp
                        size={16}
                        className="pcs-card-chevron"
                        style={{ transform: isOpen ? "none" : "rotate(180deg)" }}
                      />
                    </div>
                  </button>
                  {isOpen && <div className="pcs-stitch-rows">{groupEditable.map(renderEditableRow)}</div>}
                </section>
              )
            })}
          </div>
        ) : (
          <section className="pcs-stitch-card">
            <div className="pcs-stitch-rows">
                {editableRules.length > 0 ? (
                  editableRules.map(renderEditableRow)
                ) : (
                  <div className="pcs-empty-hint">本场景的校验规则均为系统内置固定规则，请在下方查看。</div>
                )}
                {scene === GENERAL_SCENE && (
                  <GeneralSwitchRows
                    live={state.live}
                    merged={merged}
                    drafts={state.drafts}
                    readOnly={readOnly}
                    highlightedRule={highlightedRule}
                    keyword={keyword}
                    onSaveRule={(base, next) => handleSaveSceneRule(GENERAL_SCENE, base, next)}
                    onResetRule={(base) => handleResetSceneRule(GENERAL_SCENE, base)}
                  />
                )}
              </div>
            </section>
        )}

        {fixedRules.length > 0 && (
          <details className="pcs-fixed-drawer">
            <summary className="pcs-fixed-trigger">
              <span>
                <LockKeyhole size={13} />
                系统内置固定规则（不可更改 · {fixedRules.length} 项）
              </span>
              <ChevronDown size={14} className="pcs-fixed-chevron" />
            </summary>
            <div className="pcs-fixed-list">
              {fixedRules.map((r) => (
                <div className="pcs-fixed-item" key={r.name}>
                  <strong>{r.name}</strong>
                  <span className="pcs-fixed-val">{r.value}</span>
                  <span className="pcs-fixed-res">{r.result}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    )
  }

  const globalItems: { id: NavId; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: "通用要求", label: "通用要求", icon: SlidersHorizontal },
    { id: "__review__", label: "成果验收", icon: CheckCircle2 },
  ]

  const visibleGlobals = globalItems.filter((item) => matchNav(item.id))
  const visibleScenarios = BUSINESS_SCENARIOS.filter((s) => matchNav(s))

  return (
    <div className="pcs-root">
      {/* 单层简洁顶栏 */}
      <header className="pcs-top-bar">
        <div className="pcs-top-left">
          <span className="pcs-top-title">药厂配置开关</span>
          {pharmaName && <span className="pcs-tenant-pill">{pharmaName}</span>}
          <span className="pcs-live-ver-pill">
            <span className="pcs-live-ver-dot" aria-hidden="true" />
            <span>当前生效 V{version}</span>
          </span>
          <span className="pcs-top-divider" aria-hidden="true" />
          <p className="pcs-top-subtitle">
            按业务场景一站式配置拜访开关、校验规则、计费方式与审核链路；修改自动暂存草稿，统一发布后生效。
          </p>
        </div>

        <div className="pcs-top-right">
          <div className="pcs-top-collab-tabs" role="group" aria-label="右侧协同面板切换">
            <button
              type="button"
              className={panelOpen && panelTab === "ai" ? "is-active" : ""}
              onClick={() => {
                setPanelOpen(true)
                setPanelTab("ai")
              }}
            >
              <Sparkles size={14} />
              <span>AI 配置助手</span>
            </button>
            <button
              type="button"
              className={panelOpen && panelTab === "version" ? "is-active" : ""}
              onClick={() => {
                setPanelOpen(true)
                setPanelTab("version")
              }}
            >
              <History size={14} />
              <span>版本记录 (V{version})</span>
              <em className="pcs-top-tab-count">{state.history.length}</em>
            </button>
          </div>

          <button
            type="button"
            className="pcs-panel-toggle-btn"
            title={panelOpen ? "收起右侧协同侧栏" : "展开右侧协同侧栏"}
            aria-label={panelOpen ? "收起右侧协同侧栏" : "展开右侧协同侧栏"}
            onClick={() => setPanelOpen((v) => !v)}
          >
            {panelOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
        </div>
      </header>

      {/* 三栏主体：左侧配置目录 + 中央主配置画布 + 右侧协同侧栏 */}
      <div className="pcs-workbench-body">
        {/* 左栏：参考 `5fa411f7e801444d993abb05a641a8c4` 样式的配置目录 */}
        <aside className="pcs-dir-sidebar" aria-label="配置目录">
          <div className="pcs-dir-header">
            <div className="pcs-dir-title">
              <SlidersHorizontal size={14} className="pcs-dir-title-icon" />
              <strong>配置目录</strong>
            </div>
            <span>{globalItems.length + BUSINESS_SCENARIOS.length} 个模块</span>
          </div>

          <search className="pcs-dir-search">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              name="dir-filter"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索场景或规则名称..."
              aria-label="搜索场景或规则名称"
            />
            {query && (
              <button
                type="button"
                className="pcs-dir-clear"
                onClick={() => setQuery("")}
                aria-label="清除搜索"
              >
                <X size={12} />
              </button>
            )}
          </search>

          <nav className="pcs-dir-nav" aria-label="配置模块列表">
            {/* 分组 1：全局与流程 */}
            {visibleGlobals.length > 0 && (
              <div className="pcs-dir-section">
                <button
                  type="button"
                  className="pcs-dir-section-head"
                  aria-expanded={globalNavOpen}
                  onClick={() => setGlobalNavOpen((v) => !v)}
                >
                  <span>全局与流程</span>
                  <ChevronDown
                    size={13}
                    style={{
                      transform: globalNavOpen ? "none" : "rotate(-90deg)",
                      transition: "transform 140ms ease",
                    }}
                  />
                </button>

                {(globalNavOpen || !!keyword) && (
                  <div className="pcs-dir-items">
                    {visibleGlobals.map((item) => {
                      const Icon = item.icon
                      const dirty = dirtyCountOf(item.id)
                      const count = ruleCountOf(item.id)
                      const active = !inspectingSnapshot && activeNav === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`pcs-dir-item${active ? " is-active" : ""}`}
                          onClick={() => {
                            setInspectingSnapshot(null)
                            setActiveNav(item.id)
                          }}
                        >
                          <span className="pcs-dir-item-left">
                            <Icon size={14} className="pcs-dir-icon" />
                            <span>{item.label}</span>
                          </span>
                          {dirty > 0 ? (
                            <span className="pcs-dir-dirty-badge">{dirty} 待发布</span>
                          ) : (
                            <span className="pcs-dir-count">{count}项</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 分组 2：业务场景 */}
            {visibleScenarios.length > 0 && (
              <div className="pcs-dir-section pcs-dir-section--bordered">
                <div className="pcs-dir-section-head is-static">
                  <span>业务场景 ({BUSINESS_SCENARIOS.length})</span>
                  <em className="pcs-dir-live-chip">生效中</em>
                </div>

                <div className="pcs-dir-items">
                  {visibleScenarios.map((scene) => {
                    const Icon = SCENARIO_ICONS[scene] ?? Hospital
                    const dirty = dirtyCountOf(scene)
                    const active = !inspectingSnapshot && activeNav === scene
                    return (
                      <button
                        key={scene}
                        type="button"
                        className={`pcs-dir-item${active ? " is-active" : ""}`}
                        onClick={() => {
                          setInspectingSnapshot(null)
                          setActiveNav(scene)
                        }}
                      >
                        <span className="pcs-dir-item-left">
                          <Icon size={14} className="pcs-dir-icon" />
                          <span>{scene}</span>
                        </span>
                        {dirty > 0 && <span className="pcs-dir-dirty-badge">{dirty} 待发布</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {visibleGlobals.length === 0 && visibleScenarios.length === 0 && (
              <div className="pcs-dir-empty">
                未找到匹配的模块
                <button type="button" onClick={() => setQuery("")}>
                  清除搜索
                </button>
              </div>
            )}
          </nav>
        </aside>

        {/* 中栏：主配置画布 + 底部悬浮草稿发布条 */}
        <div className="pcs-main-column">
          <main className="pcs-main-scroll">
            {storageError && (
              <div className="pcs-storage-alert" role="alert">
                <AlertTriangle size={15} />
                本地草稿存储失败，请勿刷新页面。
              </div>
            )}

            {inspectingSnapshot ? (
              <VersionDiffInspector
                snapshot={inspectingSnapshot}
                history={state.history}
                activeVersion={version}
                compareVersion={compareVersion}
                onChangeCompareVersion={setCompareVersion}
                onRequestActivate={readOnly ? () => {} : () => setDialog("activate")}
                activateDisabled={readOnly}
                onBackToEdit={() => setInspectingSnapshot(null)}
              />
            ) : activeNav === "__review__" ? (
              <div className="pcs-stitch-center">
                <ReviewFlow
                  autoReview={autoReview}
                  autoReviewDirty={autoReviewDirty}
                  onAutoReviewChange={readOnly ? () => {} : handleAutoReviewChange}
                  acceptance={{ levels: acceptEditing.levels }}
                  onAcceptanceChange={readOnly ? () => {} : handleAcceptanceChange}
                  acceptanceDirty={acceptanceDirty}
                  readOnly={readOnly}
                />
              </div>
            ) : (
              renderSceneContent(activeNav)
            )}
          </main>

          {/* 底部悬浮毛玻璃草稿发布栏 */}
          {!readOnly && draftCount > 0 && !inspectingSnapshot && (
            <div className="pcs-floating-bar-outer" role="region" aria-label="待发布变更操作栏">
              <div className="pcs-floating-bar-inner">
                <div className="pcs-floating-left">
                  <div className="pcs-pulse-box" aria-hidden="true">
                    <span className="pcs-pulse-dot" />
                  </div>
                  <div className="pcs-floating-texts">
                    <div className="pcs-floating-title-row">
                      <strong>已暂存 {draftCount} 项未发布修改</strong>
                      <span className="pcs-pending-mini-tag">待审批发布</span>
                    </div>
                    <p>修改已暂存于本地草稿缓冲区，发布前不影响药厂线上真实拜访核销</p>
                  </div>
                </div>

                <div className="pcs-floating-actions">
                  <button
                    type="button"
                    className="pcs-float-btn-outline"
                    onClick={() => setDialog("diff")}
                  >
                    查看差异
                  </button>
                  <button
                    type="button"
                    className="pcs-float-btn-danger"
                    onClick={() => setDialog("discard")}
                  >
                    放弃修改
                  </button>
                  <button
                    type="button"
                    className="pcs-float-btn-primary"
                    onClick={() => setDialog("publish")}
                  >
                    <UploadCloud size={15} />
                    <span>发布配置 ({draftCount} 项待发布)</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 右栏：协同侧栏，面板由顶栏「AI 配置助手 / 版本记录」按钮切换 */}
        {panelOpen && (
          <aside className="pcs-collab-sidebar" aria-label="AI 配置助手与版本记录侧栏">
            {panelTab === "ai" ? (
              <AIConfigAssistant
                config={merged}
                version={version}
                hasDraft={draftCount > 0}
                readOnly={readOnly}
                onApplyProposals={handleApplyAIProposals}
              />
            ) : (
              <VersionTimelinePanel
                history={state.history}
                activeVersion={version}
                inspectingVersion={inspectingSnapshot?.version ?? null}
                onInspectSnapshot={(snap, prev) => {
                  setInspectingSnapshot(snap)
                  setCompareVersion(prev ? prev.version : null)
                }}
                onExitInspect={() => setInspectingSnapshot(null)}
              />
            )}
          </aside>
        )}
      </div>

      {(dialog === "publish" || dialog === "diff") && (
        <PublishDialog
          mode={dialog}
          live={state.live}
          drafts={state.drafts}
          conflicts={conflicts}
          version={version}
          nextVersion={nextVersion}
          draftCount={draftCount}
          resolveBase={resolveBase}
          onClose={() => setDialog(null)}
          onConfirmPublish={doPublish}
          onGoPublish={() => setDialog("publish")}
        />
      )}

      {dialog === "activate" && inspectingSnapshot && (
        <ConfirmDialog
          open
          title={`使用版本 V${inspectingSnapshot.version}？`}
          description={`切换后，当前生效版本由 V${version} 变为 V${inspectingSnapshot.version}，药厂线上配置按该版本的快照生效。`}
          impact="仅影响切换后新发起的业务；进行中与已提交记录保留原规则。切换后如需恢复，可再次选择其他版本。"
          variant="warning"
          confirmLabel={`确认使用 V${inspectingSnapshot.version}`}
          onConfirm={doActivateVersion}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog === "discard" && (
        <ConfirmDialog
          open
          title="放弃全部未发布修改？"
          description={`将撤销当前暂存的 ${draftCount} 项修改，恢复为当前生效版本 V${version}。`}
          impact="放弃后无法恢复本次草稿。"
          variant="warning"
          confirmLabel="确认放弃"
          onConfirm={() => {
            discardDrafts()
            setDialog(null)
            addToast({
              type: "info",
              title: "已放弃草稿修改",
              description: `已恢复为当前生效版本 V${version}。`,
            })
          }}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  )
}
