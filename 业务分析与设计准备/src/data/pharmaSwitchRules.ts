/**
 * 药厂配置开关数据层（通用要求 + 全局流程 + 医院 / 商业 / 药房拜访与问卷）：
 * - 原「拜访开关总览」目录已收拢：仅保留「拜访照片最少上传张数」「医药代表备案校验」两项，迁入「通用要求」
 * - 保留「全局与流程（通用要求 / 成果验收 / 价格与结算规则）」与医院 / 商业 / 药房拜访、问卷的细分规则
 * - 持久化：localStorage 按药厂作用域分键（schema v5），预置 V3 生效 + 1 项待发布草稿 + V3/V2/V1 历史快照
 */

export type SwitchRule = { name: string; value: string; result: string }
/** key: `unified::${scene}::${ruleName}` */
export type SwitchConfig = Record<string, SwitchRule>
export interface SwitchSnapshot {
  version: number
  date: string
  config: SwitchConfig
  note: string
  author?: string
}
export interface SwitchState {
  live: SwitchConfig
  drafts: SwitchConfig
  history: SwitchSnapshot[]
  /** 当前生效版本号；缺省为 history 最新一版（发布即生效的默认口径），可经「使用该版本」切到任一历史快照 */
  activeVersion?: number
}

export const UNIFIED_OWNER = "unified"
/** 「通用要求」场景键：基础提交规则 + 迁入的拜访照片张数、医药代表备案校验两项开关 */
export const GENERAL_SCENE = "通用要求"
export const FEE_SCENE = "费用控制"
export const REVIEW_SCENE = "审核流程"
export const ACCEPTANCE_RULE = "成果验收流程"

export const FILING_VISIT_TYPES = [
  "医院·学术拜访",
  "医院·日常拜访",
  "商业拜访",
  "药房拜访",
] as const

export const VISIT_PHOTO_OPTIONS = [
  {
    value: "选填",
    label: "选填（可不上传）",
    subtitle: "允许不传照片直接提交拜访记录",
    result: "选填时可不上传，不影响提交",
    tone: "neutral" as const,
  },
  {
    value: "至少上传 1 张",
    label: "至少上传 1 张",
    subtitle: "不足 1 张无法在 App 提交",
    result: "照片不足 1 张无法在 App 提交",
    tone: "brand" as const,
  },
  {
    value: "至少上传 2 张",
    label: "至少上传 2 张",
    subtitle: "不足 2 张无法在 App 提交",
    result: "照片不足 2 张无法在 App 提交",
    tone: "brand" as const,
  },
  {
    value: "至少上传 3 张",
    label: "至少上传 3 张",
    subtitle: "不足 3 张无法在 App 提交",
    result: "照片不足 3 张无法在 App 提交",
    tone: "warning" as const,
  },
]

export interface GeneralSwitchMeta {
  name: string
  scopeTag: string
  description: string
  example: string
  kind: "photo_select" | "filing_types"
  base: SwitchRule
  onResult?: string
  offResult?: string
}

/** 原「拜访开关总览」收拢后迁入「通用要求」的两项开关 */
export const GENERAL_SWITCHES: GeneralSwitchMeta[] = [
  {
    name: "拜访照片最少上传张数",
    scopeTag: "医院拜访",
    description: "医院、商业、药房分别设置",
    example: "设为至少上传 2 张时，只传 1 张无法提交，传满 2 张即满足本项要求。",
    kind: "photo_select",
    base: {
      name: "拜访照片最少上传张数（医院拜访）",
      value: "选填",
      result: "选填时可不上传，不影响提交",
    },
  },
  {
    name: "医药代表备案校验",
    scopeTag: "按拜访类型",
    description: "查询服务专员在本药厂名下的备案情况，开启后选择校验类型",
    example: "勾选「医院·学术拜访」后，该类拜访会核验本药厂备案状态。",
    kind: "filing_types",
    base: {
      name: "医药代表备案校验",
      value: "开启（医院·学术拜访、商业拜访）",
      result: "所选业务类型触发本药厂名下业务专员备案校验",
    },
    onResult: "所选业务类型触发本药厂名下业务专员备案校验",
    offResult: "关闭医药代表备案校验",
  },
]

