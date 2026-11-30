import type { NmpaDrugRecord } from '../../data/nmpaDrugRegistry';
import type { Variety } from '../../types';

/** 品种档案表单（与 TaskDataContext 的 Omit<Variety, 'id'> 同构，不改 types.ts） */
export type VarietyForm = Omit<Variety, 'id'>;
export type VarietyFieldKey = 'approvalNo' | 'genericName' | 'tradeName' | 'dosageForm' | 'spec' | 'package' | 'manufacturer';
export type DraftSource = 'nmpa' | 'import' | 'manual';
/** 与 components/StatusTag 的 Tag color 对齐 */
export type Tone = 'default' | 'brand' | 'info' | 'success' | 'warning' | 'danger';

export interface VarietyFieldDef { key: VarietyFieldKey; label: string; placeholder: string; required: boolean; }

/** 建档表单的 7 个字段：新建清单、表格导入、编辑弹窗共用（不含「最小制剂单位」） */
export const VARIETY_FIELDS: readonly VarietyFieldDef[] = [
  { key: 'approvalNo', label: '批准文号', placeholder: '如：国药准字H20051408', required: true },
  { key: 'genericName', label: '通用名', placeholder: '如：阿托伐他汀钙片', required: true },
  { key: 'tradeName', label: '商品名', placeholder: '如：力普妥', required: false },
  { key: 'dosageForm', label: '剂型', placeholder: '如：片剂', required: true },
  { key: 'spec', label: '规格', placeholder: '如：10mg', required: true },
  { key: 'package', label: '包装', placeholder: '如：7片/盒', required: true },
  { key: 'manufacturer', label: '生产企业', placeholder: '填写实际生产企业', required: false },
];

/** 判重只看这三个字段：系统品种、药监局记录、清单草稿、导入行共用同一口径 */
export type SkuFields = Pick<VarietyForm, 'approvalNo' | 'spec' | 'package'>;

