/**
 * 成果验收配置（单板块一体化设计）：
 * - 融合「审核方式（默认人工 / 合格自动通过）」与「药厂成果验收级数（一级 / 两级）」；
 * - 验收方固定：第 1 级由服务提供方验收，第 2 级由药厂验收，不再选择部门；
 * - 去掉不可改的系统校验/结算确认冗余卡片，聚焦药厂真正需要决策的配置项。
 */
import { ArrowRight, Check, CheckCircle2, LockKeyhole, UserCheck, Zap } from "lucide-react"
import { Tag } from "../../components/StatusTag"

/** 各级验收的固定验收方：第 1 级服务提供方，第 2 级药厂 */
const ACCEPTANCE_ROLES = ["服务提供方", "药厂"]

interface Props {
  autoReview: boolean
  autoReviewDirty: boolean
  onAutoReviewChange: (auto: boolean) => void
  acceptance: { levels: number }
  onAcceptanceChange: (levels: number) => void
  acceptanceDirty: boolean
  readOnly: boolean
}

export function ReviewFlow({
  autoReview,
  autoReviewDirty,
  onAutoReviewChange,
  acceptance,
  onAcceptanceChange,
  acceptanceDirty,
  readOnly,
}: Props) {
  return (
    <div className="pcs-scene-body">
      <div className="pcs-content-heading">
        <div>
          <h2>成果验收</h2>
          <p>统一配置业务提交后的审核通过方式，以及药厂月度成果材料包的验收级数；修改自动暂存，发布后生效。</p>
        </div>
      </div>

      {/* 单板块一体化主卡片 */}
      <div className={`pcs-accept-shell${autoReviewDirty || acceptanceDirty ? " is-dirty" : ""}`}>
        {/* 区块一：业务审核方式（原服务商业务审核融入） */}
        <section className="pcs-accept-block">
          <div className="pcs-accept-block-head">
            <div>
              <h3>审核方式</h3>
              <p>设置普通合格业务记录的默认处理方式；规则中标记为「转人工审核」的例外记录仍需人工复核。</p>
            </div>
            {autoReviewDirty && <Tag color="warning" label="待发布" />}
          </div>

          <div className="pcs-mode-grid" role="radiogroup" aria-label="审核方式">
            <button
              type="button"
              role="radio"
              aria-checked={!autoReview}
              disabled={readOnly}
              className={`pcs-mode-card${!autoReview ? " is-selected" : ""}`}
              onClick={() => onAutoReviewChange(false)}
            >
              <div className="pcs-mode-card-top">
                <span className="pcs-mode-icon">
                  <UserCheck size={16} />
                </span>
                <strong>默认人工审核</strong>
                <span className="pcs-mode-radio-dot" aria-hidden="true">
                  {!autoReview && <Check size={11} strokeWidth={3} />}
                </span>
              </div>
              <p>全部合格业务均由服务商人工复核，审核通过后再归集进入药厂成果验收。</p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={autoReview}
              disabled={readOnly}
              className={`pcs-mode-card${autoReview ? " is-selected" : ""}`}
              onClick={() => onAutoReviewChange(true)}
            >
              <div className="pcs-mode-card-top">
                <span className="pcs-mode-icon">
                  <Zap size={16} />
                </span>
                <strong>合格自动通过</strong>
                <span className="pcs-mode-radio-dot" aria-hidden="true">
                  {autoReview && <Check size={11} strokeWidth={3} />}
                </span>
              </div>
              <p>满足系统校验的普通记录自动放行，减少重复初审；次数超限等例外记录仍转人工。</p>
            </button>
          </div>
        </section>

        <div className="pcs-accept-divider" />

        {/* 区块二：药厂成果验收级数（验收方固定，不可选部门） */}
        <section className="pcs-accept-block">
          <div className="pcs-accept-block-head">
            <div>
              <h3>验收级数</h3>
              <p>配置月度成果材料包（推广记录 + 报告）的验收层级：第 1 级由服务提供方验收，第 2 级由药厂验收，全部通过后方可进入结算。</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {acceptanceDirty && <Tag color="warning" label="待发布" />}
              <div className="pcs-segmented" role="group" aria-label="验收级数">
                {[1, 2].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    className={acceptance.levels === lv ? "active" : ""}
                    disabled={readOnly}
                    onClick={() => onAcceptanceChange(lv)}
                  >
                    {lv === 1 ? "一级（默认）" : "两级"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {acceptance.levels <= 1 ? (
            <div className="pcs-accept-single-banner">
              <CheckCircle2 size={16} />
              <div>
                <strong>一级验收（服务提供方整包通过）</strong>
                <span>材料包提交后由服务提供方一次性完成验收，通过后进入结算。</span>
              </div>
            </div>
          ) : (
            <div className="pcs-accept-timeline">
              {ACCEPTANCE_ROLES.map((role, i) => (
                <div className="pcs-timeline-step" key={role}>
                  <div className="pcs-timeline-rail" aria-hidden="true">
                    <span className="pcs-timeline-dot">{i + 1}</span>
                    {i < ACCEPTANCE_ROLES.length - 1 && <span className="pcs-timeline-line" />}
                  </div>
                  <div className="pcs-timeline-card">
                    <div className="pcs-timeline-info">
                      <strong>第 {i + 1} 级验收</strong>
                      <span>{i === 0 ? "材料包提交后首先由服务提供方验收" : "第 1 级验收通过后自动流转至药厂"}</span>
                    </div>
                    <span className="pcs-chain-pill">{role}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 底部精简生效链路预览 + 内置规则小字 */}
        <div className="pcs-accept-footer">
          <div className="pcs-accept-chain">
            <span className="pcs-chain-label">生效流转</span>
            <span className="pcs-chain-pill is-mode">
              {autoReview ? "合格自动通过" : "默认人工审核"}
            </span>
            <ArrowRight size={13} className="pcs-chain-arrow" />
            {acceptance.levels <= 1 ? (
              <span className="pcs-chain-pill is-brand">服务提供方一级验收</span>
            ) : (
              ACCEPTANCE_ROLES.map((role, idx) => (
                <span key={role} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="pcs-chain-pill is-brand">
                    {idx + 1}. {role}
                  </span>
                  {idx < ACCEPTANCE_ROLES.length - 1 && <ArrowRight size={13} className="pcs-chain-arrow" />}
                </span>
              ))
            )}
            <ArrowRight size={13} className="pcs-chain-arrow" />
            <span className="pcs-chain-pill">进入结算</span>
          </div>
          <div className="pcs-accept-footnote">
            <LockKeyhole size={12} />
            <span>系统自动校验当月推广记录已审核且报告已上传；流程变更仅影响发布后新提交的材料包。</span>
          </div>
        </div>
      </div>
    </div>
  )
}
