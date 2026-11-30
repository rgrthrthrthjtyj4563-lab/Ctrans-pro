import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Download, FileText, FileUp } from 'lucide-react';
import { Button } from '../../components/Button';
import { Tag } from '../../components/StatusTag';
import { VmModal, type AddToast } from './varietyParts';
import {
  IMPORT_TEMPLATE_FILE_NAME, analyzeImportRows, buildImportPreset, buildImportTemplateCsv, parseDelimitedText, triggerCsvDownload,
  type DraftItem, type ExistingIndexes, type ImportPresetId, type ImportRow, type ImportRowAnalysis,
} from './varietyRules';

interface Props {
  pharmaName: string;
  existing: ExistingIndexes;
  drafts: readonly DraftItem[];
  onClose: () => void;
  /** 确认后把勾选行交给待建档清单；skippedConflicts 为被自动跳过的重复品规行数 */
  onConfirm: (picked: ImportRowAnalysis[], skippedConflicts: number) => void;
  addToast: AddToast;
}

/** 读文件文本：按 UTF-8 解码出现乱码字符时回退 GBK（Excel 在中文环境另存的普通 CSV） */
async function readText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  if (!utf8.includes('\uFFFD')) return utf8;
  try { return new TextDecoder('gbk').decode(buffer); } catch { return utf8; }
}

