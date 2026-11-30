import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, FilePlus2, Info, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Tag } from '../../components/StatusTag';
import type { MutationResult } from '../../context/TaskDataContext';
import type { Variety } from '../../types';
import { VarietyImportModal } from './VarietyImportModal';
import { type AddToast } from './varietyParts';
import {
  VARIETY_FIELDS, analyzeDrafts, buildExistingIndexes, buildVarietyPayload, emptyVarietyForm,
  validateVarietyForm, varietySkuKey,
  type DraftAnalysis, type DraftItem, type DraftSource, type ExistingIndexes, type ImportRowAnalysis, type VarietyFieldKey, type VarietyForm,
} from './varietyRules';

interface Props {
  pharmaName: string;
  varieties: Variety[];
  /** 列表页「批量导入」入口：进入后直接打开表格导入弹窗 */
  autoOpenImport?: boolean;
  addToast: AddToast;
  onCancel: () => void;
  onSubmit: (inputs: Array<Omit<Variety, 'id'>>) => MutationResult<Variety[]>;
  onCreated: (rows: Variety[]) => void;
}

const DRAFT_SOURCE_LABEL: Record<DraftSource, string> = { import: '表格导入', manual: '手工录入' };

interface DraftSeed { source: DraftSource; form: VarietyForm; expanded: boolean; }
/** 清单定位请求：focusField=false 时只滚动进视野（不展开、不聚焦）；token 保证重复定位同一处也会重跑 */
interface FocusTarget { draftId: number; key: VarietyFieldKey | null; token: number; focusField: boolean; }

function makeDraft(seed: DraftSeed, id: number): DraftItem {
  return { id, source: seed.source, expanded: seed.expanded, form: seed.form };
}