export function normKeyPart(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

/**
 * 经营品规唯一键 = 批准文号 + 规格 + 包装（去空格、忽略大小写）。
 * 任一为空返回空串，表示信息不足以判重、不参与拦截。
 */
export function varietySkuKey(form: SkuFields): string {
  const approvalNo = normKeyPart(form.approvalNo);
  const spec = normKeyPart(form.spec);
  const pkg = normKeyPart(form.package);
  if (!approvalNo || !spec || !pkg) return '';
  return `${approvalNo}::${spec}::${pkg}`;
}

export interface ExistingIndexes { skuKeys: Set<string>; approvalNos: Set<string>; }

/** 系统已建档索引：skuKeys 用于强拦截，approvalNos 仅用于「同文号不同品规」的温和提示 */
export function buildExistingIndexes(varieties: readonly Variety[], excludeId?: string): ExistingIndexes {
  const skuKeys = new Set<string>();
  const approvalNos = new Set<string>();
  for (const variety of varieties) {
    if (variety.id === excludeId) continue;
    const sku = varietySkuKey(variety);
    if (sku) skuKeys.add(sku);
    const approvalNo = normKeyPart(variety.approvalNo);
    if (approvalNo) approvalNos.add(approvalNo);
  }
  return { skuKeys, approvalNos };
}

export function emptyVarietyForm(): VarietyForm {
  return {
    genericName: '', tradeName: '', approvalNo: '', applicableDept: '', dosageForm: '',
    spec: '', package: '', unit: '', holder: '', manufacturer: '', validUntil: '', activePriceBookId: '',
  };
}

/** 联查可回填的字段：药监局记录里非空才覆盖，空值保持表单现状由用户补充 */
export function recordFormPatch(record: NmpaDrugRecord): Partial<VarietyForm> {
  const patch: Partial<VarietyForm> = {};
  for (const { key } of VARIETY_FIELDS) {
    const value = String(record[key] ?? '').trim();
    if (value) patch[key] = value;
  }
  return patch;
}

export function missingVarietyFields(form: VarietyForm): VarietyFieldDef[] {
  return VARIETY_FIELDS.filter(({ key, required }) => required && !String(form[key] ?? '').trim());
}

/* ───────────────────────── 待建档品种清单 ───────────────────────── */

export interface DraftItem {
  id: number;
  source: DraftSource;
  /** 来源药监局记录 id（联查带入时有值，用于结果表「已加入」回显） */
  sourceId: string | null;
  /** 由药监局同步带入的字段，用于「药监局同步」标记 */
  syncedKeys: ReadonlySet<string>;
  expanded: boolean;
  form: VarietyForm;
}

/** system = 与系统已建档品规重复；draft = 与清单内其他品规重复 */
export type DraftConflict = 'system' | 'draft';

export interface DraftAnalysis {
  conflict: DraftConflict | null;
  missing: VarietyFieldDef[];
  fieldErrors: Partial<Record<VarietyFieldKey, string>>;
  statusTone: Tone;
  statusText: string;
  firstIssueKey: VarietyFieldKey | null;
  /** 同批准文号但规格或包装不同：合法的独立品规，放行并给蓝色提示 */
  sameApprovalVariant: boolean;
  ready: boolean;
}

export interface DraftLocation { draftId: number; key: VarietyFieldKey | null; }

export interface DraftSummary {
  readyCount: number;
  conflictCount: number;
  /** 存在必填缺失的条目数 */
  incompleteCount: number;
  /** 缺失的必填项总数（一条可能缺多项） */
  missingFieldCount: number;
  firstConflict: DraftLocation | null;
  firstIncomplete: DraftLocation | null;
}

function countBy(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** 实时评估每条待建档品种（list 与 drafts 同序）；整批一起算，才能识别清单内互相重复的品规 */
export function analyzeDrafts(drafts: readonly DraftItem[], existing: ExistingIndexes): { list: DraftAnalysis[]; summary: DraftSummary } {
  const skuCounts = countBy(drafts.map((draft) => varietySkuKey(draft.form)));
  const approvalCounts = countBy(drafts.map((draft) => normKeyPart(draft.form.approvalNo)));
  const list: DraftAnalysis[] = [];
  const summary: DraftSummary = {
    readyCount: 0, conflictCount: 0, incompleteCount: 0, missingFieldCount: 0, firstConflict: null, firstIncomplete: null,
  };

  for (const draft of drafts) {
    const missing = missingVarietyFields(draft.form);
    const skuKey = varietySkuKey(draft.form);
    const approvalNo = normKeyPart(draft.form.approvalNo);
    const fieldErrors: Partial<Record<VarietyFieldKey, string>> = {};
    let conflict: DraftConflict | null = null;
    if (skuKey && existing.skuKeys.has(skuKey)) {
      conflict = 'system';
      fieldErrors.approvalNo = '该品规（同批准文号、规格、包装）在系统中已建档，不可重复创建';
    } else if (skuKey && (skuCounts.get(skuKey) ?? 0) > 1) {
      conflict = 'draft';
      fieldErrors.approvalNo = '待建档清单中已存在相同品规（同批准文号、规格、包装），请核对去重';
    }

    let statusTone: Tone = 'success';
    let statusText = '信息完整';
    let firstIssueKey: VarietyFieldKey | null = null;
    if (conflict) {
      statusTone = 'danger';
      statusText = conflict === 'system' ? '同品规已建档' : '清单内品规重复';
      firstIssueKey = 'approvalNo';
    } else if (missing.length === 1) {
      statusTone = 'warning';
      statusText = `待补齐：${missing[0].label}`;
      firstIssueKey = missing[0].key;
    } else if (missing.length > 1) {
      statusTone = 'warning';
      statusText = `待补齐 ${missing.length} 项必填`;
      firstIssueKey = missing[0].key;
    }

    const ready = !conflict && missing.length === 0;
    list.push({
      conflict, missing, fieldErrors, statusTone, statusText, firstIssueKey, ready,
      sameApprovalVariant: !conflict && Boolean(approvalNo && (existing.approvalNos.has(approvalNo) || (approvalCounts.get(approvalNo) ?? 0) > 1)),
    });

    if (ready) { summary.readyCount += 1; continue; }
    if (conflict) {
      summary.conflictCount += 1;
      if (!summary.firstConflict) summary.firstConflict = { draftId: draft.id, key: firstIssueKey };
    }
    if (missing.length > 0) {
      summary.incompleteCount += 1;
      summary.missingFieldCount += missing.length;
      if (!summary.firstIncomplete) summary.firstIncomplete = { draftId: draft.id, key: firstIssueKey };
    }
  }
  return { list, summary };
}

/* ───────────────────────── 药监局联查结果表 ───────────────────────── */

export type LookupRowState = 'available' | 'staged' | 'existing';

/** 联查结果行：已在系统的禁用并标注；已加入清单的回显「已加入」；其余可勾选 */
export function lookupRowState(record: NmpaDrugRecord, existing: ExistingIndexes, drafts: readonly DraftItem[]): { state: LookupRowState; hasOtherVariant: boolean } {
  const skuKey = varietySkuKey(record);
  if (skuKey && existing.skuKeys.has(skuKey)) return { state: 'existing', hasOtherVariant: false };
  const staged = drafts.some((draft) => draft.sourceId === record.id || (Boolean(skuKey) && varietySkuKey(draft.form) === skuKey));
  if (staged) return { state: 'staged', hasOtherVariant: false };
  const approvalNo = normKeyPart(record.approvalNo);
  return { state: 'available', hasOtherVariant: Boolean(approvalNo && existing.approvalNos.has(approvalNo)) };
}

/* ───────────────────────── 表格导入预检 ───────────────────────── */

export interface ImportRow { rowId: number; lineNo: number; form: VarietyForm; }

export interface ImportRowAnalysis extends ImportRow {
  conflict: boolean;
  missing: VarietyFieldDef[];
  statusTone: Tone;
  statusText: string;
}

export function analyzeImportRows(rows: readonly ImportRow[], existing: ExistingIndexes, drafts: readonly DraftItem[]): ImportRowAnalysis[] {
  const stagedSkuKeys = new Set(drafts.map((draft) => varietySkuKey(draft.form)).filter(Boolean));
  const fileSkuCounts = countBy(rows.map((row) => varietySkuKey(row.form)));
  const fileApprovalCounts = countBy(rows.map((row) => normKeyPart(row.form.approvalNo)));

  return rows.map((row) => {
    const skuKey = varietySkuKey(row.form);
    const approvalNo = normKeyPart(row.form.approvalNo);
    const missing = missingVarietyFields(row.form);
    let statusTone: Tone = 'success';
    let statusText = '可导入';
    let conflict = false;

    if (skuKey && existing.skuKeys.has(skuKey)) { conflict = true; statusTone = 'danger'; statusText = '同品规已建档'; }
    else if (skuKey && stagedSkuKeys.has(skuKey)) { conflict = true; statusTone = 'danger'; statusText = '清单中已存在'; }
    else if (skuKey && (fileSkuCounts.get(skuKey) ?? 0) > 1) { conflict = true; statusTone = 'danger'; statusText = '文件内品规重复'; }
    else if (missing.length === 1) { statusTone = 'warning'; statusText = `缺${missing[0].label}（导入后可补）`; }
    else if (missing.length > 1) { statusTone = 'warning'; statusText = `缺 ${missing.length} 项必填（导入后可补）`; }
    else if (approvalNo && (existing.approvalNos.has(approvalNo) || (fileApprovalCounts.get(approvalNo) ?? 0) > 1)) {
      statusTone = 'brand';
      statusText = '同文号新品规 · 可导入';
    }
    return { ...row, conflict, missing, statusTone, statusText };
  });
}

/* ───────────────────────── 提交校验与载荷 ───────────────────────── */

export interface VarietyFormError { key: VarietyFieldKey; message: string; }

/** 提交前校验：必填缺失 → 同品规已建档 → 清单内重复（pendingSkuKeys 为本批已通过校验的品规） */
export function validateVarietyForm(form: VarietyForm, existingSkuKeys: ReadonlySet<string>, pendingSkuKeys?: ReadonlySet<string>): VarietyFormError | null {
  const [missing] = missingVarietyFields(form);
  if (missing) return { key: missing.key, message: `请填写${missing.label}` };
  const skuKey = varietySkuKey(form);
  if (skuKey && existingSkuKeys.has(skuKey)) return { key: 'approvalNo', message: '该品规（同批准文号、规格、包装）已建档，请查看现有品种档案' };
  if (skuKey && pendingSkuKeys?.has(skuKey)) return { key: 'approvalNo', message: '待建档清单中存在相同品规（同批准文号、规格、包装），请核对去重' };
  return null;
}

/** 现有主数据模型要求商品名非空：缺省时以通用名作展示名；持有人固定写入当前登录药厂 */
export function buildVarietyPayload(form: VarietyForm, holder: string): VarietyForm {
  const genericName = form.genericName.trim();
  return {
    ...form,
    genericName,
    approvalNo: form.approvalNo.trim(),
    tradeName: form.tradeName.trim() || genericName,
    dosageForm: form.dosageForm.trim(),
    spec: form.spec.trim(),
    package: form.package.trim(),
    manufacturer: form.manufacturer.trim(),
    holder,
  };
}

/* ───────────────────────── 表格导入：模板 / 解析 / 示例包 ───────────────────────── */

export const IMPORT_TEMPLATE_HEADERS: readonly string[] = ['批准文号*', '通用名*', '商品名', '剂型*', '规格*', '包装*', '生产企业'];
export const IMPORT_TEMPLATE_FILE_NAME = '品种建档导入模板.csv';
/** 导入表前 6 列（批准文号、通用名、商品名、剂型、规格、包装）；生产企业示例里不写死，随当前登录药厂 */
type ImportRowValues = readonly [string, string, string, string, string, string];

function csvLine(cols: readonly string[]): string {
  return cols.map((col) => `"${String(col).replace(/"/g, '""')}"`).join(',');
}

function importRow([approvalNo, genericName, tradeName, dosageForm, spec, pkg]: ImportRowValues, holder: string): VarietyForm {
  return {
    ...emptyVarietyForm(),
    approvalNo: approvalNo.trim(), genericName: genericName.trim(), tradeName: tradeName.trim(),
    dosageForm: dosageForm.trim(), spec: spec.trim(), package: pkg.trim(), manufacturer: holder,
  };
}

/** UTF-8 BOM 的 CSV 模板：Excel 直接打开不乱码，含 2 行示例 */
export function buildImportTemplateCsv(holder: string): string {
  const samples: ImportRowValues[] = [
    ['国药准字H20193312', '沙库巴曲缬沙坦钠片', '诺欣妥', '片剂', '100mg', '14片/盒'],
    ['国药准字H20203108', '艾司奥美拉唑镁肠溶片', '耐信', '肠溶片', '20mg', '7片/板×2板/盒'],
  ];
  return '\uFEFF' + [csvLine(IMPORT_TEMPLATE_HEADERS), ...samples.map((values) => csvLine([...values, holder]))].join('\r\n');
}

export function triggerCsvDownload(fileName: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const IMPORT_HEADER_KEYS: Record<string, VarietyFieldKey> = {
  批准文号: 'approvalNo', 药品批准文号: 'approvalNo',
  通用名: 'genericName', 药品通用名: 'genericName',
  商品名: 'tradeName',
  剂型: 'dosageForm',
  规格: 'spec',
  包装: 'package',
  生产企业: 'manufacturer',
};

/** 表头归一：去掉空白、星号与「（必填）」后按标准列名匹配，匹配不上返回 null */
function importHeaderKey(label: string): VarietyFieldKey | null {
  const normalized = label.replace(/\s+/g, '').replace(/[*＊]/g, '').replace(/[（(]必填[)）]/g, '');
  return IMPORT_HEADER_KEYS[normalized] ?? null;
}

/**
 * 解析 CSV / TSV 文本（支持引号包裹、"" 转义、引号内换行，自动识别逗号或制表符）。
 * 首行须是标准表头，否则返回空数组；lineNo 为文件中的真实行号。
 */
export function parseDelimitedText(text: string): ImportRow[] {
  const source = text.replace(/^\uFEFF/, '');
  const firstBreak = source.search(/\r?\n/);
  const firstLine = firstBreak === -1 ? source : source.slice(0, firstBreak);
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const matrix: string[][] = [];
  const lineNos: number[] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let lineNo = 1;
  let rowStartLine = 1;

  // 单元格落格：去掉首尾空白，并把引号内的换行（Excel 多行文本）规范为空格，避免把换行符带进品种字段
  const pushCell = () => {
    row.push(cell.replace(/\s*[\r\n]+\s*/g, ' ').trim());
    cell = '';
  };
  const endRow = () => {
    pushCell();
    if (row.some((value) => value !== '')) { matrix.push(row); lineNos.push(rowStartLine); }
    row = [];
  };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') inQuotes = false;
      else { cell += char; if (char === '\n') lineNo += 1; }
    } else if (char === '"') inQuotes = true;
    else if (char === delimiter) pushCell();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      endRow();
      lineNo += 1;
      rowStartLine = lineNo;
    } else cell += char;
  }
  if (cell !== '' || row.length > 0) endRow();

  if (matrix.length < 2) return [];
  const headerKeys = matrix[0].map(importHeaderKey);
  if (!headerKeys.some(Boolean)) return [];

  return matrix.slice(1).map((cols, index) => {
    const form = emptyVarietyForm();
    headerKeys.forEach((key, colIndex) => { if (key) form[key] = String(cols[colIndex] ?? '').trim(); });
    return { rowId: index + 1, lineNo: lineNos[index + 1], form };
  });
}