export const VISIT_PHOTO_EXTRA_BASES: SwitchRule[] = [
  {
    name: "拜访照片最少上传张数（商业拜访）",
    value: "选填",
    result: "选填时可不上传，不影响提交",
  },
  {
    name: "拜访照片最少上传张数（药房拜访）",
    value: "至少上传 1 张",
    result: "照片不足 1 张无法在 App 提交",
  },
]

const PHOTO_SWITCH = GENERAL_SWITCHES.find((item) => item.kind === "photo_select")!

/** 照片张数规则的三个分栏；ruleName 即存储键里的规则名 */
export const GENERAL_PHOTO_SCOPES: { key: string; label: string; ruleName: string; fallback: SwitchRule }[] = [
  {
    key: "hospital",
    label: "医院拜访",
    ruleName: PHOTO_SWITCH.base.name,
    fallback: PHOTO_SWITCH.base,
  },
  {
    key: "commerce",
    label: "商业拜访",
    ruleName: VISIT_PHOTO_EXTRA_BASES[0].name,
    fallback: VISIT_PHOTO_EXTRA_BASES[0],
  },
  {
    key: "pharmacy",
    label: "药房拜访",
    ruleName: VISIT_PHOTO_EXTRA_BASES[1].name,
    fallback: VISIT_PHOTO_EXTRA_BASES[1],
  },
]

/** 「通用要求」两项开关涉及的全部规则基线：照片张数（医院 / 商业 / 药房）+ 医药代表备案校验 */
export const GENERAL_SWITCH_BASE_RULES: SwitchRule[] = [
  ...GENERAL_PHOTO_SCOPES.map((s) => s.fallback),
  ...GENERAL_SWITCHES.filter((item) => item.kind !== "photo_select").map((item) => item.base),
]

export const PHARMA_SWITCH_SCENARIOS = [
  "通用要求",
  "医院拜访",
  "商业拜访",
  "药房拜访",
  "问卷",
] as const

export type PharmaSwitchScenario = (typeof PHARMA_SWITCH_SCENARIOS)[number]

export const PHARMA_RULE_GROUPS: {
  title: string
  description: string
  open: boolean
  rules: SwitchRule[]
}[] = [
  {
    title: "业务方式",
    description: "配置可使用的拜访类型与对应检查",
    open: false,
    rules: [
      { name: "可用拜访方式", value: "上门、网络", result: "按所选方式校验" },
      { name: "网络拜访定位", value: "无需检查", result: "不执行定位规则" },
    ],
  },
  {
    title: "次数与时长",
    description: "控制业务频次和有效拜访时长",
    open: true,
    rules: [
      { name: "同一受访对象每月拜访次数", value: "最多8次", result: "超限禁止提交" },
      { name: "同一受访对象每日拜访次数", value: "最多1次", result: "超限禁止提交" },
      { name: "最短拜访时长", value: "15分钟", result: "不满足禁止提交" },
      { name: "最长拜访时长", value: "240分钟", result: "不满足禁止提交" },
    ],
  },
  {
    title: "材料要求",
    description: "配置现场证明与业务反馈材料",
    open: true,
    rules: [
      { name: "上门现场照片", value: "必填2张", result: "不满足禁止提交" },
      { name: "预约照片", value: "选填", result: "不影响提交" },
      { name: "拜访反馈", value: "必填 · 至少50字", result: "不满足禁止提交" },
    ],
  },
  {
    title: "定位与间隔",
    description: "上门位置与两次拜访间隔要求",
    open: false,
    rules: [
      { name: "现场位置偏差", value: "200米", result: "超出转人工复核" },
      { name: "两次拜访最短间隔", value: "30分钟", result: "不满足禁止提交" },
    ],
  },
  {
    title: "内容质量",
    description: "重复内容与数据完整性校验",
    open: false,
    rules: [{ name: "反馈内容查重", value: "开启", result: "重复内容禁止提交" }],
  },
  {
    title: "填报与修改要求",
    description: "控制补录窗口、冻结日期和记录修改",
    open: false,
    rules: [
      { name: "本月业务填报截止", value: "次月5日", result: "逾期可申请限时重开" },
      { name: "补录范围", value: "近30天", result: "按实际发生月归属" },
      { name: "已打绩效记录", value: "不可直接修改", result: "固定行为" },
    ],
  },
]

