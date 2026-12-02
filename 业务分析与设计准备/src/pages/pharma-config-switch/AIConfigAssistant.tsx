/**
 * AI 配置助手（1:1 对齐 Stitch `c4a6b3b3a4504afeba781ed9942453e4` 右侧面板）：
 * - 顶部白色圆角上下文条：「通用要求 · 草稿协同」+「帮我配置 · 规则模拟」
 * - 左侧深绿竖条「建议变更预览」卡片：删除线旧值 ➔ 浅绿胶囊新值 + 合规说明灰框 + 全宽「采纳到草稿并定位」按钮
 * - 快捷指令列表 + 底部输入框与「生成建议」按钮
 */
import { useState } from "react"
import { ArrowRight, Bot, CheckCheck, Send, ShieldCheck, ToggleRight } from "lucide-react"
import {
  GENERAL_SWITCHES,
  GENERAL_SCENE,
  getRule,
  numberOf,
  type SwitchConfig,
  type SwitchRule,
} from "../../data/pharmaSwitchRules"

export interface AIProposalItem {
  scene: string
  base: SwitchRule
  next: SwitchRule
  previousValue: string
  highlightTone?: "brand" | "success"
}

interface AIResponse {
  type: "recommend" | "explain" | "unsupported"
  title: string
  impactNote?: string
  lines?: string[]
  proposals?: AIProposalItem[]
}

interface Props {
  config: SwitchConfig
  version: number
  hasDraft: boolean
  readOnly: boolean
  onApplyProposals: (items: AIProposalItem[]) => void
}

function buildRecommendation(text: string, config: SwitchConfig): AIResponse {
  const proposals: AIProposalItem[] = []

  // 1. 拜访照片最少上传张数
  const photoMatch = text.match(/照片.*?(选填|[123一二三两]\s*张)|(?:至少|最少|传)\s*([123一二三两])\s*张照片/)
  if (photoMatch) {
    const raw = photoMatch[1] ?? `${photoMatch[2]}张`
    const mapNum: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, "1": 1, "2": 2, "3": 3 }
    const isOptional = raw.includes("选填")
    const digit = raw.match(/[123一二三两]/)?.[0] ?? "2"
    const count = mapNum[digit] ?? 2
    const scopeName = text.includes("商业")
      ? "拜访照片最少上传张数（商业拜访）"
      : text.includes("药房")
        ? "拜访照片最少上传张数（药房拜访）"
        : "拜访照片最少上传张数（医院拜访）"
    const base: SwitchRule = {
      name: scopeName,
      value: scopeName.includes("药房") ? "至少上传 1 张" : "选填",
      result: "选填时可不上传，不影响提交",
    }
    const current = getRule(config, GENERAL_SCENE, base)
    const nextValue = isOptional ? "选填" : `至少上传 ${count} 张`
    proposals.push({
      scene: GENERAL_SCENE,
      base,
      previousValue: current.value,
      next: {
        name: scopeName,
        value: nextValue,
        result: isOptional ? "选填时可不上传，不影响提交" : `照片不足 ${count} 张无法在 App 提交`,
      },
    })
  }

  // 2. 医药代表备案校验
  if (/备案/.test(text)) {
    const meta = GENERAL_SWITCHES.find((m) => m.name === "医药代表备案校验")!
    const current = getRule(config, GENERAL_SCENE, meta.base)
    const turnOff = /关闭|取消|不查/.test(text)
    const types: string[] = []
    if (/学术/.test(text)) types.push("医院·学术拜访")
    if (/日常/.test(text)) types.push("医院·日常拜访")
    if (/商业/.test(text)) types.push("商业拜访")
    if (/药房/.test(text)) types.push("药房拜访")
    if (types.length === 0) types.push("医院·学术拜访")
    proposals.push({
      scene: GENERAL_SCENE,
      base: meta.base,
      previousValue: current.value,
      highlightTone: "success",
      next: {
        ...meta.base,
        value: turnOff ? "关闭" : `开启（${types.join("、")}）`,
        result: turnOff ? meta.offResult! : meta.onResult!,
      },
    })
  }

  if (proposals.length > 0) {
    return {
      type: "recommend",
      title: "建议变更预览",
      proposals,
      impactNote:
        "采纳后自动暂存至左侧草稿缓冲区并高亮定位至对应开关行，发布前不影响线上真实拜访核销。",
    }
  }

  return {
    type: "unsupported",
    title: "请补充具体的拜访开关调整条件",
    lines: [
      "可描述拜访照片最少张数，或医药代表备案校验的开启与校验类型。",
      "也可直接点击下方「快捷指令」一键生成。",
    ],
  }
}