export type ImportPresetId = 'mixed' | 'clean';

/** 内置演示示例包（免准备本地文件）；生产企业随当前登录药厂写入 */
export function buildImportPreset(id: ImportPresetId, holder: string): { fileName: string; rows: ImportRow[] } {
  const presets: Record<ImportPresetId, { fileName: string; values: ImportRowValues[] }> = {
    // 标准示例包：信息完整 / 缺包装（导入后补）/ 与系统已建档的 V-001 同品规（走真实判重）
    mixed: {
      fileName: `${holder}_2026新增经营品种清单.csv`,
      values: [
        ['国药准字H20193312', '沙库巴曲缬沙坦钠片', '诺欣妥', '片剂', '100mg', '14片/盒'],
        ['国药准字H20203108', '艾司奥美拉唑镁肠溶片', '耐信', '肠溶片', '20mg', ''],
        ['国药准字H20051408', '阿托伐他汀钙片', '力普妥', '片剂', '20mg', '7片/板×2板/盒'],
      ],
    },
    clean: {
      fileName: `${holder}_合规品种批量建档.csv`,
      values: [
        ['国药准字H20213015', '阿哌沙班片', '艾乐妥', '片剂', '2.5mg', '10片/板×2板/盒'],
        ['国药准字H20223190', '恩格列净片', '欧唐静', '片剂', '10mg', '10片/盒'],
        ['国药准字H20183402', '富马酸伏诺拉生片', '沃克', '片剂', '20mg', '7片/盒'],
      ],
    },
  };
  const preset = presets[id];
  return { fileName: preset.fileName, rows: preset.values.map((values, index) => ({ rowId: index + 1, lineNo: index + 2, form: importRow(values, holder) })) };
}