export const PHARMA_SCENARIO_RULE_MAP: Record<string, SwitchRule[]> = {
  通用要求: [
    { name: "业务反馈最少字数", value: "50字", result: "不足禁止提交" },
    { name: "上门业务总次数", value: "不限制", result: "不触发次数限制" },
  ],
  商业拜访: [
    { name: "单专员每月拜访次数", value: "最多12次", result: "超限转人工审核" },
    { name: "最短拜访时长", value: "15分钟", result: "不满足禁止提交" },
    { name: "同公司拜访间隔", value: "30分钟", result: "不满足禁止提交" },
  ],
  药房拜访: [
    { name: "药房每月拜访次数", value: "最多8次", result: "超限禁止提交" },
    { name: "现场照片", value: "必填2张", result: "不满足禁止提交" },
    { name: "最短拜访时长", value: "10分钟", result: "不满足禁止提交" },
  ],
  问卷: [
    { name: "每日收集上限", value: "最多30份", result: "超限禁止提交" },
    { name: "同对象同问卷月次数", value: "最多1次", result: "重复禁止提交" },
    { name: "报告实名展示", value: "关闭", result: "报告中脱敏" },
  ],
}

export const FEE_BASE_RULES: SwitchRule[] = [
  { name: "库存计费单位", value: "按条计费", result: "保留全部有效业务记录" },
  { name: "流向计费单位", value: "按条计费", result: "保留全部有效业务记录" },
  { name: "商业拜访计费形式", value: "按次计费", result: "每条有效拜访计一次" },
  { name: "药房拜访计费形式", value: "按次计费", result: "每条有效拜访计一次" },
  { name: "医院协议计费方式", value: "拜访与协议分别计费", result: "拜访与协议各自产生费用" },
  { name: "会议价格依据", value: "按医院等级", result: "费用公式待业务确认" },
  { name: "会议计费单位", value: "按场次计费", result: "费用公式待业务确认" },
  { name: "会议报告计费单位", value: "按场次计费", result: "费用公式待业务确认" },
  { name: "通用价格来源", value: "普通价", result: "按价目表统一价取价" },
  { name: "医院调研价格来源", value: "普通价", result: "按价目表统一价取价" },
  { name: "商业调研价格来源", value: "普通价", result: "按价目表统一价取价" },
  { name: "药店调研价格来源", value: "普通价", result: "按价目表统一价取价" },
  { name: "结算归集方式", value: "按品种归集", result: "结算单按品种组织，明细双维度" },
  { name: "结算申请截止", value: "次月第10日", result: "仅阻止新申请，已发起单继续审核" },
]

export const REVIEW_BASE_RULE: SwitchRule = {
  name: "服务商业务审核",
  value: "默认人工",
  result: "次数例外仍须人工审核",
}

export function switchKey(scene: string, ruleName: string) {
  return [UNIFIED_OWNER, scene, ruleName].join("::")
}

export function splitSwitchKey(key: string): { ownerKey: string; scene: string; ruleName: string } {
  const [ownerKey = "", scene = "", ruleName = ""] = key.split("::")
  return { ownerKey, scene, ruleName }
}

/** 场景的基础规则；「通用要求」里迁入的两项开关见 GENERAL_SWITCH_BASE_RULES（不走行内规则渲染） */
export function rulesForScene(scene: string): SwitchRule[] {
  if (scene === FEE_SCENE) return FEE_BASE_RULES
  return scene === "医院拜访"
    ? PHARMA_RULE_GROUPS.flatMap((g) => g.rules)
    : PHARMA_SCENARIO_RULE_MAP[scene] ?? []
}

