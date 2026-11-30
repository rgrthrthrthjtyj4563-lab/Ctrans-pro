import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, FilePlus2, Info, Loader2, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Tag } from '../../components/StatusTag';
import type { MutationResult } from '../../context/TaskDataContext';
import { queryNmpaDrugs, type NmpaDrugRecord } from '../../data/nmpaDrugRegistry';
import type { Variety } from '../../types';
import { VarietyImportModal } from './VarietyImportModal';
import { type AddToast } from './varietyParts';
import {
  VARIETY_FIELDS, analyzeDrafts, buildExistingIndexes, buildVarietyPayload, emptyVarietyForm, lookupRowState, recordFormPatch,
  validateVarietyForm, varietySkuKey,
  type DraftAnalysis, type DraftItem, type DraftSource, type ExistingIndexes, type ImportRowAnalysis, type VarietyFieldKey, type VarietyForm,
} from './varietyRules';

interface Props {
  pharmaName: string;
  varieties: Variety[];
  /** 编辑弹窗里「批准文号不同 → 新建品种」带入的药监局记录 */
  prefillRecord?: NmpaDrugRecord | null;
  /** 列表页「批量导入」入口：进入后直接打开表格导入弹窗 */
  autoOpenImport?: boolean;
  addToast: AddToast;
  onCancel: () => void;
  onSubmit: (inputs: Array<Omit<Variety, 'id'>>) => MutationResult<Variety[]>;
  onCreated: (rows: Variety[]) => void;
}

const LOOKUP_EXAMPLES = ['阿托伐他汀钙片', '盐酸二甲双胍片', '依折麦布片'];
const DRAFT_SOURCE_LABEL: Record<DraftSource, string> = { nmpa: '药监局带入', import: '表格导入', manual: '手工录入' };
const EMPTY_QUERY = { genericName: '', approvalNo: '' };

interface DraftSeed { source: DraftSource; form: VarietyForm; sourceId?: string | null; syncedKeys?: ReadonlySet<string>; expanded: boolean; }
/** 清单定位请求：focusField=false 时只滚动进视野（不展开、不聚焦）；token 保证重复定位同一处也会重跑 */
interface FocusTarget { draftId: number; key: VarietyFieldKey | null; token: number; focusField: boolean; }

function makeDraft(seed: DraftSeed, id: number): DraftItem {
  return { id, source: seed.source, sourceId: seed.sourceId ?? null, syncedKeys: seed.syncedKeys ?? new Set<string>(), expanded: seed.expanded, form: seed.form };
}

/** 由药监局记录生成一条清单草稿（联查带入 / 编辑弹窗跳转预填共用） */
function nmpaDraftSeed(record: NmpaDrugRecord, expanded = true): DraftSeed {
  const patch = recordFormPatch(record);
  return { source: 'nmpa', form: { ...emptyVarietyForm(), ...patch }, sourceId: record.id, syncedKeys: new Set(Object.keys(patch)), expanded };
}

