/**
 * 场景关联计费与全局价格/结算配置区：
 * - 将原本分散在独立「费用控制」Tab 里的规则，按业务归属直接嵌入对应场景下方；
 * - 跨场景的「价格来源」与「结算归集与截止」收拢到「价格与结算规则」全局视图。
 * 底层仍读写 FEE_SCENE 规则键，完全兼容草稿、发布差异与版本快照。
 */
import { Activity, ExternalLink, Package, WalletCards } from "lucide-react"
import { Button } from "../../components/Button"
import { Tag } from "../../components/StatusTag"
import {
  FEE_SCENE,
  feeBaseOf,
  getRule,
  hasFeeDraft,
  type SwitchConfig,
  type SwitchRule,
} from "../../data/pharmaSwitchRules"

export interface FeeOption {
  value: string
  hint: string
  result: string
}

const VISIT_OPTIONS: FeeOption[] = [
  { value: "按次计费", hint: "每条有效拜访计一次费用", result: "每条有效拜访计一次" },
  { value: "按天计费", hint: "同专员、同场景、同一天的多条记录合计一天", result: "同组多记录合计一天" },
]

const PRICE_SOURCE_OPTIONS: FeeOption[] = [
  { value: "普通价", hint: "按价目表统一价格取价", result: "按价目表统一价取价" },
  { value: "区域价", hint: "按客户所在地区的区域档位取价；缺档位时费用待计算", result: "按区域档位取价；缺档位费用待计算" },
]

export const FEE_OPTIONS: Record<string, FeeOption[]> = {
  库存计费单位: [
    { value: "按条计费", hint: "每条有效记录分别计算费用", result: "保留全部有效业务记录" },
    { value: "同专员、同品种、同月、同客户合计一次", hint: "符合相同条件的有效记录合并为一个计费组", result: "保留全部有效业务记录" },
    { value: "同专员、同省份、同月、同品种合计一次", hint: "符合相同条件的有效记录合并为一个计费组", result: "保留全部有效业务记录" },
  ],
  流向计费单位: [
    { value: "按条计费", hint: "每条有效流向记录分别计算费用", result: "保留全部有效业务记录" },
    { value: "同专员、同品种、同月、同商业公司合计一次", hint: "符合相同条件的有效记录合并为一个计费组", result: "保留全部有效业务记录" },
  ],
  商业拜访计费形式: VISIT_OPTIONS,
  药房拜访计费形式: VISIT_OPTIONS,
  医院协议计费方式: [
    { value: "拜访与协议分别计费", hint: "拜访费用与协议费用各自计算", result: "拜访与协议各自产生费用" },
    { value: "只针对协议计费", hint: "仅协议产生费用，关联拜访不再单独计费", result: "仅协议产生费用" },
  ],
  会议价格依据: [
    { value: "按医院等级", hint: "按会议所属医疗机构的等级档位取价", result: "费用公式待业务确认" },
    { value: "按区域等级", hint: "按会议举办地区的等级档位取价", result: "费用公式待业务确认" },
  ],
  会议计费单位: [
    { value: "按场次计费", hint: "每场会议计一次费用", result: "费用公式待业务确认" },
    { value: "按人数计费", hint: "按参会去重人数计算费用", result: "费用公式待业务确认" },
  ],
  会议报告计费单位: [
    { value: "按场次计费", hint: "每场会议的报告计一次费用", result: "费用公式待业务确认" },
    { value: "按人数计费", hint: "报告按参会去重人数计算费用", result: "费用公式待业务确认" },
  ],
  通用价格来源: PRICE_SOURCE_OPTIONS,
  医院调研价格来源: PRICE_SOURCE_OPTIONS,
  商业调研价格来源: PRICE_SOURCE_OPTIONS,
  药店调研价格来源: PRICE_SOURCE_OPTIONS,
  结算归集方式: [
    { value: "按品种归集", hint: "结算单按品种组织", result: "结算单按品种组织，明细双维度" },
    { value: "按服务归集", hint: "结算单按服务项目组织", result: "结算单按服务组织，明细双维度" },
  ],
  结算申请截止: [
    { value: "不限制", hint: "不限制结算申请时间", result: "不限制结算申请时间" },
    { value: "次月第10日", hint: "业务月次月的指定日前可发起结算申请", result: "仅阻止新申请，已发起单继续审核" },
  ],
}

/** 业务场景 → 归属到该场景同屏展示的费用规则名 */
export const SCENE_FEE_RULES: Record<string, string[]> = {
  医院拜访: ["医院协议计费方式"],
  商业拜访: ["商业拜访计费形式"],
  药房拜访: ["药房拜访计费形式"],
  会议: ["会议价格依据", "会议计费单位", "会议报告计费单位"],
  医院信息调研: ["医院调研价格来源"],
  商业信息调研: ["商业调研价格来源"],
  药店信息调研: ["药店调研价格来源"],
  库存信息: ["库存计费单位"],
  流向信息: ["流向计费单位"],
}