export function allSceneRules(): { scene: string; rule: SwitchRule }[] {
  const rows: { scene: string; rule: SwitchRule }[] = [
    ...GENERAL_SWITCH_BASE_RULES.map((rule) => ({ scene: GENERAL_SCENE, rule })),
    ...PHARMA_SWITCH_SCENARIOS.flatMap((scene) => rulesForScene(scene).map((rule) => ({ scene, rule }))),
  ]
  rows.push(...FEE_BASE_RULES.map((rule) => ({ scene: FEE_SCENE, rule })))
  rows.push({ scene: REVIEW_SCENE, rule: REVIEW_BASE_RULE })
  return rows
}

export function feeBaseOf(name: string): SwitchRule | undefined {
  return FEE_BASE_RULES.find((r) => r.name === name)
}

export function feeRuleOf(config: SwitchConfig, name: string): SwitchRule {
  const base = feeBaseOf(name)
  return base ? getRule(config, FEE_SCENE, base) : { name, value: "—", result: "—" }
}

export function hasFeeDraft(drafts: SwitchConfig, name: string): boolean {
  return !!drafts[switchKey(FEE_SCENE, name)]
}

export function sameRule(a: SwitchRule, b: SwitchRule) {
  return a.value === b.value && a.result === b.result
}

export function isCountRule(rule: SwitchRule) {
  return /次数|上限/.test(rule.name)
}

export function isFixedRule(rule: SwitchRule) {
  return [
    "网络拜访定位",
    "已打绩效记录",
    "反馈内容查重",
    "三个自然月内容查重",
    "业务重复检查",
    "数据所属月份",
    "数量检查",
  ].includes(rule.name)
}

export function numberOf(value: string) {
  return value.includes("不限") ? Infinity : Number(value.match(/\d+/)?.[0])
}

export function getRule(config: SwitchConfig, scene: string, base: SwitchRule): SwitchRule {
  return config[switchKey(scene, base.name)] ?? base
}

function nextMonthDay(value: string): number | null {
  const match = value.match(/次月第?(\d+)日/)
  return match ? Number(match[1]) : null
}

export function conflictsOf(config: SwitchConfig): string[] {
  const minBase = rulesForScene("医院拜访").find((r) => r.name === "最短拜访时长")
  const maxBase = rulesForScene("医院拜访").find((r) => r.name === "最长拜访时长")
  const durationErrors =
    minBase &&
    maxBase &&
    numberOf(getRule(config, "医院拜访", minBase).value) >
      numberOf(getRule(config, "医院拜访", maxBase).value)
      ? ["最短拜访时长不能大于最长拜访时长"]
      : []
  const filingBase = rulesForScene("医院拜访").find((r) => r.name === "本月业务填报截止")
  const deadlineBase = FEE_BASE_RULES.find((r) => r.name === "结算申请截止")
  const filing = filingBase ? nextMonthDay(getRule(config, "医院拜访", filingBase).value) : null
  const deadline = deadlineBase ? nextMonthDay(getRule(config, FEE_SCENE, deadlineBase).value) : null
  const deadlineErrors =
    filing != null && deadline != null && deadline < filing
      ? [
          `结算申请截止（次月第${deadline}日）早于业务填报截止（次月第${filing}日），请调整后再发布`,
        ]
      : []
  return [...durationErrors, ...deadlineErrors]
}

export function encodeAcceptanceRule(levels: number, departments: string[]): SwitchRule {
  const chain = Array.from({ length: levels }, (_, i) => departments[i] ?? "销售部").join(" → ")
  return {
    name: ACCEPTANCE_RULE,
    value: levels <= 1 ? "一级 · 成果验收" : `${levels}级 · ${chain}`,
    result: "全部通过后才可发起结算",
  }
}

export function parseAcceptanceRule(rule: SwitchRule | undefined): { levels: number; departments: string[] } | null {
  if (!rule) return null
  const match = rule.value.match(/^(一|两|三|\d)级(?: · (.+))?$/)
  if (!match) return null
  const levels = { 一: 1, 两: 2, 三: 3 }[match[1]] ?? Number(match[1])
  if (![1, 2, 3].includes(levels)) return null
  const departments = levels <= 1 ? [] : (match[2] ?? "").split(" → ").filter(Boolean)
  return { levels, departments }
}

// ─── 持久化（药厂作用域 + schema 版本 v5） ────────────────────────────────────