/** 「新建品种档案」全页单轴工作台：药监局联查 → 待建档品种清单 → 提交建档 */
export function VarietyCreatePage({ pharmaName, varieties, prefillRecord = null, autoOpenImport = false, addToast, onCancel, onSubmit, onCreated }: Props) {
  const existing = useMemo<ExistingIndexes>(() => buildExistingIndexes(varieties), [varieties]);
  const [drafts, setDrafts] = useState<DraftItem[]>(() => (prefillRecord ? [makeDraft(nmpaDraftSeed(prefillRecord), 1)] : []));
  const [genericName, setGenericName] = useState('');
  const [approvalNo, setApprovalNo] = useState('');
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'querying' | 'done'>('idle');
  const [lookupRecords, setLookupRecords] = useState<NmpaDrugRecord[]>([]);
  const [lookupError, setLookupError] = useState('');
  const [lastQuery, setLastQuery] = useState(EMPTY_QUERY);
  const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirmKind, setConfirmKind] = useState<'leave' | 'clear' | null>(null);
  const [importOpen, setImportOpen] = useState(autoOpenImport);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);

  const draftSeqRef = useRef(prefillRecord ? 1 : 0);
  const querySeqRef = useRef(0);
  const genericInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { list: analysisList, summary } = useMemo(() => analyzeDrafts(drafts, existing), [drafts, existing]);

  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); return () => { querySeqRef.current += 1; }; }, []);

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

  function runLookup(query: { genericName: string; approvalNo: string }) {
    if (!query.genericName && !query.approvalNo) {
      setLookupError('请至少输入「药品通用名」或「批准文号」中的一项后再查询');
      genericInputRef.current?.focus();
      return;
    }
    const seq = ++querySeqRef.current;
    setLookupError(''); setLookupStatus('querying'); setPickedIds(new Set()); setLastQuery(query);
    queryNmpaDrugs(query).then((records) => {
      if (seq !== querySeqRef.current) return;
      setLookupRecords(records); setLookupStatus('done');
    });
  }

  function resetLookup() {
    querySeqRef.current += 1;
    setGenericName(''); setApprovalNo(''); setLookupStatus('idle'); setLookupRecords([]); setPickedIds(new Set()); setLookupError(''); setLastQuery(EMPTY_QUERY);
    genericInputRef.current?.focus();
  }

  /** 联查结果加入清单：信息完整的直接展开，聚焦第一条方便核对 */
  function stageRecords(records: NmpaDrugRecord[]) {
    if (records.length === 0) return;
    const [first] = appendDrafts(records.map((record) => nmpaDraftSeed(record)));
    setPickedIds(new Set());
    addToast({ type: 'success', title: `已将 ${records.length} 条药品加入待建档清单`, description: '基础识别信息已自动带入，核对无误后即可提交建档。' });
    focusDraft(first.id, 'approvalNo');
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

  // ── 联查结果行状态 ──
  const lookupRows = useMemo(() => lookupRecords.map((record) => ({ record, ...lookupRowState(record, existing, drafts) })), [lookupRecords, existing, drafts]);
  const availableIds = lookupRows.filter((row) => row.state === 'available').map((row) => row.record.id);
  const pickedCount = availableIds.filter((id) => pickedIds.has(id)).length;
  const allChecked = availableIds.length > 0 && pickedCount === availableIds.length;

  // ── 吸底栏与区块头部汇总 ──
  const count = drafts.length;
  const { readyCount, conflictCount, incompleteCount, missingFieldCount, firstConflict, firstIncomplete } = summary;
  const allReady = count > 0 && readyCount === count;
  const summaryText = count === 0 ? '尚未添加待建档品种' : `本次拟建档 ${count} 个品规`;
  const summarySub = count === 0
    ? '可通过上方药监局联查勾选加入，或表格导入 / 手工新增'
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
  const lookupHint = lookupStatus === 'querying'
    ? '正在联查国家药监局药品库，请稍候…'
    : lookupStatus === 'done' ? `检索完成：共匹配 ${lookupRecords.length} 条国家药监局核准记录` : '输入通用名或批准文号任一条件即可检索';
  const showLookupReset = Boolean(genericName || approvalNo || lookupStatus !== 'idle');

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
            <p className="vm-create-desc">支持国家药监局联查带入、Excel/CSV 表格导入或手工录入，统一在下方待建档清单核对补全后提交建档。</p>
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
        {/* 步骤 1：国家药监局药品信息联查 */}
        <section className="vm-step" aria-labelledby="vm-step-lookup-title">
          <div className="vm-step-header">
            <div className="vm-step-title-group">
              <span className="vm-step-badge" aria-hidden="true">1</span>
              <h2 className="vm-step-title" id="vm-step-lookup-title">国家药监局药品信息联查</h2>
              <span className="vm-step-subtitle">检索官方核准数据并加入下方建档清单</span>
            </div>
          </div>
          <div className="vm-step-body">
            <form noValidate onSubmit={(event) => { event.preventDefault(); runLookup({ genericName: genericName.trim(), approvalNo: approvalNo.trim() }); }}>
              <div className="vm-lookup-row">
                <label className="vm-label">
                  <span className="vm-label-text">药品通用名</span>
                  <input ref={genericInputRef} className="vm-input" value={genericName} onChange={(event) => { setGenericName(event.target.value); if (lookupError) setLookupError(''); }} placeholder="如：阿托伐他汀钙片、二甲双胍" autoComplete="off" />
                </label>
                <label className="vm-label">
                  <span className="vm-label-text">批准文号</span>
                  <input className="vm-input" value={approvalNo} onChange={(event) => { setApprovalNo(event.target.value); if (lookupError) setLookupError(''); }} placeholder="如：国药准字H20023330" autoComplete="off" />
                </label>
                <div className="vm-lookup-actions">
                  <Button type="submit" variant="primary" icon={<Search size={14} />} loading={lookupStatus === 'querying'}>查询药监局数据</Button>
                  {showLookupReset && <Button variant="ghost" onClick={resetLookup}>清空</Button>}
                </div>
              </div>
              <div className="vm-lookup-meta">
                <div className={`vm-lookup-status${lookupError ? ' vm-is-error' : ''}`} role="status">
                  {lookupStatus === 'querying' && <Loader2 size={14} className="vm-spin" aria-hidden="true" />}
                  {lookupError || lookupHint}
                </div>
                <div className="vm-lookup-examples" aria-label="快捷示例检索">
                  <span>示例词：</span>
                  {LOOKUP_EXAMPLES.map((example) => <button key={example} type="button" className="vm-example-chip" onClick={() => { setGenericName(example); setApprovalNo(''); runLookup({ genericName: example, approvalNo: '' }); }}>{example}</button>)}
                </div>
              </div>
            </form>

            {lookupStatus === 'done' && <div className="vm-lookup-results">
              {lookupRecords.length === 0 ? <div className="vm-lookup-empty">
                <div className="vm-lookup-empty-title">未检索到匹配的药监局药品记录</div>
                <div className="vm-lookup-empty-desc">您可以核对通用名或批准文号后重新检索，也可以直接携带当前输入条件手工录入品种档案。</div>
                <div className="vm-lookup-empty-actions">
                  <Button variant="outline" size="sm" onClick={() => genericInputRef.current?.focus()}>修改查询条件</Button>
                  <Button variant="primary" size="sm" onClick={() => addManual({ genericName: lastQuery.genericName, approvalNo: lastQuery.approvalNo }, lastQuery.approvalNo ? 'genericName' : 'approvalNo')}>按当前条件手工录入</Button>
                </div>
              </div> : <>
                <div className="vm-lookup-results-bar">
                  <span className="vm-lookup-results-count">
                    查询结果（{lookupRecords.length} 条）
                    {availableIds.length < lookupRecords.length && <small>其中 {availableIds.length} 条可加入建档清单</small>}
                  </span>
                  <div className="vm-lookup-results-actions">
                    <span className="vm-pick-hint" role="status">已勾选 {pickedCount} 条</span>
                    <Button variant="primary" size="sm" disabled={pickedCount === 0} onClick={() => stageRecords(lookupRecords.filter((record) => pickedIds.has(record.id)))}>加入待建档清单{pickedCount > 0 ? ` (${pickedCount})` : ''}</Button>
                  </div>
                </div>
                <div className="vm-lookup-table-scroll">
                  <table className="vm-lookup-table" aria-label="药监局查询结果列表">
                    <thead><tr>
                      <th scope="col" className="vm-cell-check"><input type="checkbox" className="vm-checkbox" aria-label="全选可加入药品" checked={allChecked} disabled={availableIds.length === 0} onChange={(event) => setPickedIds(event.target.checked ? new Set(availableIds) : new Set())} /></th>
                      <th scope="col">通用名 / 商品名</th>
                      <th scope="col">批准文号</th>
                      <th scope="col">剂型</th>
                      <th scope="col">规格</th>
                      <th scope="col">包装</th>
                      <th scope="col">生产企业</th>
                      <th scope="col" className="vm-cell-end">操作 / 状态</th>
                    </tr></thead>
                    <tbody>{lookupRows.map(({ record, state, hasOtherVariant }) => {
                      const disabled = state !== 'available';
                      const checked = !disabled && pickedIds.has(record.id);
                      return <tr key={record.id} className={disabled ? 'vm-row-disabled' : checked ? 'vm-row-checked' : undefined}>
                        <td className="vm-cell-check"><input type="checkbox" className="vm-checkbox" aria-label={`选择 ${record.genericName} ${record.spec}`} checked={checked} disabled={disabled} onChange={(event) => setPickedIds((previous) => { const next = new Set(previous); if (event.target.checked) next.add(record.id); else next.delete(record.id); return next; })} /></td>
                        <td>
                          <div className="vm-lookup-name">{record.genericName || '—'}</div>
                          {record.tradeName && <div className="vm-lookup-sub">商品名：{record.tradeName}</div>}
                        </td>
                        <td>
                          <div className="vm-mono">{record.approvalNo || '—'}</div>
                          {hasOtherVariant && <div className="vm-lookup-variant-hint">同文号已有其他品规，可新增此包装</div>}
                        </td>
                        <td>{record.dosageForm || '—'}</td>
                        <td>{record.spec || '—'}</td>
                        <td>{record.package || '—'}</td>
                        <td>{record.manufacturer || '—'}</td>
                        <td className="vm-cell-end">
                          {state === 'existing'
                            ? <Tag color="default" label="同品规已建档" />
                            : state === 'staged'
                              ? <button type="button" className="vm-link" onClick={() => { const draft = drafts.find((item) => item.sourceId === record.id || varietySkuKey(item.form) === varietySkuKey(record)); if (draft) focusDraft(draft.id, 'approvalNo'); }}>已加入 · 查看</button>
                              : <Button variant="outline" size="sm" onClick={() => stageRecords([record])}>+ 加入清单</Button>}
                        </td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
              </>}
            </div>}
          </div>
        </section>

        {/* 步骤 2：待建档品种清单 */}
        <section className="vm-step" aria-labelledby="vm-step-draft-title">
          <div className="vm-step-header">
            <div className="vm-step-title-group">
              <span className="vm-step-badge" aria-hidden="true">2</span>
              <h2 className="vm-step-title" id="vm-step-draft-title">待建档品种清单</h2>
              <Tag color={headerBadge.color} label={headerBadge.label} />
            </div>
            <div className="vm-step-actions">
              {count >= 2 && <Button variant="ghost" size="sm" onClick={toggleAllDrafts}>{drafts.some((draft) => draft.expanded) ? '全部收起' : '全部展开'}</Button>}
              {count > 0 && <Button variant="ghost" size="sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setConfirmKind('clear')}>清空清单</Button>}
              <Button variant="outline" size="sm" icon={<Upload size={13} />} onClick={() => setImportOpen(true)}>表格导入</Button>
              <Button variant="soft" size="sm" className="vm-btn-subtle" icon={<Plus size={13} />} onClick={() => addManual()}>手工新增品种</Button>
            </div>
          </div>
          <div className="vm-step-body">
            {saveError && <div className="vm-notice vm-notice-error" role="alert">{saveError}</div>}
            {count === 0 ? <div className="vm-draft-empty">
              <div className="vm-draft-empty-icon" aria-hidden="true"><FilePlus2 size={20} /></div>
              <div className="vm-draft-empty-title">暂无待建档品种</div>
              <div className="vm-draft-empty-desc">请在上方「国家药监局药品信息联查」中检索并勾选需要建档的药品，也可以通过表格批量导入或直接手工新增品种档案。</div>
              <div className="vm-draft-empty-actions">
                <Button variant="outline" icon={<Upload size={14} />} onClick={() => setImportOpen(true)}>表格导入品种</Button>
                <Button variant="soft" className="vm-btn-subtle" icon={<Plus size={14} />} onClick={() => addManual()}>手工新增品种</Button>
              </div>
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
                <span>按「批准文号 + 规格 + 包装」区分独立经营品规（同批准文号下不同规格或包装可分别建档并独立配置价目）；「药品上市许可持有人」均自动写入当前药厂（<strong>{pharmaName}</strong>）。</span>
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
              {analysis.sameApprovalVariant && <span className="vm-src-tag vm-src-import" title="同批准文号下不同规格或包装将作为独立经营品规建档，便于分别配置价目">同文号不同品规</span>}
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
          const synced = draft.syncedKeys.has(field.key) && Boolean(value.trim());
          const errorMessage = analysis.fieldErrors[field.key] ?? (submittedOnce && isMissing ? `请填写${field.label}` : undefined);
          const showMissingStyle = (draft.source === 'nmpa' || draft.source === 'import') && isMissing && !errorMessage;
          return <label key={field.key} className="vm-label">
            <span className="vm-label-text">
              <span>{field.label}{field.required ? <span className="vm-req" aria-hidden="true">*</span> : <span className="vm-hint">（选填）</span>}</span>
              {synced ? <span className="vm-mark-brought">药监局同步</span> : showMissingStyle ? <span className="vm-mark-missing">待补充</span> : null}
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
