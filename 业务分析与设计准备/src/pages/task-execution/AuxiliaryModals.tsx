import { useEffect, useState } from "react"
import { FileText } from "lucide-react"
import { Button } from "../../components/Button"
import { Modal } from "../../components/Modal"
import { formatCNY } from "../../context/TaskDataContext"
import { useProductNames } from "../../hooks/useProductNames"
import { FILE_KIND_LABEL, fileKindOf, isInlinePreviewable } from "../../utils/attachment"
import type { ReportFile, Task } from "../../types"
import { Banner, Field, Info, inputStyle } from "./shared"

export function HistoryModal({
  task,
  onClose,
}: {
  task: Task | null
  onClose: () => void
}) {
  if (!task) return null
  return (
    <Modal
      open={!!task}
      title="结算历史记录"
      onClose={onClose}
      width={780}
      footer={
        <Button variant="outline" onClick={onClose}>
          关闭
        </Button>
      }
    >
      {task.settlements
        .filter((b) => b.confirmed && !b.voided)
        .map((b) => (
          <div
            key={b.id}
            style={{
              borderBottom: "1px solid #F3F4F6",
              padding: "10px 0",
              fontSize: "var(--fs-13)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <strong>{b.billNo}</strong>
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                {formatCNY(b.finalAmount)}
              </span>
            </div>
            <div style={{ color: "#667085", marginTop: 4 }}>
              执行归属月份 {b.serviceMonth} · {b.confirmedAt} · {b.confirmedBy}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => alert(`原型：下载对账单 ${b.billNo}.pdf`)}
              >
                下载对账单
              </Button>
              {b.paymentVoucher
                ? `凭证：${b.paymentVoucher}`
                : "未上传付款凭证"}
            </div>
          </div>
        ))}
    </Modal>
  )
}

export function VoucherModal({
  task,
  onClose,
  onSave,
}: {
  task: Task | null
  onClose: () => void
  onSave: (billId: string, name: string) => void
}) {
  const bill =
    task?.settlements.find(
      (b) => b.confirmed && !b.voided && !b.paymentVoucher,
    ) ?? task?.settlements.find((b) => b.confirmed && !b.voided)
  const [name, setName] = useState("付款凭证.pdf")
  if (!task || !bill) return null
  return (
    <Modal
      open={!!task}
      title="上传付款凭证"
      onClose={onClose}
      width={480}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={() => onSave(bill.id, name)}>
            上传
          </Button>
        </>
      }
    >
      <Field label="结算单">
        {bill.billNo}（执行归属月份 {bill.serviceMonth}）
      </Field>
      <div style={{ height: 8 }} />
      <Field label="凭证文件名">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={inputStyle}
        />
      </Field>
      <div style={{ fontSize: "var(--fs-12)", color: "#9CA3AF", marginTop: 8 }}>
        原型不真正上传文件，填写名称即可演示。
      </div>
    </Modal>
  )
}

const REPORT_FILE_ACCEPT =
  ".pdf,.doc,.docx,.xls,.xlsx,.zip,.png,.jpg,.jpeg"

