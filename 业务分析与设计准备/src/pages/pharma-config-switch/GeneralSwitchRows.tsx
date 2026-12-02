/**
 * 「通用要求」内的两项拜访开关行（原「拜访开关总览」收拢后迁入的保留项）：
 * - 拜访照片最少上传张数：医院 / 商业 / 药房分栏设置，富语义下拉选择张数策略
 * - 医药代表备案校验：多选需触发校验的拜访类型 + 开关
 * 行结构沿用 pcs-inline-row，与通用要求其余规则行同卡片展示；读写 unified::通用要求:: 规则键。
 */
import { useState } from "react"
import { RotateCcw } from "lucide-react"
import {
  FILING_VISIT_TYPES,
  GENERAL_PHOTO_SCOPES,
  GENERAL_SCENE,
  GENERAL_SWITCHES,
  VISIT_PHOTO_OPTIONS,
  getRule,
  sameRule,
  switchKey,
  type SwitchConfig,
  type SwitchRule,
} from "../../data/pharmaSwitchRules"
import {
  ModernMultiTagSelect,
  ModernRichSelect,
  ModernToggleSwitch,
} from "./ModernSwitchControls"

function parseFilingTypes(value: string): { enabled: boolean; types: string[] } {
  if (!value.startsWith("开启")) {
    return { enabled: false, types: ["医院·学术拜访", "商业拜访"] }
  }
  const match = value.match(/开启[（(](.+)[）)]/)
  if (!match) return { enabled: true, types: ["医院·学术拜访"] }
  const parsed = match[1]
    .split(/[、,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
  return { enabled: true, types: parsed.length > 0 ? parsed : ["医院·学术拜访"] }
}

interface Props {
  live: SwitchConfig
  merged: SwitchConfig
  drafts: SwitchConfig
  readOnly: boolean
  /** 形如 `${scene}::${ruleName}`；照片行命中商业 / 药房分栏时自动切到该分栏 */
  highlightedRule: string | null
  /** 配置目录搜索关键词（已转小写），命中开关名称时高亮 */
  keyword: string
  onSaveRule: (base: SwitchRule, next: SwitchRule) => void
  onResetRule: (base: SwitchRule) => void
}

export function GeneralSwitchRows({
  live,
  merged,
  drafts,
  readOnly,
  highlightedRule,
  keyword,
  onSaveRule,
  onResetRule,
}: Props) {
  const [photoScope, setPhotoScope] = useState(GENERAL_PHOTO_SCOPES[0].key)
  const photoMeta = GENERAL_SWITCHES.find((m) => m.kind === "photo_select")!
  const filingMeta = GENERAL_SWITCHES.find((m) => m.kind === "filing_types")!

  const hitScope = GENERAL_PHOTO_SCOPES.find(
    (s) => highlightedRule === `${GENERAL_SCENE}::${s.ruleName}`,
  )
  const scope = hitScope ?? GENERAL_PHOTO_SCOPES.find((s) => s.key === photoScope) ?? GENERAL_PHOTO_SCOPES[0]

  const isDirty = (base: SwitchRule) => !!drafts[switchKey(GENERAL_SCENE, base.name)]
  const isHit = (base: SwitchRule, name: string) =>
    highlightedRule === `${GENERAL_SCENE}::${base.name}` || (!!keyword && name.toLowerCase().includes(keyword))

  const photoActive = getRule(live, GENERAL_SCENE, scope.fallback)
  const photoCurrent = getRule(merged, GENERAL_SCENE, scope.fallback)
  const photoChanged = !sameRule(photoActive, photoCurrent)
  const photoAnyDirty = GENERAL_PHOTO_SCOPES.some((s) => isDirty(s.fallback))

  const filingActive = getRule(live, GENERAL_SCENE, filingMeta.base)
  const filingCurrent = getRule(merged, GENERAL_SCENE, filingMeta.base)
  const filingChanged = !sameRule(filingActive, filingCurrent)
  const filingState = parseFilingTypes(filingCurrent.value)

  const resetButton = (base: SwitchRule, changed: boolean) =>
    changed && !readOnly ? (
      <button
        type="button"
        className="pcs-reset-btn"
        title="撤销本项草稿修改"
        aria-label={`撤销${base.name}修改`}
        onClick={() => onResetRule(base)}
      >
        <RotateCcw size={13} />
      </button>
    ) : null

  return (
    <>
      <div
        id={`switch-row-${scope.fallback.name}`}
        className={`pcs-inline-row${photoAnyDirty ? " is-dirty" : ""}${isHit(scope.fallback, photoMeta.name) ? " is-hit" : ""}`}
      >
        <div className="pcs-inline-meta">
          <div className="pcs-inline-title">
            <span>{photoMeta.name}</span>
            {photoAnyDirty && <span className="pcs-dirty-pill">待发布</span>}
          </div>
          <div className="pcs-inline-desc">
            <span>{photoCurrent.result}</span>
            {photoChanged && (
              <span className="pcs-diff-origin">
                生效值：{photoActive.value}
                {" → "}草稿：{photoCurrent.value}
              </span>
            )}
          </div>
        </div>

        <div className="pcs-inline-controls">
          <div className="pcs-photo-control-stack">
            <div className="pcs-segmented" role="group" aria-label="选择拜访类型">
              {GENERAL_PHOTO_SCOPES.map((sc) => (
                <button
                  key={sc.key}
                  type="button"
                  className={scope.key === sc.key ? "active" : ""}
                  disabled={readOnly}
                  onClick={() => setPhotoScope(sc.key)}
                >
                  {sc.label.replace("拜访", "")}
                  {isDirty(sc.fallback) && <span className="pcs-mini-dot" aria-hidden="true" />}
                </button>
              ))}
            </div>
            <ModernRichSelect
              value={photoCurrent.value}
              menuTitle="选择照片核验策略"
              options={VISIT_PHOTO_OPTIONS}
              dirtyHighlight={photoChanged}
              disabled={readOnly}
              ariaLabel={scope.fallback.name}
              minWidth={175}
              onChange={(nextVal) => {
                const matched = VISIT_PHOTO_OPTIONS.find((o) => o.value === nextVal)
                onSaveRule(scope.fallback, {
                  ...scope.fallback,
                  value: nextVal,
                  result: matched?.result ?? scope.fallback.result,
                })
              }}
            />
          </div>
          {resetButton(scope.fallback, photoChanged)}
        </div>
      </div>

      <div
        id={`switch-row-${filingMeta.base.name}`}
        className={`pcs-inline-row${filingChanged ? " is-dirty" : ""}${isHit(filingMeta.base, filingMeta.name) ? " is-hit" : ""}`}
      >
        <div className="pcs-inline-meta">
          <div className="pcs-inline-title">
            <span>{filingMeta.name}</span>
            {filingChanged && <span className="pcs-dirty-pill">待发布</span>}
          </div>
          <div className="pcs-inline-desc">
            <span>{filingCurrent.result}</span>
            {filingChanged && (
              <span className="pcs-diff-origin">
                生效值：{filingActive.value}
                {" → "}草稿：{filingCurrent.value}
              </span>
            )}
          </div>
        </div>

        <div className="pcs-inline-controls">
          <div className="pcs-filing-controls">
            {filingState.enabled && (
              <ModernMultiTagSelect
                selected={filingState.types}
                options={FILING_VISIT_TYPES}
                disabled={readOnly}
                ariaLabel="选择需触发备案校验的拜访类型"
                onChange={(nextTypes) => {
                  onSaveRule(filingMeta.base, {
                    ...filingMeta.base,
                    value: `开启（${nextTypes.join("、")}）`,
                    result: filingMeta.onResult ?? filingMeta.base.result,
                  })
                }}
              />
            )}
            <ModernToggleSwitch
              variant="primary"
              checked={filingState.enabled}
              disabled={readOnly}
              ariaLabel={filingMeta.name}
              onChange={(on) => {
                onSaveRule(filingMeta.base, {
                  ...filingMeta.base,
                  value: on ? `开启（${filingState.types.join("、")}）` : "关闭",
                  result: on
                    ? filingMeta.onResult ?? filingMeta.base.result
                    : filingMeta.offResult ?? "关闭医药代表备案校验",
                })
              }}
            />
          </div>
          {resetButton(filingMeta.base, filingChanged)}
        </div>
      </div>
    </>
  )
}
