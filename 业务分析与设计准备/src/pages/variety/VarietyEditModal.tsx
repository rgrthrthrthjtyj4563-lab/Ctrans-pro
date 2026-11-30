import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Loader2, RefreshCw, Search } from 'lucide-react';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { queryNmpaDrugs, type NmpaDrugRecord } from '../../data/nmpaDrugRegistry';
import type { Variety } from '../../types';
import { VmModal } from './varietyParts';
import { VARIETY_FIELDS, buildExistingIndexes, buildVarietyPayload, validateVarietyForm, type VarietyFieldKey, type VarietyForm } from './varietyRules';

type NmpaQueryStatus = 'idle' | 'querying' | 'empty' | 'single' | 'multi' | 'applied';
type ReviewRow = { key: VarietyFieldKey; label: string; current: string; next: string };

/** 编辑态差异对比的字段（批准文号受「另一实际品种」保护，不参与差异采用） */
const DIFF_FIELDS = VARIETY_FIELDS.filter(({ key }) => key !== 'approvalNo');

interface Props {
  editing: Variety;
  varieties: Variety[];
  pharmaName: string;
  onClose: () => void;
  onSubmit: (form: Omit<Variety, 'id'>) => { ok: boolean; message?: string };
  /** 联查到的记录批准文号与当前品种不同：按「另一实际品种」跳转新建并预填 */
  onCreateFromRecord: (record: NmpaDrugRecord) => void;
}

/**
 * 编辑品种弹窗（居中）。
 * 药监局核对链路：联查 → 单条直接核对 / 多条单选 → 字段差异逐项或全部采用 → 批准文号不同则跳转新建预填。
 */