function buildExplanation(text: string, config: SwitchConfig, stateLabel: string): AIResponse {
  const lines: string[] = [`核算依据：通用要求 · ${stateLabel}`]
  const photoRule = getRule(config, GENERAL_SCENE, {
    name: "拜访照片最少上传张数（医院拜访）",
    value: "选填",
    result: "选填时可不上传，不影响提交",
  })
  const filingRule = getRule(
    config,
    GENERAL_SCENE,
    GENERAL_SWITCHES.find((m) => m.name === "医药代表备案校验")!.base,
  )

  const photoGiven = text.match(/(\d+)\s*张照片/)
  let blocked = false

  if (photoGiven) {
    const reqN = numberOf(photoRule.value)
    const gotN = Number(photoGiven[1])
    if (Number.isFinite(reqN) && gotN < reqN) {
      blocked = true
      lines.push(`照片校验：仅传 ${gotN} 张，不满足「${photoRule.value}」，无法在 App 提交。`)
    } else {
      lines.push(`照片校验：上传 ${gotN} 张，满足当前「${photoRule.value}」。`)
    }
  } else {
    lines.push(`医院拜访照片策略：${photoRule.value}`)
  }
  lines.push(`医药代表备案校验：${filingRule.value}`)

  if (photoGiven) {
    lines.push(`综合结论：${blocked ? "命中拦截条件，App 端阻断提交" : "通过照片张数与备案校验，允许正常提交"}。`)
  }

  return {
    type: "explain",
    title: "规则模拟核验结果",
    lines,
  }
}