// v5：规则键随目录收拢迁移（两项开关归入「通用要求」），旧版 v4 本地数据不再兼容，回落演示种子
const SCHEMA_VERSION = 5
const STORAGE_PREFIX = "beiye-pharma-switch-v5"

function switchStorageKey(pharmaId: string) {
  return `${STORAGE_PREFIX}:${pharmaId}`
}

export function nowSwitchStamp() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function isSwitchConfig(value: unknown): value is SwitchConfig {
  return typeof value === "object" && value !== null
}

function seedSwitchState(): SwitchState {
  const v1Config: SwitchConfig = {
    [switchKey(GENERAL_SCENE, "拜访照片最少上传张数（药房拜访）")]: {
      name: "拜访照片最少上传张数（药房拜访）",
      value: "选填",
      result: "选填时可不上传，不影响提交",
    },
    [switchKey(GENERAL_SCENE, "医药代表备案校验")]: {
      name: "医药代表备案校验",
      value: "关闭",
      result: "关闭医药代表备案校验",
    },
  }

  const v2Config: SwitchConfig = {
    ...v1Config,
    [switchKey(GENERAL_SCENE, "拜访照片最少上传张数（药房拜访）")]: {
      name: "拜访照片最少上传张数（药房拜访）",
      value: "至少上传 1 张",
      result: "照片不足 1 张无法在 App 提交",
    },
  }

  const v3Live: SwitchConfig = {}

  const initialDrafts: SwitchConfig = {
    [switchKey(GENERAL_SCENE, "拜访照片最少上传张数（医院拜访）")]: {
      name: "拜访照片最少上传张数（医院拜访）",
      value: "至少上传 2 张",
      result: "照片不足 2 张无法在 App 提交",
    },
  }

  return {
    live: v3Live,
    drafts: initialDrafts,
    history: [
      {
        version: 3,
        date: "2026-11-28 16:40",
        author: "李明（药厂合规管理员）",
        config: v3Live,
        note: "启用医药代表备案校验（医院·学术拜访、商业拜访）",
      },
      {
        version: 2,
        date: "2026-11-10 14:15",
        author: "王建国（业务运营总监）",
        config: v2Config,
        note: "将拜访照片最少上传张数（药房拜访）由选填调升至至少上传 1 张",
      },
      {
        version: 1,
        date: "2026-10-01 09:00",
        author: "系统初始化",
        config: v1Config,
        note: "药厂初始化通用要求默认合规规则基线",
      },
    ],
  }
}

function unifiedOnly(config: SwitchConfig): SwitchConfig {
  return Object.fromEntries(
    Object.entries(config).filter(([key]) => splitSwitchKey(key).ownerKey === UNIFIED_OWNER),
  )
}

export function loadSwitchState(pharmaId: string): SwitchState {
  if (!pharmaId) return seedSwitchState()
  try {
    const raw = localStorage.getItem(switchStorageKey(pharmaId))
    if (raw) {
      const parsed = JSON.parse(raw) as {
        v?: number
        pharmaId?: string
        live?: unknown
        drafts?: unknown
        history?: unknown
      }
      if (
        parsed?.v === SCHEMA_VERSION &&
        parsed.pharmaId === pharmaId &&
        isSwitchConfig(parsed.live) &&
        isSwitchConfig(parsed.drafts) &&
        Array.isArray(parsed.history) &&
        parsed.history.length
      ) {
        return {
          live: unifiedOnly(parsed.live),
          drafts: unifiedOnly(parsed.drafts),
          history: parsed.history,
        }
      }
    }
  } catch {
    /* 本地数据损坏时回落演示种子 */
  }
  return seedSwitchState()
}

export function persistSwitchState(pharmaId: string, state: SwitchState): { ok: boolean } {
  if (!pharmaId) return { ok: true }
  try {
    localStorage.setItem(
      switchStorageKey(pharmaId),
      JSON.stringify({ v: SCHEMA_VERSION, pharmaId, ...state }),
    )
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

export function resetSwitchState(pharmaId: string) {
  if (pharmaId) localStorage.removeItem(switchStorageKey(pharmaId))
}
