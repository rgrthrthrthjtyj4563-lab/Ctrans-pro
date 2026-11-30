import { useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { Button } from "../../components/Button"
import { Modal } from "../../components/Modal"
import { formatCNY, remainingOfTask } from "../../context/TaskDataContext"
import { useProductNames } from "../../hooks/useProductNames"
import { CNY_SYMBOL, formatCNYUpper } from "../../constants"
import type { SettlementLine, Task } from "../../types"
import { SETTLEMENT_DECLARATION_TEXT, SETTLEMENT_DECLARATION_VERSION } from "../../types"
import type { ToastMessage } from "../../components/Toast"
import {
  Banner,
  inputStyle,
  patch,
  SETTLE_LINE_HEADINGS,
  SettleDeltaBadge,
  settleLineRange,
  td,
  th,
} from "./shared"

export function ConfirmBillModal({
  task,
  addToast,
  onClose,
  onSave,
}: {
  task: Task | null
  addToast: (msg: Omit<ToastMessage, "id">) => void
  onClose: () => void
  onSave: (
    billId: string,
    lines: SettlementLine[],
    opts: { declarationAccepted: boolean; declarationVersion: string },
  ) => void
}) {
  const bill = task?.settlements.find((b) => !b.confirmed && !b.voided)
  const [lines, setLines] = useState<SettlementLine[]>([])
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  const [declared, setDeclared] = useState(false)
  useEffect(() => {
    if (bill) {
      setLines(bill.lines.map((l) => ({ ...l })))
      setDeclared(false)
    }
  }, [bill?.id])
  if (!task || !bill) {
    return (
      <Modal
        open={!!task}
        title="确认结算单"
        onClose={onClose}
        footer={<Button onClick={onClose}>关闭</Button>}
      >
        <div style={{ fontSize: "var(--fs-13)", color: "#667085" }}>
          没有待确认的结算单。
        </div>
      </Modal>
    )
  }
  const finalAmount = lines.reduce((s, l) => s + Number(l.actualAmount || 0), 0)
  const applied = lines.reduce((s, l) => s + Number(l.serviceAmount || 0), 0)
  const remain = remainingOfTask(task)
  const exceedRemain = finalAmount > remain
  const anyOutOfRange = lines.some((l) => {
    const { min, max } = settleLineRange(l.serviceAmount)
    return l.actualAmount < min || l.actualAmount > max
  })
  const anyMissingRemark = lines.some(
    (l) => l.actualAmount !== l.serviceAmount && !l.remark.trim(),
  )
  const submittable =
    declared && !anyOutOfRange && !anyMissingRemark && !exceedRemain

  const metaStyle: React.CSSProperties = {
    background: "#F9FAFB",
    border: "1px solid var(--color-border)",
    borderRadius: 10,
    padding: "13px 18px",
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    rowGap: 10,
    columnGap: 24,
    fontSize: "var(--fs-13)",
    color: "#4B5563",
  }
  const cellTh: React.CSSProperties = {
    ...th,
    padding: "9px 12px",
    borderTop: "1px solid var(--color-border)",
  }
  const cellTd: React.CSSProperties = {
    ...td,
    padding: "10px 12px",
    verticalAlign: "middle",
  }
  const amountInput = (
    l: SettlementLine,
    out: boolean,
  ): React.CSSProperties => ({
    width: 128,
    height: 32,
    padding: "0 8px 0 22px",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--fs-13)",
    fontWeight: 600,
    textAlign: "right",
    color: out
      ? "var(--color-danger-fg)"
      : l.actualAmount !== l.serviceAmount
        ? "#854D0E"
        : "var(--color-text-1)",
    background: out
      ? "var(--color-danger-bg)"
      : l.actualAmount !== l.serviceAmount
        ? "#FEFCE8"
        : "#fff",
    border: `1px solid ${out ? "var(--color-danger-fg)" : "#CBD5E1"}`,
    borderRadius: 6,
    outline: "none",
  })

  return (
    <Modal
      open={!!task}
      title="确认结算单"
      titleNote="当前状态：对账中（待药厂确认）"
      onClose={onClose}
      width={1040}
      footer={
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={14} aria-hidden />}
            onClick={() => {
              setLines(bill.lines.map((l) => ({ ...l, remark: "" })))
              addToast({ type: "info", title: "已重置为申请金额" })
            }}
          >
            一键重置为申请金额
          </Button>
          <div style={{ display: "flex", gap: 10 }}>
            <Button variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!submittable}
              onClick={() =>
                onSave(bill.id, lines, {
                  declarationAccepted: declared,
                  declarationVersion: SETTLEMENT_DECLARATION_VERSION,
                })
              }
            >
              确认并立即生效
            </Button>
          </div>
        </div>
      }
    >
      {/* ① 单据元信息（内联「标签：值」，不设灰色小标题） */}
      <div style={metaStyle}>
        <div>
          任务发起方：
          <strong style={{ color: "var(--color-text-1)" }}>
            {task.holderPharma ?? "—"}
          </strong>
        </div>
        <div>
          服务提供方：
          <strong style={{ color: "var(--color-text-1)" }}>{bill.provider}</strong>
        </div>
        <div>
          任务推广时段：
          <strong
            className="font-mono-nums"
            style={{ color: "var(--color-text-1)", fontWeight: 600 }}
          >
            {task.startDate} ~ {task.endDate}
          </strong>
        </div>
        <div>
          服务区域：
          <strong style={{ color: "var(--color-text-1)" }}>
            {task.regions.join("、") || "—"}
          </strong>
        </div>
        <div>
          对账单编号：
          <strong
            className="font-mono-nums"
            style={{ color: "var(--color-text-1)", fontWeight: 600 }}
          >
            {bill.billNo}
          </strong>
        </div>
      </div>

      {/* ② 调价合规规则 */}
      <Banner color="warning">
        可逐服务项目调整实际结算金额，金额为整数元；每行须在该行
        <strong>申请金额</strong>的 50%—150% 内（行内标注区间）；有调整时调整原因必填。确认后立即生效并计入已结算，不可直接修改，仅可通过受控回退处理。
      </Banner>

      {/* ③ 结算明细：与结算回执同列结构 */}
      <div
        style={{
          border: "1px solid var(--color-border)",
          borderRadius: 10,
          overflow: "hidden",
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {SETTLE_LINE_HEADINGS.map((h, idx) => (
                <th
                  key={h}
                  style={{
                    ...cellTh,
                    textAlign:
                      idx === 0
                        ? "center"
                        : idx === 4 || idx === 5
                          ? "right"
                          : idx === 6
                            ? "center"
                            : "left",
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const { min, max } = settleLineRange(l.serviceAmount)
              const out = l.actualAmount < min || l.actualAmount > max
              const remarkMissing =
                l.actualAmount !== l.serviceAmount && !l.remark.trim()
              return (
                <tr key={l.id}>
                  <td
                    style={{
                      ...cellTd,
                      textAlign: "center",
                      color: "#9CA3AF",
                      width: 36,
                    }}
                    className="font-mono-nums"
                  >
                    {i + 1}
                  </td>
                  <td style={{ ...cellTd, fontWeight: 600, width: 160 }}>
                    {productNames.of(l.variety)}
                  </td>
                  <td style={{ ...cellTd, width: 120, color: "#64748B" }}>
                    {l.serviceType}
                  </td>
                  <td style={{ ...cellTd, fontWeight: 600, width: 120 }}>
                    {l.serviceItem}
                  </td>
                  <td style={{ ...cellTd, textAlign: "right", width: 128 }}>
                    <div
                      className="font-mono-nums"
                      style={{ fontWeight: 600, color: "#334155" }}
                    >
                      {formatCNY(l.serviceAmount)}
                    </div>
                    <div
                      className="font-mono-nums"
                      style={{
                        fontSize: "var(--fs-12)",
                        color: "#94A3B8",
                        marginTop: 2,
                      }}
                    >
                      区间 {formatCNY(min)}~{formatCNY(max)}
                    </div>
                  </td>
                  <td style={{ ...cellTd, textAlign: "right", width: 150 }}>
                    <div
                      style={{
                        position: "relative",
                        display: "inline-block",
                      }}
                    >
                      <span
                        className="font-mono-nums"
                        style={{
                          position: "absolute",
                          left: 8,
                          top: 7,
                          fontSize: "var(--fs-12)",
                          color: "#94A3B8",
                          pointerEvents: "none",
                        }}
                      >
                        {CNY_SYMBOL}
                      </span>
                      <input
                        type="number"
                        step={1}
                        aria-label={`${l.serviceItem} 实际结算金额`}
                        value={l.actualAmount}
                        onChange={(e) =>
                          setLines(
                            patch(lines, i, {
                              actualAmount:
                                Math.round(Number(e.target.value) || 0),
                            }),
                          )
                        }
                        style={amountInput(l, out)}
                      />
                    </div>
                    {out && (
                      <div
                        style={{
                          fontSize: "var(--fs-12)",
                          color: "var(--color-danger-fg)",
                          marginTop: 3,
                        }}
                      >
                        超出区间，需在 {formatCNY(min)}~{formatCNY(max)} 内
                      </div>
                    )}
                  </td>
                  <td style={{ ...cellTd, textAlign: "center", width: 118 }}>
                    <SettleDeltaBadge
                      applied={l.serviceAmount}
                      actual={l.actualAmount}
                    />
                  </td>
                  <td style={cellTd}>
                    <input
                      value={l.remark}
                      aria-label={`${l.serviceItem} 调整原因及说明`}
                      onChange={(e) =>
                        setLines(patch(lines, i, { remark: e.target.value }))
                      }
                      placeholder={
                        l.actualAmount !== l.serviceAmount
                          ? "调价时必填，说明调整依据"
                          : "未调整无需填写"
                      }
                      style={{
                        ...inputStyle,
                        height: 32,
                        fontSize: "var(--fs-12)",
                        borderColor: remarkMissing
                          ? "var(--color-danger-fg)"
                          : "var(--color-border)",
                        background: remarkMissing
                          ? "var(--color-danger-bg)"
                          : "#fff",
                      }}
                    />
                    {remarkMissing && (
                      <div
                        style={{
                          fontSize: "var(--fs-12)",
                          color: "var(--color-danger-fg)",
                          marginTop: 3,
                        }}
                      >
                        已调整，原因必填
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* ④ 汇总：四锚点 + 大写金额 */}
      <div
        style={{
          background: "#F8FAFC",
          border: "1px solid var(--color-border)",
          borderRadius: 10,
          padding: "14px 18px",
          marginTop: 12,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 20,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: "var(--fs-12)", color: "#64748B" }}>
            最终结算大写金额
          </div>
          <div
            style={{
              display: "inline-block",
              fontSize: "var(--fs-14)",
              fontWeight: 600,
              background: "#fff",
              border: "1px solid #E2E8F0",
              borderRadius: 5,
              padding: "3px 10px",
              marginTop: 4,
            }}
          >
            {formatCNYUpper(finalAmount)}
          </div>
          <div
            style={{
              fontSize: "var(--fs-12)",
              color: "#98A2B3",
              marginTop: 6,
            }}
          >
            共 {lines.length} 项结算明细 · 逐行实时校验
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 24,
            flexWrap: "wrap",
          }}
        >
          {[
            {
              label: "申请总额",
              value: formatCNY(applied),
              color: "#334155",
              big: false,
            },
            {
              label: "调整差额",
              value:
                (finalAmount - applied > 0 ? "+" : "") +
                formatCNY(finalAmount - applied),
              color:
                finalAmount - applied > 0
                  ? "var(--color-danger-fg)"
                  : finalAmount - applied < 0
                    ? "var(--color-success-fg)"
                    : "#334155",
              big: false,
            },
            {
              label: "剩余可结算",
              value: formatCNY(remain),
              color: "#334155",
              big: false,
            },
          ].map((s) => (
            <div
              key={s.label}
              style={{ display: "flex", flexDirection: "column", gap: 2 }}
            >
              <span style={{ fontSize: "var(--fs-12)", color: "#64748B" }}>
                {s.label}
              </span>
              <span
                className="font-mono-nums"
                style={{
                  fontSize: "var(--fs-14)",
                  fontWeight: 600,
                  color: s.color,
                }}
              >
                {s.value}
              </span>
            </div>
          ))}
          <div style={{ width: 1, height: 36, background: "#CBD5E1" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span
              style={{
                fontSize: "var(--fs-12)",
                fontWeight: 600,
                color: "var(--color-brand)",
              }}
            >
              最终确认金额
            </span>
            <span
              className="font-mono-nums"
              style={{
                fontSize: 22,
                fontWeight: 700,
                color: exceedRemain
                  ? "var(--color-danger-fg)"
                  : "var(--color-brand)",
                letterSpacing: "-0.5px",
              }}
            >
              {formatCNY(finalAmount)}
            </span>
          </div>
        </div>
      </div>
      {exceedRemain && (
        <div
          style={{
            fontSize: "var(--fs-12)",
            color: "var(--color-danger-fg)",
            marginTop: 6,
          }}
        >
          最终确认金额已超出任务剩余可结算 {formatCNY(remain)}
          ，无法确认；请调低金额或拆分结算。
        </div>
      )}

      {/* ⑤ 确认声明 */}
      <label
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 8,
          marginTop: 12,
          padding: "10px 12px",
          background: "var(--color-brand-subtle)",
          borderRadius: 8,
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={declared}
          onChange={(e) => setDeclared(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          <strong style={{ color: "var(--color-brand)" }}>确认声明</strong>
          <div
            style={{
              color: "#334155",
              marginTop: 4,
              fontSize: "var(--fs-12)",
              lineHeight: 1.6,
            }}
          >
            {SETTLEMENT_DECLARATION_TEXT}
          </div>
        </span>
      </label>
    </Modal>
  )
}