export function VarietyEditModal({ editing, varieties, pharmaName, onClose, onSubmit, onCreateFromRecord }: Props) {
  const [form, setForm] = useState<VarietyForm>(() => ({ ...editing }));
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [queryStatus, setQueryStatus] = useState<NmpaQueryStatus>('idle');
  const [queryResults, setQueryResults] = useState<NmpaDrugRecord[]>([]);
  const [pickedRecord, setPickedRecord] = useState<NmpaDrugRecord | null>(null);
  const [adoptedKeys, setAdoptedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [reviewRecord, setReviewRecord] = useState<NmpaDrugRecord | null>(null);
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [missingNotice, setMissingNotice] = useState(false);
  const [pendingNotice, setPendingNotice] = useState(false);
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);
  const querySeqRef = useRef(0);
  useEffect(() => () => { querySeqRef.current += 1; }, []);

  function set<K extends keyof VarietyForm>(key: K, value: VarietyForm[K]) { setForm((previous) => ({ ...previous, [key]: value })); }
  function patchForm(patch: Partial<VarietyForm>) { setForm((previous) => ({ ...previous, ...patch })); }

  function runQuery() {
    const query = { approvalNo: form.approvalNo.trim(), genericName: form.genericName.trim() };
    if (!query.approvalNo && !query.genericName) return;
    const seq = ++querySeqRef.current;
    setQueryStatus('querying'); setPickedRecord(null); setReviewRecord(null); setReviewRows([]);
    queryNmpaDrugs(query).then((records) => {
      if (seq !== querySeqRef.current) return;
      setQueryResults(records);
      setQueryStatus(records.length === 0 ? 'empty' : records.length === 1 ? 'single' : 'multi');
      setPendingNotice(false);
    });
  }

  function startEditQuery() {
    if (!form.approvalNo.trim() && !form.genericName.trim()) { setMissingNotice(true); return; }
    setMissingNotice(false); runQuery();
  }

  function restartQuery() {
    setQueryStatus('idle'); setQueryResults([]); setPickedRecord(null); setReviewRecord(null); setReviewRows([]);
    runQuery();
  }

  /** 选中记录：批准文号不同进保护分支；相同进差异采用面板（无差异直接收起） */
  function chooseForReview(record: NmpaDrugRecord) {
    setPickedRecord(null); setAdoptedKeys(new Set());
    if (record.approvalNo.trim() !== form.approvalNo.trim()) { setReviewRecord(record); setReviewRows([]); return; }
    const rows = DIFF_FIELDS
      .filter(({ key }) => String(form[key] ?? '').trim() !== record[key].trim())
      .map(({ key, label }) => ({ key, label, current: String(form[key] ?? '').trim(), next: record[key].trim() }));
    if (rows.length === 0) { setReviewRecord(null); setReviewRows([]); setQueryStatus('applied'); return; }
    setReviewRecord(record); setReviewRows(rows);
  }

  function adoptRow(key: VarietyFieldKey) {
    const row = reviewRows.find((item) => item.key === key);
    if (!row) return;
    patchForm({ [key]: row.next });
    setAdoptedKeys((previous) => new Set(previous).add(key));
  }

  function adoptAllRows() {
    const patch: Partial<VarietyForm> = {}; const next = new Set(adoptedKeys);
    for (const row of reviewRows) { patch[row.key] = row.next; next.add(row.key); }
    patchForm(patch); setAdoptedKeys(next); setConfirmAllOpen(false);
  }

  function finishReview() {
    setReviewRecord(null); setReviewRows([]); setQueryStatus('applied');
  }

  /** 已核对后：被采用的字段标「药监局带入」，仍为空的标「需补充」 */
  function fieldMark(key: VarietyFieldKey): 'brought' | 'missing' | undefined {
    if (queryStatus !== 'applied') return undefined;
    if (adoptedKeys.has(key)) return 'brought';
    if (!String(form[key] ?? '').trim()) return 'missing';
    return undefined;
  }

  function submit() {
    if (queryStatus === 'querying' && !pendingNotice) { setPendingNotice(true); return; }
    setPendingNotice(false);
    const existingSkuKeys = buildExistingIndexes(varieties, editing.id).skuKeys;
    const issue = validateVarietyForm(form, existingSkuKeys);
    if (issue) { setError(issue.message); return; }
    // 商品名缺省时以通用名作展示名；持有人=当前登录药厂；最小制剂单位沿用原值（界面不再采集）
    const result = onSubmit({ ...buildVarietyPayload(form, pharmaName), unit: editing.unit });
    if (!result.ok) setError(result.message ?? '保存失败');
  }

  const reviewMismatch = reviewRecord !== null && reviewRecord.approvalNo.trim() !== form.approvalNo.trim();
  const singleRecord = queryResults.length === 1 ? queryResults[0] : null;
  return <>
    <VmModal title="编辑品种" onClose={onClose} escDisabled={confirmAllOpen}
      footer={<>
        <Button variant="outline" onClick={onClose}>取消</Button>
        <Button variant="primary" onClick={submit}>保存修改</Button>
      </>}
    >
      {pendingNotice && <div role="status" className="vm-notice vm-notice-pending">药监局信息仍在查询中。可继续等待，或按当前填写内容保存。</div>}
      {error && <div role="alert" className="vm-notice vm-notice-error">{error}</div>}

      {queryStatus !== 'idle' && <section className="vm-nmpa" aria-label="药监局药品信息联查">
        <div className="vm-nmpa-bar"><span className="vm-nmpa-bar-text">当前药厂：<strong>{pharmaName}</strong></span></div>
        {queryStatus === 'querying' && <div className="vm-nmpa-loading"><Loader2 size={14} className="vm-spin" aria-hidden="true" />正在查询药监局药品信息，请稍候…</div>}
        {queryStatus === 'empty' && <div className="vm-nmpa-empty">
          <span>未查到相关药品记录。您可以检查批准文号或通用名后重新查询，或继续手工填写品种信息。</span>
          <Button size="sm" variant="outline" onClick={restartQuery}>重新查询</Button>
        </div>}
        {(queryStatus === 'single' || queryStatus === 'multi') && !reviewRecord && <>
          <div className="vm-nmpa-title" id="vm-nmpa-pick-title">{queryStatus === 'single' ? '查到 1 条药监局药品记录' : `查到 ${queryResults.length} 条药监局药品记录，请选择一条核对`}</div>
          {queryStatus === 'single' && singleRecord && <NmpaRecordCard record={singleRecord} footer={<Button size="sm" variant="primary" onClick={() => chooseForReview(singleRecord)}>确认核对</Button>} />}
          {queryStatus === 'multi' && <>
            <div className="vm-nmpa-list" role="radiogroup" aria-labelledby="vm-nmpa-pick-title">
              {queryResults.map((record) => <label key={record.id} className="vm-nmpa-row">
                <input type="radio" className="vm-nmpa-radio" name="vm-nmpa-pick" value={record.id} checked={pickedRecord?.id === record.id} onChange={() => setPickedRecord(record)} />
                <span className="vm-nmpa-row-body">
                  <span className="vm-nmpa-row-line">
                    <span className="vm-nmpa-row-trade">{record.tradeName || '—'}</span>
                    <span className="vm-nmpa-row-generic">{record.genericName || '—'}</span>
                    <span className="vm-mono vm-nmpa-row-no">{record.approvalNo || '—'}</span>
                  </span>
                  <span className="vm-nmpa-row-line vm-nmpa-row-attrs">
                    <span><span className="vm-nmpa-row-k">剂型</span>{record.dosageForm || '—'}</span>
                    <span><span className="vm-nmpa-row-k">规格</span>{record.spec || '—'}</span>
                    <span><span className="vm-nmpa-row-k">包装</span>{record.package || '—'}</span>
                    <span><span className="vm-nmpa-row-k">生产企业</span>{record.manufacturer || '—'}</span>
                  </span>
                </span>
              </label>)}
            </div>
            <div className="vm-nmpa-multi-footer">
              <span className="vm-pick-hint" role="status">已选 {pickedRecord ? 1 : 0} 条</span>
              <Button size="sm" variant="primary" disabled={!pickedRecord} onClick={() => pickedRecord && chooseForReview(pickedRecord)}>核对所选信息</Button>
            </div>
          </>}
        </>}
        {reviewRecord && !reviewMismatch && <div className="vm-review">
          <div className="vm-review-title">确认更新</div>
          <p className="vm-review-desc">以下信息与药监局查询结果不同，请选择是否采用查询值。</p>
          <table className="vm-review-table">
            <thead><tr>{['字段', '当前品种信息', '药监局查询信息', '操作'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{reviewRows.map((row) => <tr key={row.key}>
              <td>{row.label}</td>
              <td className="vm-review-current">{row.current || '—'}</td>
              <td className="vm-review-next">{row.next || '—'}</td>
              <td>{adoptedKeys.has(row.key)
                ? <span className="vm-review-adopted">已采用</span>
                : <button type="button" className="vm-link" onClick={() => adoptRow(row.key)}>采用查询值</button>}</td>
            </tr>)}</tbody>
          </table>
          <div className="vm-review-actions">
            <Button size="sm" variant="outline" onClick={() => setConfirmAllOpen(true)}>全部采用查询值</Button>
            <Button size="sm" variant="primary" onClick={finishReview}>完成</Button>
          </div>
        </div>}
        {reviewRecord && reviewMismatch && <div className="vm-nmpa-mismatch" role="alert">
          <AlertTriangle size={18} className="vm-nmpa-mismatch-icon" aria-hidden="true" />
          <div className="vm-nmpa-mismatch-body">
            <div className="vm-nmpa-mismatch-title">所选记录的批准文号与当前品种不同</div>
            <p className="vm-nmpa-mismatch-desc">可能是另一项实际品种。请新建品种档案，或重新选择查询记录。当前品种：<span className="vm-mono">{form.approvalNo || '—'}</span>　·　所选记录：<span className="vm-mono">{reviewRecord.approvalNo}</span></p>
            <div className="vm-nmpa-mismatch-actions">
              <Button size="sm" variant="primary" onClick={() => onCreateFromRecord(reviewRecord)}>新建品种</Button>
              <Button size="sm" variant="outline" onClick={() => { setReviewRecord(null); setReviewRows([]); }}>返回选择</Button>
            </div>
          </div>
        </div>}
        {queryStatus === 'applied' && <div className="vm-nmpa-applied">
          <CheckCircle2 size={16} style={{ flex: '0 0 auto' }} aria-hidden="true" />
          <span style={{ flex: 1 }}>已核对药监局药品信息。您可以补充或修改后再保存。</span>
          <Button size="sm" variant="ghost" icon={<RefreshCw size={13} />} onClick={restartQuery}>重新查询</Button>
        </div>}
      </section>}

      <section>
        <div className="vm-section-head">
          <h3 className="vm-section-title">基础识别信息</h3>
          <Button size="sm" variant="outline" icon={<Search size={13} />} onClick={startEditQuery}>联查药监局信息</Button>
        </div>
        {missingNotice && <div role="alert" className="vm-notice vm-notice-missing">
          <span style={{ flex: 1 }}>请先填写批准文号或通用名，再查询药监局药品信息。</span>
          <button type="button" className="vm-notice-dismiss" onClick={() => setMissingNotice(false)}>知道了</button>
        </div>}
        <div className="vm-form-grid vm-cols-2">
          {VARIETY_FIELDS.map((field) => <FormField key={field.key} label={field.label} required={field.required} mark={fieldMark(field.key)}>
            <input className="vm-input" data-form-key={field.key} value={String(form[field.key] ?? '')} aria-required={field.required || undefined} placeholder={field.placeholder} onChange={(event) => set(field.key, event.target.value)} />
          </FormField>)}
        </div>
        <p className="vm-holder-note">药品上市许可持有人默认为当前登录药厂（{pharmaName}），保存时自动写入，无需填写。</p>
      </section>

      <section style={{ marginTop: 22 }}>
        <button type="button" className="vm-icon-btn vm-fold-trigger" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          <ChevronRight size={15} className={`vm-fold-icon${expanded ? ' vm-is-open' : ''}`} aria-hidden="true" />补充信息（可折叠）
        </button>
        {expanded && <div className="vm-form-grid vm-cols-2" style={{ marginTop: 14 }}>
          <FormField label="适用科室"><input className="vm-input" value={form.applicableDept} placeholder="如：心内科" onChange={(event) => set('applicableDept', event.target.value)} /></FormField>
          <FormField label="有效期 / 停用说明"><input type="date" className="vm-input" value={form.validUntil} onChange={(event) => set('validUntil', event.target.value)} /></FormField>
        </div>}
      </section>
    </VmModal>
    <ConfirmDialog open={confirmAllOpen} variant="warning" title="全部采用查询值" description={`确认后将把 ${reviewRows.length} 个差异字段（${reviewRows.map((row) => row.label).join('、')}）全部更新为药监局查询值。`} confirmLabel="确认采用" onConfirm={adoptAllRows} onCancel={() => setConfirmAllOpen(false)} />
  </>;
}

function FormField({ label, required, mark, children }: { label: string; required?: boolean; mark?: 'brought' | 'missing'; children: ReactNode }) {
  return <label className="vm-label">
    <span className="vm-label-text">
      <span>{label}{required ? <span className="vm-req" aria-hidden="true">*</span> : <span className="vm-hint">（选填）</span>}</span>
      {mark === 'brought' && <span className="vm-mark-brought">药监局带入</span>}
      {mark === 'missing' && <span className="vm-mark-missing">需补充</span>}
    </span>
    {children}
  </label>;
}

function NmpaRecordCard({ record, footer }: { record: NmpaDrugRecord; footer: ReactNode }) {
  return <div className="vm-nmpa-card">
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 16px' }}>
      <NmpaField label="商品名" value={record.tradeName} strong />
      <NmpaField label="通用名" value={record.genericName} />
      <NmpaField label="批准文号" value={record.approvalNo} mono />
      <NmpaField label="剂型" value={record.dosageForm} />
      <NmpaField label="规格" value={record.spec} />
      <NmpaField label="包装" value={record.package} />
      <NmpaField label="上市许可持有人 / 生产企业" value={`${record.holder} · ${record.manufacturer}`} full />
    </div>
    <div className="vm-nmpa-card-footer">{footer}</div>
  </div>;
}

function NmpaField({ label, value, strong, mono, full }: { label: string; value: string; strong?: boolean; mono?: boolean; full?: boolean }) {
  return <div className={full ? 'vm-field-full' : undefined}>
    <div style={{ color: 'var(--color-text-3)', fontSize: 'var(--fs-11)' }}>{label}</div>
    <div style={{ marginTop: 1, color: 'var(--color-text-1)', fontSize: 'var(--fs-12)', fontWeight: strong ? 650 : 450, fontFamily: mono ? 'var(--font-mono)' : undefined }}>{value || '—'}</div>
  </div>;
}