export function ReportUploadModal({
  task,
  editing,
  onClose,
  onSave,
}: {
  task: Task | null
  /** 指定上传/重传的报告记录（待上传或已退回）；为空时先在弹框内选择记录 */
  editing?: ReportFile | null
  onClose: () => void
  onSave: (
    reportId: string,
    payload: {
      name: string
      fileName: string
      variety: string
      region: string
      itemName?: string
      url?: string
    },
  ) => void
}) {
  const [selectedId, setSelectedId] = useState("")
  const [fileName, setFileName] = useState("")
  const [fileUrl, setFileUrl] = useState<string | undefined>(undefined)
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  useEffect(() => {
    setSelectedId(editing?.id ?? "")
    setFileName(editing?.fileName ?? "")
    setFileUrl(undefined)
  }, [task?.id, editing?.id])
  if (!task) return null
  // 可上传目标：药厂分派生成的待上传记录 + 被退回待重传的记录
  const targets = task.reports.filter(
    (r) => r.status === "待上传" || r.status === "驳回",
  )
  const target =
    editing ?? task.reports.find((r) => r.id === selectedId) ?? null
  const invalidExt =
    fileName &&
    !REPORT_FILE_ACCEPT.split(",").some((ext) =>
      fileName.toLowerCase().endsWith(ext),
    )
  const isReupload = target?.status === "驳回"
  const canSubmit = !!target && !!fileName.trim() && !invalidExt
  const lockedFieldStyle: React.CSSProperties = {
    ...inputStyle,
    background: "#F9FAFB",
    color: "#475467",
  }
  return (
    <Modal
      open={!!task}
      title={isReupload ? "重新上传报告" : "上传报告"}
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={!canSubmit}
            onClick={() =>
              target &&
              onSave(target.id, {
                name: target.name,
                fileName: fileName.trim(),
                variety: target.variety ?? "",
                region: target.region ?? "",
                itemName: target.itemName,
                url: fileUrl,
              })
            }
          >
            {isReupload ? "重新上传" : "提交"}
          </Button>
        </>
      }
    >
      {!editing && (
        <Field label="选择报告任务">
          <select
            value={selectedId}
            onChange={(e) => {
              setSelectedId(e.target.value)
              setFileName("")
              setFileUrl(undefined)
            }}
            style={inputStyle}
          >
            <option value="">请选择</option>
            {targets.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}（{productNames.of(r.variety) || "—"} · {r.region ?? "全国"}
                {r.status === "驳回" ? " · 已退回" : ""}）
              </option>
            ))}
          </select>
          <div
            style={{
              fontSize: "var(--fs-12)",
              color: "#9CA3AF",
              marginTop: 4,
            }}
          >
            报告任务由药厂分派生成；名称、品种、区域随记录带出，不可修改。
          </div>
        </Field>
      )}
      {isReupload && (
        <Banner color="warning">
          重新上传后报告将回到「待审核」，原审核意见清空；版本号累加留痕。
        </Banner>
      )}
      {target && (
        <>
          {!editing && <div style={{ height: 10 }} />}
          <Field label="报告名称">
            <input value={target.name} readOnly style={lockedFieldStyle} />
          </Field>
          <div style={{ height: 10 }} />
          <Field label="附件">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="file"
                accept={REPORT_FILE_ACCEPT}
                style={{ fontSize: "var(--fs-12)" }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) {
                    setFileName(file.name)
                    setFileUrl(URL.createObjectURL(file))
                  }
                }}
              />
              {fileName && (
                <span
                  style={{
                    fontSize: "var(--fs-12)",
                    color: invalidExt ? "#C73A3A" : "#2F6BCE",
                  }}
                >
                  {fileName}
                </span>
              )}
            </div>
            {invalidExt && (
              <div
                style={{
                  fontSize: "var(--fs-12)",
                  color: "#C73A3A",
                  marginTop: 4,
                }}
              >
                不支持的附件格式，允许：{REPORT_FILE_ACCEPT}
              </div>
            )}
            <div
              style={{
                fontSize: "var(--fs-12)",
                color: "#9CA3AF",
                marginTop: 4,
              }}
            >
              上传后药厂可在线预览（图片/PDF）或下载；历史演示附件为占位示例。
            </div>
          </Field>
          <div style={{ height: 10 }} />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 12,
            }}
          >
            <Field label="所属品种">
              <input value={productNames.of(target.variety) || "—"} readOnly style={lockedFieldStyle} />
            </Field>
            <Field label="所属区域">
              <input value={target.region ?? "全国"} readOnly style={lockedFieldStyle} />
            </Field>
          </div>
          {target.itemName && (
            <>
              <div style={{ height: 10 }} />
              <Field label="关联服务项目（结算计价依据）">
                <input value={target.itemName} readOnly style={lockedFieldStyle} />
              </Field>
            </>
          )}
        </>
      )}
    </Modal>
  )
}