/** 「新建品种档案」全页工作台：新增 / 表格导入 → 待建档品种清单 → 提交建档 */
export function VarietyCreatePage({ pharmaName, varieties, autoOpenImport = false, addToast, onCancel, onSubmit, onCreated }: Props) {
  const existing = useMemo<ExistingIndexes>(() => buildExistingIndexes(varieties), [varieties]);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirmKind, setConfirmKind] = useState<'leave' | 'clear' | null>(null);
  const [importOpen, setImportOpen] = useState(autoOpenImport);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);

  const draftSeqRef = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { list: analysisList, summary } = useMemo(() => analyzeDrafts(drafts, existing), [drafts, existing]);

  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);

  // 定位某条清单：此时卡片已按最新状态渲染完成，直接滚动，需要时再聚焦字段
  useEffect(() => {
    if (!focusTarget) return;
    const card = rootRef.current?.querySelector<HTMLElement>(`[data-draft-id="${focusTarget.draftId}"]`);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!focusTarget.focusField) return;
    const field = focusTarget.key
      ? card.querySelector<HTMLElement>(`[data-form-key="${focusTarget.key}"]`)
      : card.querySelector<HTMLElement>('[data-form-key]');
    field?.focus({ preventScroll: true });
  }, [focusTarget]);

  /** 展开并滚动到某条清单，聚焦到指定字段 */
  function focusDraft(draftId: number, key: VarietyFieldKey | null = null) {
    setDrafts((previous) => (previous.some((draft) => draft.id === draftId && !draft.expanded)
      ? previous.map((draft) => (draft.id === draftId ? { ...draft, expanded: true } : draft))
      : previous));
    setFocusTarget((previous) => ({ draftId, key, token: (previous?.token ?? 0) + 1, focusField: true }));
  }

  function appendDrafts(seeds: DraftSeed[]): DraftItem[] {
    const added = seeds.map((seed) => makeDraft(seed, ++draftSeqRef.current));
    setDrafts((previous) => [...previous, ...added]);
    if (saveError) setSaveError('');
    return added;
  }

  /** 仅把某条清单滚动进视野（不展开、不聚焦），用于导入后定位到第一条 */
  function scrollToDraft(draftId: number) {
    setFocusTarget((previous) => ({ draftId, key: null, token: (previous?.token ?? 0) + 1, focusField: false }));
  }

  function addManual(form: Partial<VarietyForm> = {}, focusKey: VarietyFieldKey = 'approvalNo') {
    const [draft] = appendDrafts([{ source: 'manual', form: { ...emptyVarietyForm(), ...form }, expanded: true }]);
    focusDraft(draft.id, focusKey);
  }

  function updateDraftForm(draftId: number, key: VarietyFieldKey, value: string) {
    setDrafts((previous) => previous.map((draft) => (draft.id === draftId ? { ...draft, form: { ...draft.form, [key]: value } } : draft)));
    if (saveError) setSaveError('');
  }

  function removeDraft(draftId: number) {
    setDrafts((previous) => previous.filter((draft) => draft.id !== draftId));
    setSaveError('');
  }

  function toggleAllDrafts() {
    const shouldExpand = !drafts.some((draft) => draft.expanded);
    setDrafts((previous) => previous.map((draft) => (draft.expanded === shouldExpand ? draft : { ...draft, expanded: shouldExpand })));
  }

  /** 表格导入确认：完整的默认收起，待补齐 / 冲突的自动展开并聚焦首个待补字段 */
  function handleImportConfirm(picked: ImportRowAnalysis[], skippedConflicts: number) {
    const needsAttention = (row: ImportRowAnalysis) => row.conflict || row.missing.length > 0;
    const added = picked.map((row) => makeDraft(
      { source: 'import', form: row.form, expanded: needsAttention(row) || picked.length === 1 }, ++draftSeqRef.current,
    ));
    setDrafts((previous) => [...previous, ...added]);
    setImportOpen(false); setSaveError('');
    const firstIssueIndex = picked.findIndex(needsAttention);
    const firstIssue = firstIssueIndex >= 0 ? picked[firstIssueIndex] : null;
    const description = [
      skippedConflicts > 0 ? `已自动跳过 ${skippedConflicts} 条重复品规记录` : '',
      firstIssue ? '待补齐条目已为您展开，请补充后提交' : '所有导入条目信息完整，可直接提交建档',
    ].filter(Boolean).join('；');
    addToast({ type: 'success', title: `已导入 ${picked.length} 条品种至待建档清单`, description });
    if (firstIssue) focusDraft(added[firstIssueIndex].id, firstIssue.conflict ? 'approvalNo' : firstIssue.missing[0]?.key ?? 'package');
    else if (added.length > 0) scrollToDraft(added[0].id);
  }

  function submit() {
    if (drafts.length === 0) return;
    setSubmittedOnce(true); setSaveError('');
    const pendingSkuKeys = new Set<string>();
    const inputs: Array<Omit<Variety, 'id'>> = [];
    for (const [index, draft] of drafts.entries()) {
      const issue = validateVarietyForm(draft.form, existing.skuKeys, pendingSkuKeys);
      if (issue) {
        const label = draft.form.genericName.trim() || `第 ${index + 1} 条待建档品种`;
        setSaveError(`无法提交：${label} — ${issue.message}。已为您定位到对应字段。`);
        focusDraft(draft.id, issue.key);
        return;
      }
      // UI 不再采集「最小制剂单位」，按空串写入以兼容现有 Variety 类型
      const payload = buildVarietyPayload(draft.form, pharmaName);
      const skuKey = varietySkuKey(payload);
      if (skuKey) pendingSkuKeys.add(skuKey);
      inputs.push({ ...payload, unit: '' });
    }
    const result = onSubmit(inputs);
    if (!result.ok) { setSaveError(result.error ?? '保存失败，请稍后重试'); return; }
    onCreated(result.data ?? []);
  }

  // ── 吸底栏与区块头部汇总 ──
  const count = drafts.length;
  const { readyCount, conflictCount, incompleteCount, missingFieldCount, firstConflict, firstIncomplete } = summary;
  const allReady = count > 0 && readyCount === count;
  const summaryText = count === 0 ? '尚未添加待建档品种' : `本次拟建档 ${count} 个品规`;
  const summarySub = count === 0
    ? '可通过「新增品种」逐条录入，或表格导入'
    : allReady
      ? '所有必填项已完善，可以提交'
      : [missingFieldCount > 0 ? `${missingFieldCount} 个待补齐必填项` : '', conflictCount > 0 ? `${conflictCount} 个重复品规需处理` : ''].filter(Boolean).join('，');
  const summaryTone = allReady ? 'var(--color-success-fg)' : conflictCount > 0 ? 'var(--color-danger-fg)' : 'var(--color-warning-fg)';
  // 有冲突先定位重复品规，否则定位首个缺必填的条目
  const locateTarget = conflictCount > 0 ? firstConflict : incompleteCount > 0 ? firstIncomplete : null;
  const locateLabel = conflictCount > 0 ? '定位重复品规' : '定位首个待补项';
  const headerBadge = count === 0
    ? { color: 'default' as const, label: '共 0 项' }
    : allReady
      ? { color: 'success' as const, label: `共 ${count} 项 · 全部完整` }
      : conflictCount > 0
        ? { color: 'danger' as const, label: `共 ${count} 项 · ${conflictCount} 项品规重复` }
        : { color: 'warning' as const, label: `共 ${count} 项 · ${incompleteCount} 项待补全` };

  function requestLeave() {
    if (drafts.length > 0) { setConfirmKind('leave'); return; }
    onCancel();
  }

  return <div ref={rootRef} className="vm-create">
    <header className="vm-create-header">
      <div className="vm-container">
        <div className="vm-create-header-inner">
          <div>
            <nav className="vm-crumb" aria-label="面包屑导航">
              <button type="button" className="vm-crumb-back" onClick={requestLeave}><ChevronLeft size={14} aria-hidden="true" />品种管理</button>
              <span aria-hidden="true">/</span>
              <span className="vm-crumb-current">新建品种档案</span>
            </nav>
            <h1 className="vm-create-title" ref={titleRef} tabIndex={-1}>新建品种档案</h1>
            <p className="vm-create-desc">支持 Excel/CSV 表格导入或逐条手工录入，统一在下方待建档清单核对补全后提交建档。</p>
          </div>
          <div className="vm-holder-chip" title="保存建档时自动写入当前登录药厂作为药品上市许可持有人">
            <span className="vm-holder-chip-dot" aria-hidden="true" />
            <span>药品上市许可持有人：<strong>{pharmaName}</strong></span>
          </div>
        </div>
      </div>
    </header>

    <main className="vm-create-scroll">
      <div className="vm-container vm-create-flow">
        {/* 待建档品种清单 */}
        <section className="vm-step" aria-labelledby="vm-step-draft-title">
          <div className="vm-step-header">
            <div className="vm-step-title-group">
              <h2 className="vm-step-title" id="vm-step-draft-title">待建档品种清单</h2>
              <Tag color={headerBadge.color} label={headerBadge.label} />
            </div>
            <div className="vm-step-actions">
              {count >= 2 && <Button variant="ghost" size="sm" onClick={toggleAllDrafts}>{drafts.some((draft) => draft.expanded) ? '全部收起' : '全部展开'}</Button>}
              {count > 0 && <Button variant="ghost" size="sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setConfirmKind('clear')}>清空清单</Button>}
              <Button variant="outline" size="sm" icon={<Upload size={13} />} onClick={() => setImportOpen(true)}>表格导入</Button>
              <Button variant="soft" size="sm" className="vm-btn-subtle" icon={<Plus size={13} />} onClick={() => addManual()}>新增品种</Button>
            </div>
          </div>
          <div className="vm-step-body">
            {saveError && <div className="vm-notice vm-notice-error" role="alert">{saveError}</div>}
            {count === 0 ? <div className="vm-draft-empty">
              <div className="vm-draft-empty-icon" aria-hidden="true"><FilePlus2 size={20} /></div>
              <div className="vm-draft-empty-title">暂无待建档品种</div>
              <div className="vm-draft-empty-desc">可通过表格批量导入，或点击右上角「新增品种」逐条录入品种档案，核对补全后提交建档。</div>
            </div> : <>
              <div className="vm-draft-stack">
                {drafts.map((draft, index) => <DraftCard
                  key={draft.id} draft={draft} index={index} analysis={analysisList[index]} submittedOnce={submittedOnce}
                  onToggle={() => setDrafts((previous) => previous.map((item) => (item.id === draft.id ? { ...item, expanded: !item.expanded } : item)))}
                  onRemove={() => removeDraft(draft.id)} onChange={updateDraftForm}
                />)}
              </div>
              <div className="vm-draft-footer-note">
                <Info size={14} style={{ flex: '0 0 auto', color: 'var(--color-brand)' }} aria-hidden="true" />
                <span>按「批准文号 + 规格 + 包装」区分独立经营品规（同批准文号下不同规格或包装可分别建档）；「药品上市许可持有人」均自动写入当前药厂（<strong>{pharmaName}</strong>）。</span>
              </div>
            </>}
          </div>
        </section>
      </div>
    </main>

    {/* 底部吸底提交栏 */}
    <footer className="vm-submit-bar">
      <div className="vm-container">
        <div className="vm-submit-bar-inner">
          <div className="vm-submit-summary">
            <strong role="status">{summaryText}</strong>
            {summarySub && <span className="vm-submit-sub" style={{ color: summaryTone }}>{summarySub}</span>}
            {locateTarget && <button type="button" className="vm-link" onClick={() => focusDraft(locateTarget.draftId, locateTarget.key)}>{locateLabel}</button>}
          </div>
          <div className="vm-submit-actions">
            <Button variant="outline" size="lg" onClick={requestLeave}>取消返回</Button>
            <Button variant="primary" size="lg" disabled={count === 0} onClick={submit}>{count > 0 ? `提交建档（${count} 个品规）` : '提交建档'}</Button>
          </div>
        </div>
      </div>
    </footer>

    {importOpen && <VarietyImportModal pharmaName={pharmaName} existing={existing} drafts={drafts} onClose={() => setImportOpen(false)} onConfirm={handleImportConfirm} addToast={addToast} />}
    <ConfirmDialog
      open={confirmKind === 'leave'} variant="danger" title="放弃本次品种建档？"
      description={`当前清单中还有 ${count} 条未提交的品种档案，返回后已填写内容将被清空。`}
      confirmLabel="放弃并返回" cancelLabel="再看看" onConfirm={onCancel} onCancel={() => setConfirmKind(null)}
    />
    <ConfirmDialog
      open={confirmKind === 'clear'} variant="danger" title="清空待建档品种清单？"
      description={`将移除当前清单中的全部 ${count} 条品种记录，此操作不可撤销。`}
      confirmLabel="确认清空" cancelLabel="再看看" onConfirm={() => { setDrafts([]); setSubmittedOnce(false); setSaveError(''); setConfirmKind(null); }} onCancel={() => setConfirmKind(null)}
    />
  </div>;
}