export function AIConfigAssistant({
  config,
  version,
  hasDraft,
  readOnly,
  onApplyProposals,
}: Props) {
  const [mode, setMode] = useState<"recommend" | "explain">("recommend")
  const [text, setText] = useState("")
  const [customResponse, setCustomResponse] = useState<AIResponse | null>(null)

  const stateLabel = hasDraft ? "草稿协同" : `V${version} 生效中`

  // 首屏默认卡片：1:1 对齐 Stitch 截图中的建议变更预览卡片
  const defaultProposal: AIResponse = {
    type: "recommend",
    title: "建议变更预览",
    proposals: [
      {
        scene: GENERAL_SCENE,
        base: {
          name: "拜访照片最少上传张数（医院拜访）",
          value: "选填",
          result: "选填时可不上传，不影响提交",
        },
        previousValue: "选填",
        highlightTone: "brand",
        next: {
          name: "拜访照片最少上传张数（医院拜访）",
          value: "至少上传 2 张",
          result: "照片不足 2 张无法在 App 提交",
        },
      },
      {
        scene: GENERAL_SCENE,
        base: GENERAL_SWITCHES.find((m) => m.name === "医药代表备案校验")!.base,
        previousValue: "关闭",
        highlightTone: "success",
        next: {
          name: "医药代表备案校验",
          value: "开启（医院·学术拜访）",
          result: "所选业务类型触发本药厂名下业务专员备案校验",
        },
      },
    ],
    impactNote:
      "依据最新合规监管准则，要求进院学术拜访必须具备 2 张现场水印凭证并校验备案编号，防范合规审计风险。",
  }

  const activeResponse = customResponse ?? (mode === "recommend" ? defaultProposal : null)

  const runPrompt = (inputRaw?: string) => {
    const q = (inputRaw ?? text).trim()
    if (!q) return
    if (mode === "recommend") {
      setCustomResponse(buildRecommendation(q, config))
    } else {
      setCustomResponse(buildExplanation(q, config, stateLabel))
    }
  }

  const quickPrompts =
    mode === "recommend"
      ? [
          "医院拜访至少传 2 张照片",
          "开启医药代表备案校验，覆盖医院·学术拜访与商业拜访",
        ]
      : [
          "专员只传了 1 张照片，能否提交？",
          "解释当前通用要求的核心校验逻辑",
        ]

  return (
    <div className="pcs-collab-pane">
      <div className="pcs-collab-scroll">
        {/* 顶部白色圆角上下文条 */}
        <div className="pcs-ai-context-card">
          <div className="pcs-ai-context-left">
            <ToggleRight size={15} className="pcs-ai-ctx-icon" />
            <strong>通用要求</strong>
            <span>· {stateLabel}</span>
          </div>
          <div className="pcs-ai-mode-links">
            <button
              type="button"
              className={mode === "recommend" ? "is-active" : ""}
              onClick={() => {
                setMode("recommend")
                setCustomResponse(null)
              }}
            >
              帮我配置
            </button>
            <span>·</span>
            <button
              type="button"
              className={mode === "explain" ? "is-active" : ""}
              onClick={() => {
                setMode("explain")
                setCustomResponse(null)
              }}
            >
              规则模拟
            </button>
          </div>
        </div>

        {/* 建议变更预览卡片（对齐 Stitch 左侧深绿竖条样式） */}
        {activeResponse && activeResponse.type === "recommend" && activeResponse.proposals && (
          <div className="pcs-proposal-card">
            <div className="pcs-proposal-head">
              <div className="pcs-proposal-title">
                <Bot size={16} />
                <strong>{activeResponse.title}</strong>
              </div>
              <span className="pcs-proposal-badge">待确认</span>
            </div>

            <div className="pcs-proposal-diff-list">
              {activeResponse.proposals.map((item) => (
                <div className="pcs-proposal-diff-item" key={item.base.name}>
                  <span className="pcs-proposal-rule-name">{item.base.name}</span>
                  <div className="pcs-proposal-values">
                    <span className="pcs-val-old">{item.previousValue}</span>
                    <span className="pcs-val-arrow" aria-hidden="true">➔</span>
                    <span
                      className={`pcs-val-new${item.highlightTone === "success" ? " is-success" : ""}`}
                    >
                      {item.next.value}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {activeResponse.impactNote && (
              <div className="pcs-proposal-impact">
                <ShieldCheck size={15} />
                <p>{activeResponse.impactNote}</p>
              </div>
            )}

            {!readOnly && (
              <button
                type="button"
                className="pcs-apply-full-btn"
                onClick={() => onApplyProposals(activeResponse.proposals!)}
              >
                <CheckCheck size={15} />
                <span>采纳到草稿并定位</span>
              </button>
            )}
          </div>
        )}

        {activeResponse && activeResponse.type !== "recommend" && (
          <div className="pcs-proposal-card">
            <div className="pcs-proposal-head">
              <div className="pcs-proposal-title">
                <Bot size={16} />
                <strong>{activeResponse.title}</strong>
              </div>
            </div>
            <ul className="pcs-explain-list">
              {(activeResponse.lines ?? []).map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 快捷指令列表 */}
        <div className="pcs-quick-section">
          <div className="pcs-quick-header">
            <span>快捷指令</span>
            <small>点击即试</small>
          </div>
          <div className="pcs-quick-chips">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                className="pcs-quick-chip"
                onClick={() => {
                  setText(q)
                  runPrompt(q)
                }}
              >
                <span>“{q}”</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 底部输入盒 */}
      <div className="pcs-composer-dock">
        <div className="pcs-composer-box">
          <textarea
            aria-label="描述药厂拜访场景、控制指标或防刷规则"
            maxLength={500}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                runPrompt()
              }
            }}
            placeholder="描述药厂拜访场景、控制指标或防刷规则，AI 自动转为精准开关..."
          />
          <div className="pcs-composer-foot">
            <span>{text.length}/500</span>
            <button
              type="button"
              className="pcs-send-btn"
              disabled={!text.trim()}
              onClick={() => runPrompt()}
            >
              <Send size={12} />
              <span>{mode === "recommend" ? "生成建议" : "模拟核验"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