/** 「表格导入品种」弹窗：下载模板 / 解析本地 CSV·TSV / 载入演示示例包 → 预检 → 加入待建档清单 */
export function VarietyImportModal({ pharmaName, existing, drafts, onClose, onConfirm, addToast }: Props) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [skipConflicts, setSkipConflicts] = useState(true);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const readSeqRef = useRef(0);

  const analyzed = useMemo(() => analyzeImportRows(rows, existing, drafts), [rows, existing, drafts]);
  const readyCount = analyzed.filter((row) => !row.conflict && row.missing.length === 0).length;
  const incompleteCount = analyzed.filter((row) => !row.conflict && row.missing.length > 0).length;
  const conflictCount = analyzed.filter((row) => row.conflict).length;

  const selectable = analyzed.filter((row) => !(skipConflicts && row.conflict));
  const selectedCount = selectable.filter((row) => selectedIds.has(row.rowId)).length;
  const allSelected = selectable.length > 0 && selectable.every((row) => selectedIds.has(row.rowId));

  function load(fileName: string, nextRows: ImportRow[]) {
    const nextAnalyzed = analyzeImportRows(nextRows, existing, drafts);
    setFileName(fileName);
    setError('');
    setRows(nextRows);
    setSelectedIds(new Set(nextAnalyzed.filter((row) => !(skipConflicts && row.conflict)).map((row) => row.rowId)));
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['csv', 'tsv', 'txt'].includes(extension)) {
      setError('当前原型支持直接解析 .csv / .tsv 文件；如需演示 Excel 效果，请点击「下载 CSV 模板」或使用下方的示例数据包。');
      return;
    }
    const seq = ++readSeqRef.current;
    const text = await readText(file);
    if (seq !== readSeqRef.current) return;
    const parsed = parseDelimitedText(text);
    if (parsed.length === 0) {
      setError('未识别到有效的品种数据行，请确认第一行包含标准表头（批准文号、通用名、剂型、规格、包装）。');
      return;
    }
    load(file.name, parsed);
  }

  function reset() {
    readSeqRef.current += 1;
    setFileName(''); setRows([]); setSelectedIds(new Set()); setError('');
  }

  function downloadTemplate() {
    triggerCsvDownload(IMPORT_TEMPLATE_FILE_NAME, buildImportTemplateCsv(pharmaName));
    addToast({ type: 'info', title: '导入模板已下载', description: `文件：${IMPORT_TEMPLATE_FILE_NAME}（可直接用 Excel 编辑）` });
  }

  function toggleSkipConflicts(next: boolean) {
    setSkipConflicts(next);
    if (next) setSelectedIds(new Set(analyzed.filter((row) => !row.conflict && selectedIds.has(row.rowId)).map((row) => row.rowId)));
  }

  function toggleRow(rowId: number, checked: boolean) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (checked) next.add(rowId); else next.delete(rowId);
      return next;
    });
  }

  function confirm() {
    const picked = analyzed.filter((row) => selectedIds.has(row.rowId));
    if (picked.length === 0) return;
    onConfirm(picked, analyzed.filter((row) => row.conflict && !selectedIds.has(row.rowId)).length);
  }

  function loadPreset(id: ImportPresetId) {
    const preset = buildImportPreset(id, pharmaName);
    load(preset.fileName, preset.rows);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files?.[0]);
  }

  const footerHint = rows.length === 0
    ? '导入的数据将先加入「待建档品种清单」，可继续核对与补全后再提交。'
    : conflictCount > 0 && skipConflicts
      ? `已自动跳过 ${conflictCount} 条重复品规记录；带入后，待补齐条目将自动展开方便补充。`
      : '信息完整的条目将自动折叠，待补齐条目将自动展开方便补充。';

  return <VmModal
    title="表格导入品种" width={860} onClose={onClose}
    footer={<div className="vm-imp-footer">
      <span className="vm-imp-footer-hint">{footerHint}</span>
      <div className="vm-imp-footer-actions">
        <Button variant="outline" onClick={onClose}>取消</Button>
        <Button variant="primary" disabled={selectedCount === 0} onClick={confirm}>{selectedCount > 0 ? `加入待建档清单（${selectedCount} 条）` : '加入待建档清单'}</Button>
      </div>
    </div>}
  >
    {error && <div className="vm-notice vm-notice-error" role="alert">{error}</div>}

    {rows.length === 0 ? <>
      <div className="vm-imp-template-bar">
        <div className="vm-imp-template-info">
          <strong>步骤 1：准备品种导入表</strong><br />
          必填列：批准文号*、通用名*、商品名*、剂型*、规格*、包装*（选填：生产企业）。
        </div>
        <Button variant="outline" size="sm" icon={<Download size={13} />} onClick={downloadTemplate}>下载 CSV 模板</Button>
      </div>

      <label
        className={`vm-dropzone${dragging ? ' vm-is-dragover' : ''}`}
        onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; if (!dragging) setDragging(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={onDrop}
      >
        <input type="file" accept=".csv,.tsv,.txt" hidden onChange={(event) => { void handleFile(event.target.files?.[0]); event.target.value = ''; }} />
        <span className="vm-dropzone-icon" aria-hidden="true"><FileUp size={20} /></span>
        <div className="vm-dropzone-title">点击选择表格文件，或将文件拖拽至此处</div>
        <div className="vm-dropzone-desc">支持按模板填写的 CSV / TSV 文件；解析后可先预检筛选，再统一加入待建档品种清单</div>
      </label>

      <div className="vm-imp-preset-bar">
        <span className="vm-imp-preset-label">演示快捷载入（免准备本地文件）：</span>
        <div className="vm-imp-preset-actions">
          <Button variant="outline" size="sm" onClick={() => loadPreset('mixed')}>载入标准示例包（3 条，含缺失与已建档）</Button>
          <Button variant="soft" size="sm" className="vm-btn-subtle" onClick={() => loadPreset('clean')}>载入全合规示例包（3 条）</Button>
        </div>
      </div>
    </> : <>
      <div className="vm-imp-file-pill">
        <div className="vm-imp-file-meta">
          <FileText size={16} aria-hidden />
          <span className="vm-imp-file-name">{fileName}</span>
          <span className="vm-imp-file-count">（共解析 {analyzed.length} 条记录）</span>
        </div>
        <Button variant="outline" size="sm" onClick={reset}>重新选择文件</Button>
      </div>

      <div className="vm-imp-summary-bar">
        <div className="vm-imp-summary-pills">
          <Tag color="success" label={`信息完整 ${readyCount} 条`} />
          {incompleteCount > 0 && <Tag color="warning" label={`待补齐 ${incompleteCount} 条`} />}
          {conflictCount > 0 && <Tag color="danger" label={`重复品规 ${conflictCount} 条`} />}
        </div>
        {conflictCount > 0 && <label className="vm-imp-skip">
          <input type="checkbox" className="vm-checkbox" checked={skipConflicts} onChange={(event) => toggleSkipConflicts(event.target.checked)} />
          <span>自动跳过重复品规（推荐）</span>
        </label>}
      </div>

      <div className="vm-imp-preview">
        <div className="vm-imp-preview-scroll">
          <table className="vm-imp-table" aria-label="表格导入预检结果">
            <thead><tr>
              <th scope="col" className="vm-cell-check"><input type="checkbox" className="vm-checkbox" aria-label="全选可导入行" checked={allSelected} disabled={selectable.length === 0} onChange={(event) => setSelectedIds(event.target.checked ? new Set(selectable.map((row) => row.rowId)) : new Set())} /></th>
              <th scope="col" className="vm-imp-col-line">行号</th>
              <th scope="col">通用名 / 商品名</th>
              <th scope="col">批准文号</th>
              <th scope="col">剂型 / 规格</th>
              <th scope="col">包装</th>
              <th scope="col">预检结果</th>
            </tr></thead>
            <tbody>{analyzed.map((row) => {
              const disabled = skipConflicts && row.conflict;
              const checked = !disabled && selectedIds.has(row.rowId);
              return <tr key={row.rowId} className={row.conflict ? 'vm-row-conflict' : checked ? 'vm-row-selected' : undefined}>
                <td className="vm-cell-check"><input type="checkbox" className="vm-checkbox" aria-label={`选择第 ${row.lineNo} 行 ${row.form.genericName || '（未填写通用名）'}`} checked={checked} disabled={disabled} onChange={(event) => toggleRow(row.rowId, event.target.checked)} /></td>
                <td className="vm-mono vm-imp-line-no">#{row.lineNo}</td>
                <td>
                  <div className="vm-imp-name">{row.form.genericName || '—'}</div>
                  {row.form.tradeName && <div className="vm-imp-trade">{row.form.tradeName}</div>}
                </td>
                <td className="vm-mono">{row.form.approvalNo || '—'}</td>
                <td>{[row.form.dosageForm, row.form.spec].filter(Boolean).join(' / ') || '—'}</td>
                <td className={row.form.package ? undefined : 'vm-imp-missing-cell'}>{row.form.package || '待补充'}</td>
                <td><Tag color={row.statusTone} label={row.statusText} /></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </div>
    </>}
  </VmModal>;
}