/** 全局「价格与结算规则」视图包含的费用规则 */
export const GLOBAL_FEE_RULES: string[] = [
  "通用价格来源",
  "结算归集方式",
  "结算申请截止",
]

interface CardProps {
  ruleName: string
  title?: string
  subtitle?: string
  live: SwitchConfig
  merged: SwitchConfig
  drafts: SwitchConfig
  readOnly: boolean
  onChange: (base: SwitchRule, option: FeeOption) => void
}

function FeeRuleBlock({
  ruleName,
  title,
  subtitle,
  live,
  merged,
  drafts,
  readOnly,
  onChange,
}: CardProps) {
  const base = feeBaseOf(ruleName)
  const options = FEE_OPTIONS[ruleName]
  if (!base || !options) return null

  const active = getRule(live, FEE_SCENE, base)
  const current = getRule(merged, FEE_SCENE, base)
  const dirty = hasFeeDraft(drafts, ruleName)

  return (
    <div className={`pcs-fee-card${dirty ? " is-dirty" : ""}`}>
      <div className="pcs-fee-card-head">
        <div>
          <strong>{title ?? ruleName}</strong>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {dirty ? (
          <Tag color="warning" label={`草稿：${current.value}`} />
        ) : (
          <Tag color="default" label={`生效：${active.value}`} />
        )}
      </div>
      <div className="pcs-radio-grid">
        {options.map((opt) => {
          const selected = current.value === opt.value
          return (
            <label
              key={opt.value}
              className={`pcs-radio-card${selected ? " selected" : ""}${readOnly ? " disabled" : ""}`}
            >
              <input
                type="radio"
                name={`pcs-fee-${ruleName}`}
                checked={selected}
                disabled={readOnly}
                onChange={() => onChange(base, opt)}
              />
              <span>
                <strong>{opt.value}</strong>
                <small>{opt.hint}</small>
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

/** 结算申请截止：支持“不限制 / 次月第N日”直编 */
function DeadlineFeeCard({
  live,
  merged,
  drafts,
  readOnly,
  onChange,
}: Omit<CardProps, "ruleName" | "title" | "subtitle">) {
  const base = feeBaseOf("结算申请截止")
  if (!base) return null
  const active = getRule(live, FEE_SCENE, base)
  const current = getRule(merged, FEE_SCENE, base)
  const dirty = hasFeeDraft(drafts, "结算申请截止")
  const limited = current.value !== "不限制"
  const dayMatch = current.value.match(/(\d+)/)
  const day = dayMatch ? Number(dayMatch[1]) : 10

  const setDay = (n: number) => {
    const safe = Math.max(1, Math.min(28, Math.floor(n) || 1))
    onChange(base, {
      value: `次月第${safe}日`,
      hint: "业务月次月的指定日前可发起结算申请",
      result: "仅阻止新申请，已发起单继续审核",
    })
  }

  return (
    <div className={`pcs-fee-card${dirty ? " is-dirty" : ""}`}>
      <div className="pcs-fee-card-head">
        <div>
          <strong>结算申请截止</strong>
          <p>控制服务提供方发起月度结算申请的时间窗口，不得早于业务填报截止日。</p>
        </div>
        {dirty ? (
          <Tag color="warning" label={`草稿：${current.value}`} />
        ) : (
          <Tag color="default" label={`生效：${active.value}`} />
        )}
      </div>
      <div className="pcs-radio-grid">
        <label className={`pcs-radio-card${!limited ? " selected" : ""}${readOnly ? " disabled" : ""}`}>
          <input
            type="radio"
            name="pcs-fee-deadline"
            checked={!limited}
            disabled={readOnly}
            onChange={() =>
              onChange(base, {
                value: "不限制",
                hint: "不限制结算申请时间",
                result: "不限制结算申请时间",
              })
            }
          />
          <span>
            <strong>不限制</strong>
            <small>随时可发起结算申请</small>
          </span>
        </label>
        <label className={`pcs-radio-card${limited ? " selected" : ""}${readOnly ? " disabled" : ""}`}>
          <input
            type="radio"
            name="pcs-fee-deadline"
            checked={limited}
            disabled={readOnly}
            onChange={() => setDay(day)}
          />
          <span>
            <strong>按月截止（次月指定日）</strong>
            <small>仅阻止新申请，已发起的结算单继续审核</small>
            {limited && (
              <div className="pcs-deadline-inline" onClick={(e) => e.stopPropagation()}>
                <span>业务月次月第</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  disabled={readOnly}
                  value={day}
                  onChange={(e) => setDay(Number(e.target.value))}
                />
                <span>日 24:00 截止</span>
              </div>
            )}
          </span>
        </label>
      </div>
    </div>
  )
}

interface SectionProps {
  scene: string
  live: SwitchConfig
  merged: SwitchConfig
  drafts: SwitchConfig
  readOnly: boolean
  onChange: (base: SwitchRule, option: FeeOption) => void
  onOpenPriceTable: () => void
}

/** 嵌入在具体业务场景下方的「本场景计费控制」区 */
export function SceneFeeSection({
  scene,
  live,
  merged,
  drafts,
  readOnly,
  onChange,
  onOpenPriceTable,
}: SectionProps) {
  const ruleNames = SCENE_FEE_RULES[scene]
  if (!ruleNames?.length) return null

  const isInventoryOrFlow = scene === "库存信息" || scene === "流向信息"
  const feeVal = isInventoryOrFlow
    ? getRule(merged, FEE_SCENE, feeBaseOf(ruleNames[0])!).value
    : ""
  const billCount = feeVal === "按条计费" ? 10 : feeVal.includes("省份") ? 1 : 2

  return (
    <section className="pcs-section-block">
      <div className="pcs-section-header">
        <div className="pcs-section-title-row">
          {scene === "库存信息" ? <Package size={16} /> : scene === "流向信息" ? <Activity size={16} /> : <WalletCards size={16} />}
          <h3>本场景计费与价格配置</h3>
        </div>
        <Button variant="outline" size="sm" icon={<ExternalLink size={13} />} onClick={onOpenPriceTable}>
          前往价目表配置
        </Button>
      </div>

      <div className={ruleNames.length > 1 ? "pcs-fee-multi-grid" : "pcs-fee-single-grid"}>
        {ruleNames.map((name) => (
          <FeeRuleBlock
            key={name}
            ruleName={name}
            live={live}
            merged={merged}
            drafts={drafts}
            readOnly={readOnly}
            onChange={onChange}
          />
        ))}
      </div>

      {isInventoryOrFlow && (
        <div className="pcs-calc-strip">
          <span>
            <strong>示例试算：</strong>同专员本月提交 <strong>10 条</strong>有效{scene}（2家客户/同省）→ 按当前「{feeVal}」将合并计费{" "}
            <strong className="pcs-calc-accent">{billCount} 次</strong>（全部 10 条业务记录均保留）。
          </span>
        </div>
      )}

      {scene === "会议" && (
        <div className="pcs-calc-strip">
          <span>会议费用公式待业务最终确认，当前仅维护价格依据与计费单位，不展示试算金额。</span>
        </div>
      )}
    </section>
  )
}

/** 左侧「价格与结算规则」全局视图 */
export function GlobalFeeSection({
  live,
  merged,
  drafts,
  readOnly,
  onChange,
  onOpenPriceTable,
}: Omit<SectionProps, "scene">) {
  return (
    <div className="pcs-scene-body">
      <div className="pcs-content-heading">
        <div>
          <h2>价格与结算规则</h2>
          <p>维护跨场景的通用价格来源、结算单归集维度与结算申请截止日；各场景专属计费请在对应业务场景中配置。</p>
        </div>
        <Button variant="outline" size="sm" icon={<ExternalLink size={13} />} onClick={onOpenPriceTable}>
          维护价目表
        </Button>
      </div>

      <div className="pcs-fee-multi-grid">
        <FeeRuleBlock
          ruleName="通用价格来源"
          subtitle="适用于商业拜访、药房拜访等通用取价场景；三类信息调研可在各自场景内独立覆盖。"
          live={live}
          merged={merged}
          drafts={drafts}
          readOnly={readOnly}
          onChange={onChange}
        />
        <FeeRuleBlock
          ruleName="结算归集方式"
          subtitle="决定月度结算单的汇总组织维度，明细表仍支持双维度查看。"
          live={live}
          merged={merged}
          drafts={drafts}
          readOnly={readOnly}
          onChange={onChange}
        />
      </div>

      <div style={{ marginTop: 14 }}>
        <DeadlineFeeCard
          live={live}
          merged={merged}
          drafts={drafts}
          readOnly={readOnly}
          onChange={onChange}
        />
      </div>

      <details className="pcs-pending-details" style={{ marginTop: 16 }}>
        <summary>待业务确认项（暂不参与发布）</summary>
        <p>金额限额比例、跨场景按天合并去重规则尚待财务与合规部门拍板，确认后将补充至本页。</p>
      </details>
    </div>
  )
}