export function AttachmentPreviewModal({
  report,
  onClose,
  decide,
}: {
  report: ReportFile | null
  onClose: () => void
  /** 成果验收动作（当前级验收人打开待验收报告时提供）；驳回必填原因 */
  decide?: { onPass: () => void; onReject: (reason: string) => void }
}) {
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState("")
  if (!report || !report.fileName) return null
  const fileName = report.fileName
  const kind = fileKindOf(fileName)
  // 仅本会话真实上传的文件可在线内嵌预览；种子演示附件展示占位卡
  const inlineable = isInlinePreviewable(kind) && !!report.url
  return (
    <Modal
      open
      title="附件预览"
      onClose={onClose}
      width={680}
      footer={
        rejecting ? (
          <>
            <span style={{ marginRight: "auto", fontSize: "var(--fs-12)", color: "#C73A3A" }}>
              驳回原因必填，该报告将退回服务提供方补充
            </span>
            <Button
              variant="outline"
              onClick={() => {
                setRejecting(false)
                setRejectReason("")
              }}
            >
              取消
            </Button>
            <Button
              variant="danger"
              disabled={!rejectReason.trim()}
              onClick={() => decide?.onReject(rejectReason.trim())}
            >
              确认驳回
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              关闭
            </Button>
            {decide && (
              <>
                <Button variant="danger" onClick={() => setRejecting(true)}>
                  驳回
                </Button>
                <Button variant="primary" onClick={() => decide.onPass()}>
                  通过
                </Button>
              </>
            )}
          </>
        )
      }
    >
      {rejecting && (
        <>
          <div style={{ padding: "10px 12px", background: "#FFFBFA", border: "1px solid #F1C7C7", borderRadius: 6 }}>
            <input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="请填写驳回原因（必填），将退回服务提供方补充"
              style={{ width: "100%", height: 32, padding: "0 10px", fontSize: "var(--fs-13)", border: "1px solid #F1C7C7", borderRadius: 6, outline: "none", background: "#fff" }}
            />
          </div>
          <div style={{ height: 12 }} />
        </>
      )}
      <Info label="报告名称" value={report.name} />
      <div style={{ height: 10 }} />
      <Info label="附件" value={`${fileName} · ${FILE_KIND_LABEL[kind]}`} />
      <div style={{ height: 12 }} />
      {inlineable ? (
        kind === "image" ? (
          <img
            src={report.url}
            alt={fileName}
            style={{
              width: "100%",
              maxHeight: 360,
              objectFit: "contain",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              background: "#F9FAFB",
            }}
          />
        ) : (
          <iframe
            src={report.url}
            title={fileName}
            style={{
              width: "100%",
              height: 380,
              border: "1px solid var(--color-border)",
              borderRadius: 8,
            }}
          />
        )
      ) : (
        <div
          style={{
            border: "1px dashed var(--color-border)",
            borderRadius: 8,
            padding: "32px 20px",
            textAlign: "center",
            background: "#F9FAFB",
            color: "#667085",
            fontSize: "var(--fs-13)",
            lineHeight: 1.9,
          }}
        >
          <FileText size={28} style={{ marginBottom: 6 }} />
          <div style={{ color: "#344054", fontWeight: 600 }}>{fileName}</div>
          <div>{FILE_KIND_LABEL[kind]} · 演示占位预览</div>
          <div style={{ fontSize: "var(--fs-12)", color: "#98A2B3" }}>
            {report.url
              ? "该格式暂不支持在线预览，可下载到本地查看。"
              : "正式环境此处在线展示原始文件；演示附件可下载占位文件查看。"}
          </div>
        </div>
      )}
    </Modal>
  )
}

export function ReviewModal({
  task,
  onClose,
  onSave,
  onPreviewReport,
}: {
  task: Task | null
  onClose: () => void
  onSave: (reportId: string, pass: boolean, comment: string) => void
  onPreviewReport?: (report: ReportFile) => void
}) {
  const pending = task?.reports.find((r) => r.status === "待审核")
  const [comment, setComment] = useState("")
  if (!task) return null
  return (
    <Modal
      open={!!task}
      title="审核报告"
      onClose={onClose}
      width={520}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="danger"
            onClick={() => pending && onSave(pending.id, false, comment)}
          >
            驳回
          </Button>
          <Button
            variant="primary"
            onClick={() => pending && onSave(pending.id, true, comment)}
          >
            通过
          </Button>
        </>
      }
    >
      {!pending ? (
        <div style={{ fontSize: "var(--fs-13)" }}>没有待审核报告。</div>
      ) : (
        <>
          <Info label="报告名称" value={pending.name} />
          <div style={{ height: 10 }} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: "var(--fs-13)",
            }}
          >
            <span style={{ color: "#667085", minWidth: 72 }}>附件</span>
            <span>{pending.fileName ?? "—"}</span>
            {pending.fileName && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPreviewReport?.(pending)}
              >
                预览
              </Button>
            )}
          </div>
          <div style={{ height: 10 }} />
          <Field label="审核意见（驳回时必填）">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              style={{ ...inputStyle, height: "auto", padding: 10 }}
            />
          </Field>
        </>
      )}
    </Modal>
  )
}