interface DraftCardProps {
  draft: DraftItem; index: number; analysis: DraftAnalysis; submittedOnce: boolean;
  onToggle: () => void; onRemove: () => void; onChange: (draftId: number, key: VarietyFieldKey, value: string) => void;
}

/** 待建档品种卡片：折叠按钮与删除按钮平级；展开后为 7 字段 4 列表单 */
function DraftCard({ draft, index, analysis, submittedOnce, onToggle, onRemove, onChange }: DraftCardProps) {
  const form = draft.form;
  const titleText = form.genericName.trim() || '未填写通用名';
  const metaParts = [form.spec, form.package, form.dosageForm].map((value) => value.trim()).filter(Boolean);
  const approvalText = form.approvalNo.trim();
  const showErrorBorder = Boolean(analysis.fieldErrors.approvalNo) || (submittedOnce && !analysis.ready);
  return <article className={`vm-draft${draft.expanded ? ' vm-expanded' : ''}${showErrorBorder ? ' vm-has-error' : ''}`} data-draft-id={draft.id}>
    <div className="vm-draft-head">
      <button type="button" className="vm-draft-trigger" aria-expanded={draft.expanded} onClick={onToggle}>
        <span className="vm-draft-head-left">
          <span className="vm-draft-index">{String(index + 1).padStart(2, '0')}</span>
          <span className="vm-draft-title-block">
            <span className="vm-draft-title-line">
              <span className={`vm-draft-name${form.genericName.trim() ? '' : ' vm-is-placeholder'}`}>{titleText}</span>
              <span className={`vm-src-tag vm-src-${draft.source}`}>{DRAFT_SOURCE_LABEL[draft.source]}</span>
              {analysis.sameApprovalVariant && <span className="vm-src-tag vm-src-import" title="同批准文号下不同规格或包装将作为独立经营品规建档">同文号不同品规</span>}
            </span>
            <span className="vm-draft-meta">
              {approvalText ? <span className="vm-mono">{approvalText}</span> : <span>未填写批准文号</span>}
              {metaParts.length > 0 && <><span aria-hidden="true">·</span><span>{metaParts.join(' / ')}</span></>}
            </span>
          </span>
        </span>
        <Tag color={analysis.statusTone} label={analysis.statusText} />
        <span className="vm-draft-toggle" aria-hidden="true"><ChevronDown size={16} /></span>
      </button>
      <div className="vm-draft-head-right">
        <button type="button" className="vm-icon-btn" title="从清单移除" aria-label={`移除第 ${index + 1} 条待建档品种`} onClick={onRemove}><Trash2 size={15} /></button>
      </div>
    </div>
    {draft.expanded && <div className="vm-draft-body">
      <div className="vm-form-grid">
        {VARIETY_FIELDS.map((field) => {
          const value = String(form[field.key] ?? '');
          const isMissing = field.required && !value.trim();
          const errorMessage = analysis.fieldErrors[field.key] ?? (submittedOnce && isMissing ? `请填写${field.label}` : undefined);
          const showMissingStyle = draft.source === 'import' && isMissing && !errorMessage;
          return <label key={field.key} className="vm-label">
            <span className="vm-label-text">
              <span>{field.label}{field.required ? <span className="vm-req" aria-hidden="true">*</span> : <span className="vm-hint">（选填）</span>}</span>
              {showMissingStyle && <span className="vm-mark-missing">待补充</span>}
            </span>
            <input
              className={`vm-input${showMissingStyle ? ' vm-is-missing' : ''}`} data-form-key={field.key} value={value}
              aria-required={field.required || undefined} aria-invalid={errorMessage ? true : undefined}
              placeholder={field.placeholder} onChange={(event) => onChange(draft.id, field.key, event.target.value)}
            />
            {errorMessage && <div className="vm-field-error">{errorMessage}</div>}
          </label>;
        })}
      </div>
    </div>}
  </article>;
}
