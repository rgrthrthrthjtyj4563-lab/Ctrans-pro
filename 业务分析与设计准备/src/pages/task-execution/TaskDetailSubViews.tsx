import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { Button } from "../../components/Button"
import { Tag } from "../../components/StatusTag"
import { Modal } from "../../components/Modal"
import { EmptyState } from "../../components/EmptyState"
import { Pagination } from "../../components/Pagination"
import { formatCNY } from "../../context/TaskDataContext"
import { formatCNYUpper, serviceCategoryLabel } from "../../constants"
import { visitRecords } from "../../data/mockData"
import { useProductNames } from "../../hooks/useProductNames"
import type { SettlementLine, Task, WorkgroupSplit } from "../../types"
import { SETTLEMENT_DECLARATION_TEXT } from "../../types"
import { DetailStatus } from "./TaskDetailChrome"
import {
  Info,
  Section,
  SETTLE_LINE_HEADINGS,
  SettleDeltaBadge,
  td,
  th,
  type PersonalAllocationRow,
} from "./shared"

export function PersonalAllocationDetail({
  split,
  task,
  rows,
  onBack,
  /** A11 接手/改派（2026-11 §2）：服务商管理员对未办待办转移经办人；仅未完成行可操作 */
  canTakeover = false,
  operatorName,
  activeSpecialists,
  onTakeover,
}: {
  split: WorkgroupSplit
  task: Task
  rows: PersonalAllocationRow[]
  onBack: () => void
  canTakeover?: boolean
  operatorName?: string
  activeSpecialists?: string[]
  onTakeover?: (assignId: string, targetSpecialist: string) => void
}) {
  const [detailRow, setDetailRow] = useState<PersonalAllocationRow | null>(null)
  const [reassignRow, setReassignRow] = useState<PersonalAllocationRow | null>(null)
  // 品种名称统一口径（显示用「完整通用名（商品名）」，数据里的品种键不变）
  const productNames = useProductNames()
  const cells = useMemo(() => {
    const order: string[] = []
    const bySpecialist = new Map<string, PersonalAllocationRow[]>()
    rows.forEach((row) => {
      if (!bySpecialist.has(row.specialist)) {
        bySpecialist.set(row.specialist, [])
        order.push(row.specialist)
      }
      bySpecialist.get(row.specialist)!.push(row)
    })
    return order.flatMap((specialist) => {
      const list = bySpecialist.get(specialist)!
      return list.map((row, i) => {
        const prev = list[i - 1]
        const showSpecialist = i === 0
        const showCategory = !prev || prev.category !== row.category
        let categorySpan = 0
        if (showCategory) {
          categorySpan = 1
          for (
            let j = i + 1;
            j < list.length && list[j].category === row.category;
            j += 1
          )
            categorySpan += 1
        }
        return {
          row,
          showSpecialist,
          specialistSpan: list.length,
          showCategory,
          categorySpan,
          groupStart: showSpecialist,
        }
      })
    })
  }, [rows])

  if (detailRow)
    return (
      <AllocationDetailPreview
        row={detailRow}
        task={task}
        workGroup={split.workGroup}
        onBack={() => setDetailRow(null)}
      />
    )

  const mergedTd: React.CSSProperties = {
    ...td,
    verticalAlign: "middle",
    fontWeight: 600,
    color: "var(--color-brand)",
  }
  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          borderBottom: "1px solid var(--color-border)",
          paddingBottom: 12,
          marginBottom: 16,
        }}
      >
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← 返回任务详情
        </Button>
        <span style={{ color: "#98A2B3", fontSize: "var(--fs-12)" }}>
          任务拆解 / {split.workGroup} · 个人分配任务明细
        </span>
      </div>
      <Section
        title="个人分配任务明细"
        subtitle={`${rows.length} 条业务明细 · ${new Set(rows.map((row) => row.specialist)).size} 位服务专员`}
      >
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {[
                "服务专员",
                "服务类型",
                "服务项目",
                "计划量",
                "已完成",
                "待完成",
                "金额",
                "执行状态",
                "完成时间",
                "操作",
              ].map((heading) => (
                <th
                  key={heading}
                  style={
                    heading === "金额" ? { ...th, textAlign: "right" } : th
                  }
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cells.map(
              ({
                row,
                showSpecialist,
                specialistSpan,
                showCategory,
                categorySpan,
                groupStart,
              }) => {
                const completed =
                  row.done ?? (row.progress === "已完成" ? row.workload : 0)
                const amount = row.amount ?? 0
                const completedAt =
                  row.completedAt ??
                  (row.progress === "已完成"
                    ? `${task.startDate.slice(0, 7)}-25 18:00`
                    : "—")
                const groupEdge = groupStart
                  ? { borderTop: "2px solid var(--color-border)" }
                  : {}
                return (
                  <tr key={row.id}>
                    {showSpecialist && (
                      <td
                        rowSpan={specialistSpan}
                        style={{
                          ...mergedTd,
                          ...groupEdge,
                          background: "#F5FAF8",
                        }}
                      >
                        <strong>{row.specialist}</strong>
                        <div
                          style={{
                            color: "#98A2B3",
                            fontSize: "var(--fs-11)",
                            fontWeight: 400,
                            marginTop: 2,
                          }}
                        >
                          {specialistSpan} 条业务
                        </div>
                        {canTakeover && activeSpecialists && !activeSpecialists.includes(row.specialist) && (
                          <div style={{ marginTop: 4 }}>
                            <Tag label="经办人已失效" color="danger" />
                          </div>
                        )}
                        {row.takenOverFrom && (
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: "var(--fs-11)",
                              fontWeight: 400,
                              color: "#C77A16",
                              lineHeight: 1.5,
                            }}
                          >
                            接手记录：{row.takenOverFrom} → {row.specialist}
                            （{row.takenOverBy} · {row.takenOverAt}）
                          </div>
                        )}
                      </td>
                    )}
                    {showCategory && (
                      <td
                        rowSpan={categorySpan}
                        style={{ ...td, verticalAlign: "middle", ...groupEdge }}
                      >
                        {serviceCategoryLabel(row.category ?? "市场推广服务")}
                      </td>
                    )}
                    <td style={{ ...td, ...groupEdge }}>{row.itemName}</td>
                    <td style={{ ...td, ...groupEdge }}>{row.workload}</td>
                    <td style={{ ...td, ...groupEdge }}>{completed}</td>
                    <td style={{ ...td, ...groupEdge }}>
                      {Math.max(0, row.workload - completed)}
                    </td>
                    <td
                      style={{
                        ...td,
                        textAlign: "right",
                        fontFamily: "'JetBrains Mono', monospace",
                        ...groupEdge,
                      }}
                    >
                      {formatCNY(amount)}
                    </td>
                    <td style={{ ...td, ...groupEdge }}>
                      <DetailStatus
                        label={row.progress === "已完成" ? "已完成" : "执行中"}
                      />
                    </td>
                    <td style={{ ...td, ...groupEdge }}>{completedAt}</td>
                    <td style={{ ...td, ...groupEdge }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <Button
                          variant="soft"
                          size="sm"
                          onClick={() => setDetailRow(row)}
                        >
                          查看详情
                        </Button>
                        {canTakeover &&
                         row.progress === "未完成" &&
                         task.workloadAssigns.some((a) => a.id === row.id) && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                operatorName &&
                                onTakeover?.(row.id, operatorName)
                              }
                            >
                              接手
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setReassignRow(row)}
                            >
                              改派
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              },
            )}
          </tbody>
        </table>
      </Section>

      {/* 改派弹窗：从本服务商有效成员中选择合资格接手人（A11） */}
      {reassignRow && canTakeover && (
        <Modal
          open
          title={`改派待办 · ${reassignRow.itemName}`}
          onClose={() => setReassignRow(null)}
          width={520}
          footer={
            <>
              <Button variant="outline" onClick={() => setReassignRow(null)}>
                取消
              </Button>
            </>
          }
        >
          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ fontSize: "var(--fs-13)", color: "#667085", lineHeight: 1.6 }}>
              将「{reassignRow.specialist}」名下未办工作量
              （{productNames.of(reassignRow.variety ?? split.variety)} · {reassignRow.region ?? split.region} ·{" "}
              {reassignRow.itemName} × {reassignRow.workload}）转移给其他合资格人员。
              仅转移未办工作：已提交成果保留原经办人，历史组名与金额不变。
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(activeSpecialists ?? [])
                .filter((n) => n !== reassignRow.specialist)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      onTakeover?.(reassignRow.id, n)
                      setReassignRow(null)
                    }}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 999,
                      border: "1px solid var(--color-border)",
                      background: "#fff",
                      cursor: "pointer",
                      fontSize: "var(--fs-13)",
                    }}
                  >
                    改派给 {n}
                  </button>
                ))}
              {(activeSpecialists ?? []).filter((n) => n !== reassignRow.specialist)
                .length === 0 && (
                <span style={{ fontSize: "var(--fs-13)", color: "#C73A3A" }}>
                  本服务提供方暂无其他有效成员可接手；请先在「用户管理」为合资格人员建档或恢复成员身份。
                </span>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

const VISIT_PAGE_SIZE = 5
const visitColumns = [
  { label: "医院", width: 200 },
  { label: "医院等级", width: 96 },
  { label: "科室", width: 110 },
  { label: "被拜访人", width: 96 },
  { label: "拜访品种-规格", width: 230 },
  { label: "拜访时段", width: 80 },
  { label: "开始 / 结束时间", width: 190 },
]
const visitTh: React.CSSProperties = {
  padding: "9px 12px",
  textAlign: "left",
  fontSize: "var(--fs-12)",
  fontWeight: 600,
  color: "var(--color-text-2)",
  background: "var(--color-table-stripe)",
  borderBottom: "1px solid var(--color-border)",
  whiteSpace: "nowrap",
}
const visitTd: React.CSSProperties = {
  padding: "10px 12px",
  fontSize: "var(--fs-13)",
  color: "var(--color-text-1)",
  borderBottom: "1px solid #F3F4F6",
  verticalAlign: "middle",
}
const visitEllipsis: React.CSSProperties = {
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
}

/** 拜访记录的品种：统一显示名 + 实际品规（规格 · 包装），保留追溯实际品规所需的信息 */
function VarietyWithSpec({ name, productNames }: { name: string; productNames: ReturnType<typeof useProductNames> }) {
  const spec = productNames.specOf(name)
  const label = productNames.of(name)
  return (
    <span style={visitEllipsis} title={spec ? `${label} · ${spec}` : label}>
      {label}
      {spec && <span style={{ color: "#98A2B3" }}> · {spec}</span>}
    </span>
  )
}

export function VisitRecordsTable({
  task,
  row,
  workGroup,
}: {
  task: Task
  row: PersonalAllocationRow
  workGroup: string
}) {
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const productNames = useProductNames()
  const records = useMemo(() => {
    const taskRecords = visitRecords.filter(
      (record) => record.taskId === task.id,
    )
    const unassignedRecords = visitRecords.filter((record) => !record.taskId)
    const varietyRecords = unassignedRecords.filter((record) =>
      task.varieties.includes(record.variety),
    )
    // 无任务关联的历史原型数据按品种、专员与工作组逐级匹配，保留可浏览的演示记录。
    const source = taskRecords.length
      ? taskRecords
      : varietyRecords.length
        ? varietyRecords
        : unassignedRecords
    const exactMatches = source.filter(
      (record) =>
        record.specialist === row.specialist && record.workGroup === workGroup,
    )
    const relatedMatches = source.filter(
      (record) =>
        record.specialist === row.specialist || record.workGroup === workGroup,
    )
    const scopedRecords = exactMatches.length
      ? exactMatches
      : relatedMatches.length
        ? relatedMatches
        : source
    return [...scopedRecords].sort((a, b) =>
      b.startTime.localeCompare(a.startTime),
    )
  }, [task.id, task.varieties, row.specialist, workGroup])

  const keyword = query.trim().toLowerCase()
  const filteredRecords = keyword
    ? records.filter((record) =>
        [
          record.hospital,
          record.hospitalGrade,
          record.department,
          record.visitee,
          record.visitPeriod,
          record.startTime,
          record.endTime,
        ].some((value) => value.toLowerCase().includes(keyword)) ||
        // 品种按 通用名 / 商品名 / 显示名 搜索
        productNames.match(record.variety, keyword)
      )
    : records
  const totalPages = Math.max(
    1,
    Math.ceil(filteredRecords.length / VISIT_PAGE_SIZE),
  )
  const currentPage = Math.min(page, totalPages)
  const pageRecords = filteredRecords.slice(
    (currentPage - 1) * VISIT_PAGE_SIZE,
    currentPage * VISIT_PAGE_SIZE,
  )

  return (
    <div style={{ marginTop: 18 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              fontSize: "var(--fs-14)",
              fontWeight: 650,
              color: "var(--color-text-1)",
            }}
          >
            拜访记录
          </span>
          <span
            aria-live="polite"
            style={{ fontSize: "var(--fs-12)", color: "var(--color-text-3)" }}
          >
            {keyword
              ? `筛选 ${filteredRecords.length} / ${records.length} 条`
              : `共 ${records.length} 条 · 按开始时间倒序`}
          </span>
        </div>
        <div
          style={{
            position: "relative",
            width: 300,
            maxWidth: "100%",
            flex: "0 1 300px",
          }}
        >
          <Search
            size={15}
            color="var(--color-text-3)"
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              pointerEvents: "none",
            }}
          />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
            placeholder="搜索医院、科室、被拜访人、品种"
            aria-label="搜索拜访记录"
            style={{
              width: "100%",
              height: 34,
              padding: "0 10px 0 32px",
              border: "1px solid var(--color-border)",
              borderRadius: 6,
              background: "var(--color-surface)",
              color: "var(--color-text-1)",
              fontFamily: "inherit",
              fontSize: "var(--fs-12)",
            }}
          />
        </div>
      </div>

      <div
        style={{
          marginTop: 12,
          border: "1px solid var(--color-border)",
          borderRadius: 8,
          overflow: "hidden",
          background: "var(--color-surface)",
        }}
      >
        {filteredRecords.length === 0 ? (
          <EmptyState
            title={keyword ? "未找到匹配的拜访记录" : "暂无拜访记录"}
            description={
              keyword
                ? "请尝试缩短关键词，或搜索医院、科室、被拜访人和品种。"
                : "当前明细下还没有可展示的拜访数据。"
            }
            action={
              keyword
                ? {
                    label: "清除搜索",
                    onClick: () => {
                      setQuery("")
                      setPage(1)
                    },
                  }
                : undefined
            }
          />
        ) : (
          <div
            role="region"
            aria-label="拜访数据表格，可横向滚动"
            tabIndex={0}
            style={{
              overflowX: "auto",
              WebkitOverflowScrolling: "touch",
              outlineOffset: -2,
            }}
          >
            <table
              aria-label="拜访数据列表"
              style={{
                width: "100%",
                minWidth: 1060,
                borderCollapse: "separate",
                borderSpacing: 0,
                tableLayout: "fixed",
              }}
            >
              <colgroup>
                {visitColumns.map((column) => (
                  <col key={column.label} style={{ width: column.width }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {visitColumns.map((column, index) => (
                    <th
                      key={column.label}
                      scope="col"
                      style={{
                        ...visitTh,
                        ...(index === 0
                          ? {
                              position: "sticky",
                              left: 0,
                              zIndex: 2,
                              boxShadow: "1px 0 0 var(--color-border)",
                            }
                          : {}),
                      }}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRecords.map((record) => (
                  <tr
                    key={record.id}
                    style={{ background: "var(--color-surface)" }}
                    onMouseEnter={(event) => {
                      event.currentTarget.style.background = "#F5FAF8"
                    }}
                    onMouseLeave={(event) => {
                      event.currentTarget.style.background =
                        "var(--color-surface)"
                    }}
                  >
                    <td
                      style={{
                        ...visitTd,
                        position: "sticky",
                        left: 0,
                        zIndex: 1,
                        background: "inherit",
                        boxShadow: "1px 0 0 var(--color-border)",
                      }}
                    >
                      <span
                        style={{ ...visitEllipsis, fontWeight: 550 }}
                        title={record.hospital}
                      >
                        {record.hospital}
                      </span>
                    </td>
                    <td style={{ ...visitTd, whiteSpace: "nowrap" }}>
                      {record.hospitalGrade}
                    </td>
                    <td style={visitTd}>{record.department}</td>
                    <td style={{ ...visitTd, whiteSpace: "nowrap" }}>
                      {record.visitee}
                    </td>
                    <td style={visitTd}>
                      <VarietyWithSpec name={record.variety} productNames={productNames} />
                    </td>
                    <td style={visitTd}>
                      <Tag label={record.visitPeriod} color="brand" />
                    </td>
                    <td style={visitTd}>
                      <div style={{ display: "grid", gap: 3 }}>
                        {[
                          ["开始", record.startTime],
                          ["结束", record.endTime],
                        ].map(([label, time]) => (
                          <div
                            key={label}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              whiteSpace: "nowrap",
                            }}
                          >
                            <span
                              style={{
                                width: 24,
                                flexShrink: 0,
                                fontSize: "var(--fs-12)",
                                color: "var(--color-text-3)",
                              }}
                            >
                              {label}
                            </span>
                            <span
                              className="font-mono-nums"
                              style={{ fontSize: "var(--fs-12)" }}
                            >
                              {time}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {filteredRecords.length > VISIT_PAGE_SIZE && (
        <Pagination
          page={currentPage}
          pageSize={VISIT_PAGE_SIZE}
          total={filteredRecords.length}
          onChange={setPage}
        />
      )}
    </div>
  )
}

export function AllocationDetailPreview({
  row,
  task,
  workGroup,
  onBack,
}: {
  row: PersonalAllocationRow
  task: Task
  workGroup: string
  onBack: () => void
}) {
  const completed = row.done ?? (row.progress === "已完成" ? row.workload : 0)
  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          borderBottom: "1px solid var(--color-border)",
          paddingBottom: 12,
          marginBottom: 16,
        }}
      >
        <Button variant="outline" size="sm" onClick={onBack}>
          ← 返回个人分配明细
        </Button>
        <span style={{ color: "#98A2B3", fontSize: "var(--fs-12)" }}>
          任务拆解 / {workGroup} · 个人分配任务明细 / 明细详情
        </span>
      </div>
      <Section
        title="明细详情"
        subtitle={`${row.specialist} · ${serviceCategoryLabel(row.category ?? "市场推广服务")} · ${row.itemName}`}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: 10,
          }}
        >
          <Info label="服务专员" value={row.specialist} />
          <Info label="服务类型" value={serviceCategoryLabel(row.category ?? "市场推广服务")} />
          <Info label="服务项目" value={row.itemName} />
          <Info label="计划量" value={row.workload} />
          <Info
            label="已完成 / 待完成"
            value={`${completed} / ${Math.max(0, row.workload - completed)}`}
          />
          <Info
            label="金额"
            value={
              <strong style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                {formatCNY(row.amount ?? 0)}
              </strong>
            }
          />
          <Info
            label="执行状态"
            value={
              <DetailStatus
                label={row.progress === "已完成" ? "已完成" : "执行中"}
              />
            }
          />
          <Info label="完成时间" value={row.completedAt ?? "—"} />
        </div>
        <VisitRecordsTable task={task} row={row} workGroup={workGroup} />
      </Section>
    </>
  )
}

export function SettlementReceipt({
  task,
  bill,
  isSales,
  onConfirm,
}: {
  task: Task
  bill: {
    id: string
    no: string
    period: string
    amount: number
    status: string
    createdAt: string
    lines: SettlementLine[]
  }
  isSales: boolean
  onConfirm: () => void
}) {
  const actual = bill.lines.reduce((sum, line) => sum + line.actualAmount, 0)
  const productNames = useProductNames()
  return (
    <div
      style={{
        marginTop: 14,
        border: "1px solid #D7E2F0",
        background: "#fff",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "11px 16px",
          background: "#3384C8",
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <strong>结算单详情</strong>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {bill.no}
          <DetailStatus label={bill.status} />
        </span>
      </div>
      <div style={{ padding: 16 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 1,
            background: "#BFE6E8",
            borderRadius: 6,
            overflow: "hidden",
            marginBottom: 12,
          }}
        >
          {[
            ["结算单编号", bill.no],
            ["服务品种", task.varieties.map(productNames.of).join("、")],
            ["推广时段", `${task.startDate} ~ ${task.endDate}`],
            ["制单日", bill.createdAt],
            ["服务委托方", task.holderPharma],
            ["服务提供方", task.provider],
          ].map(([label, value]) => (
            <div
              key={label}
              style={{
                display: "grid",
                gridTemplateColumns: "92px 1fr",
                padding: "9px 12px",
                background: "#E1F7F7",
                fontSize: "var(--fs-13)",
              }}
            >
              <span style={{ color: "#344054" }}>{label}：</span>
              <span>{value}</span>
            </div>
          ))}
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {SETTLE_LINE_HEADINGS.map((heading, idx) => (
                <th
                  key={heading}
                  style={{
                    ...th,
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
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line, index) => (
              <tr key={line.id}>
                <td
                  className="font-mono-nums"
                  style={{ ...td, textAlign: "center", color: "#9CA3AF" }}
                >
                  {index + 1}
                </td>
                <td style={{ ...td, fontWeight: 600 }}>{productNames.of(line.variety)}</td>
                <td style={{ ...td, color: "#64748B" }}>{line.serviceType}</td>
                <td style={{ ...td, fontWeight: 600 }}>{line.serviceItem}</td>
                <td
                  className="font-mono-nums"
                  style={{
                    ...td,
                    textAlign: "right",
                    color: "#334155",
                  }}
                >
                  {formatCNY(line.serviceAmount)}
                </td>
                <td
                  className="font-mono-nums"
                  style={{
                    ...td,
                    textAlign: "right",
                    fontWeight: 650,
                  }}
                >
                  {formatCNY(line.actualAmount)}
                </td>
                <td style={{ ...td, textAlign: "center" }}>
                  <SettleDeltaBadge
                    applied={line.serviceAmount}
                    actual={line.actualAmount}
                  />
                </td>
                <td style={td}>{line.remark || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #D7E2F0",
            marginTop: 26,
            padding: "18px 28px",
          }}
        >
          <strong>最终结算金额（大写）：{formatCNYUpper(actual)}</strong>
          <strong
            style={{
              fontSize: "var(--fs-18)",
              fontFamily: "'JetBrains Mono', monospace",
            }}
          >
            {formatCNY(actual)}
          </strong>
        </div>
        <div
          style={{
            background: "#F7F8FA",
            padding: "10px 12px",
            color: "#475467",
            fontSize: "var(--fs-12)",
            lineHeight: 1.7,
          }}
        >
          <strong>声明：</strong>
          {SETTLEMENT_DECLARATION_TEXT}
        </div>
        {isSales && ["待对账", "对账中"].includes(bill.status) && (
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              marginTop: 12,
            }}
          >
            <Button variant="primary" onClick={onConfirm}>
              确认结算单
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
