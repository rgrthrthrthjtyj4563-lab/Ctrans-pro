import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { Tag } from '../components/StatusTag';
import type { ToastMessage } from '../components/Toast';
import { DEMO_HOLDER, useTaskData } from '../context/TaskDataContext';
import { usePermission } from '../context/PermissionContext';
import type { NmpaDrugRecord } from '../data/nmpaDrugRegistry';
import type { NavigateFn, Role, Variety } from '../types';
import { VarietyCreatePage } from './variety/VarietyCreatePage';
import { VarietyDetailModal, varietyDisplayName, type VarietyAttachment } from './variety/VarietyDetailModal';
import { VarietyEditModal } from './variety/VarietyEditModal';
import './variety/variety.css';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  currentRole?: Role;
  navigate?: NavigateFn;
}

const initialAttachments: Record<string, VarietyAttachment[]> = {
  'V-001': [
    { id: 'attachment-1', name: '阿托伐他汀钙片说明书.pdf', type: '药品说明书', size: '2.4 MB', uploader: '张华', uploadedAt: '2026-09-23 14:22' },
    { id: 'attachment-2', name: '批准证明文件.pdf', type: '批准证明文件', size: '1.1 MB', uploader: '张华', uploadedAt: '2026-09-23 14:20' },
  ],
};

/** 新建成功后置顶行的淡绿高亮停留时长（与 vm-row-new-fade 动画一致） */
const NEW_ROW_HIGHLIGHT_MS = 3000;

export function VarietyManage({ addToast, navigate }: Props) {
  const { varieties, createVarieties, updateVariety, deleteVariety } = useTaskData();
  const { can, principal } = usePermission();
  const canWrite = can('varieties', 'edit');
  const pharmaName = (principal.realm === 'TENANT' ? principal.tenantName : '') || DEMO_HOLDER;

  const [view, setView] = useState<'list' | 'create'>('list');
  /** 每次进入新建页的会话：key 强制重挂载，record / importOpen 决定初始形态 */
  const [createSession, setCreateSession] = useState<{ key: number; record: NmpaDrugRecord | null; importOpen: boolean } | null>(null);
  const sessionSeqRef = useRef(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [priceFilter, setPriceFilter] = useState<'全部' | '已配置' | '未配置'>('全部');
  const [recentCreatedIds, setRecentCreatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [attachmentMap, setAttachmentMap] = useState<Record<string, VarietyAttachment[]>>(initialAttachments);
  const listBodyRef = useRef<HTMLDivElement>(null);

  const filteredVarieties = useMemo(() => {
    const query = search.trim().toLowerCase();
    return varieties.filter((variety) => {
      const hitSearch = !query || [variety.genericName, variety.tradeName, variety.approvalNo, variety.holder]
        .some((value) => value.toLowerCase().includes(query));
      const configured = Boolean(variety.activePriceBookId);
      return hitSearch && (priceFilter === '全部' || configured === (priceFilter === '已配置'));
    });
  }, [priceFilter, search, varieties]);

  // 新建成功返回列表：置顶行高亮约 3 秒后自然淡出
  useEffect(() => {
    if (recentCreatedIds.size === 0) return;
    const timer = setTimeout(() => setRecentCreatedIds(() => new Set()), NEW_ROW_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [recentCreatedIds]);

  useEffect(() => { if (view === 'list') listBodyRef.current?.scrollTo({ top: 0 }); }, [view]);

  const detailVariety = detailId ? varieties.find((variety) => variety.id === detailId) ?? null : null;
  const editingVariety = editingId ? varieties.find((variety) => variety.id === editingId) ?? null : null;
  const deleteTarget = deleteTargetId ? varieties.find((variety) => variety.id === deleteTargetId) ?? null : null;

  function openCreate(options: { record?: NmpaDrugRecord; importOpen?: boolean } = {}) {
    sessionSeqRef.current += 1;
    setCreateSession({ key: sessionSeqRef.current, record: options.record ?? null, importOpen: Boolean(options.importOpen) });
    setView('create');
  }

  /** 新建成功返回列表：重置筛选、滚动到顶部、置顶高亮并反馈 */
  function handleCreated(rows: Variety[]) {
    setView('list'); setSearch(''); setPriceFilter('全部'); setCreateSession(null);
    setRecentCreatedIds(new Set(rows.map((row) => row.id)));
    if (rows.length === 1) {
      addToast({ type: 'success', title: '品种档案创建成功', description: `${rows[0].genericName}（${rows[0].approvalNo}）已加入品种列表，可继续前往配置价目。` });
    } else {
      addToast({ type: 'success', title: `已成功新建 ${rows.length} 条品种档案`, description: '新增品种已置顶展示在列表中，可按需配置价目。' });
    }
  }

  function handleGoToPriceConfig() {
    setDetailId(null);
    if (navigate) { navigate('price-config'); return; }
    addToast({ type: 'info', title: '请前往价目表配置', description: '已为该品种保留价目配置入口。' });
  }

  function addAttachment(varietyId: string, file: File) {
    const attachment: VarietyAttachment = {
      id: `attachment-${Date.now()}`, name: file.name, type: '其他资料',
      size: file.size > 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`,
      uploader: '当前用户', uploadedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    };
    setAttachmentMap((map) => ({ ...map, [varietyId]: [...(map[varietyId] ?? []), attachment] }));
    addToast({ type: 'success', title: '资料已上传', description: file.name });
  }

  function removeAttachment(varietyId: string, attachmentId: string) {
    setAttachmentMap((map) => ({ ...map, [varietyId]: (map[varietyId] ?? []).filter((attachment) => attachment.id !== attachmentId) }));
    addToast({ type: 'success', title: '资料已删除' });
  }

  /** 删除品种：确认后执行；被任务 / 预算 / 授权引用时由上下文拦截并提示原因 */
  function confirmDelete() {
    if (!deleteTarget) return;
    const { id, genericName } = deleteTarget;
    setDeleteTargetId(null);
    const result = deleteVariety(id);
    if (!result.ok) { addToast({ type: 'error', title: result.error ?? '无法删除品种' }); return; }
    setAttachmentMap((map) => { const next = { ...map }; delete next[id]; return next; });
    addToast({ type: 'success', title: '已删除品种', description: genericName });
  }

  if (view === 'create' && createSession) {
    return <VarietyCreatePage
      key={createSession.key} pharmaName={pharmaName} varieties={varieties} prefillRecord={createSession.record} autoOpenImport={createSession.importOpen}
      addToast={addToast} onCancel={() => { setView('list'); setCreateSession(null); }} onCreated={handleCreated}
      onSubmit={(inputs) => createVarieties(inputs)}
    />;
  }

  return <div className="vm-root">
    <PageHeader title="品种管理" description="维护药厂实际经营品种的基础档案、资料附件及价目配置状态。" />
    <div className="vm-list-body" ref={listBodyRef}>
      <div className="vm-toolbar">
        <div className="vm-toolbar-left">
          {canWrite && <Button variant="primary" icon={<Plus size={15} />} onClick={() => openCreate()}>新建品种</Button>}
          {canWrite && <Button variant="outline" onClick={() => openCreate({ importOpen: true })}>批量导入</Button>}
        </div>
        <div className="vm-toolbar-right">
          <label className="vm-search-box"><Search size={15} color="#98A2B3" aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索通用名、商品名、批准文号" aria-label="搜索品种" /></label>
          <select value={priceFilter} onChange={(event) => setPriceFilter(event.target.value as typeof priceFilter)} className="vm-input" style={{ width: 126 }} aria-label="按价目配置状态筛选"><option value="全部">价目配置状态</option><option value="已配置">已配置</option><option value="未配置">未配置</option></select>
          <button type="button" className="vm-reset-btn" onClick={() => { setSearch(''); setPriceFilter('全部'); }}>重置</button>
        </div>
      </div>

      <div className="vm-table-card">
        <div className="vm-table-wrap" tabIndex={0} role="region" aria-label="药厂经营品种列表">
          <table className="vm-table">
            <thead><tr>{['通用名', '规格', '包装', '批准文号', '剂型', '价目配置', '操作'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{filteredVarieties.length === 0 ? <tr><td colSpan={7}><EmptyState title="未找到品种" description="请调整筛选条件，或新建一个品种档案。" /></td></tr> : filteredVarieties.map((variety) => {
              const configured = Boolean(variety.activePriceBookId);
              return <tr key={variety.id} className={recentCreatedIds.has(variety.id) ? 'vm-row-new' : undefined}>
                <th scope="row" className="vm-sticky-col">{variety.genericName}</th>
                <td>{variety.spec || '—'}</td>
                <td>{variety.package || '—'}</td>
                <td className="vm-mono">{variety.approvalNo || '—'}</td>
                <td>{variety.dosageForm || '—'}</td>
                <td><Tag color={configured ? 'success' : 'warning'} label={configured ? '已配置' : '未配置'} /></td>
                <td><div className="vm-row-actions">
                  <button type="button" className="vm-link" onClick={() => setDetailId(variety.id)}>查看</button>
                  {canWrite && <><span className="vm-row-sep" aria-hidden="true">|</span><button type="button" className="vm-link vm-link-secondary" onClick={() => setEditingId(variety.id)}>编辑</button><span className="vm-row-sep" aria-hidden="true">|</span><button type="button" className="vm-link vm-link-danger" onClick={() => setDeleteTargetId(variety.id)}>删除</button></>}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <div className="vm-table-footer">共 {filteredVarieties.length} 条记录</div>
      </div>
    </div>

    {detailVariety && <VarietyDetailModal
      key={detailVariety.id} variety={detailVariety} canWrite={canWrite} attachments={attachmentMap[detailVariety.id] ?? []}
      onAddAttachment={(file) => addAttachment(detailVariety.id, file)} onDeleteAttachment={(attachmentId) => removeAttachment(detailVariety.id, attachmentId)}
      onEdit={() => setEditingId(detailVariety.id)} onGoToPriceConfig={handleGoToPriceConfig} onClose={() => setDetailId(null)}
    />}
    {editingVariety && <VarietyEditModal
      key={editingVariety.id} editing={editingVariety} varieties={varieties} pharmaName={pharmaName}
      onClose={() => setEditingId(null)}
      onSubmit={(form) => {
        const result = updateVariety(editingVariety.id, form);
        if (!result.ok || !result.data) return { ok: false, message: result.error ?? '保存失败' };
        setEditingId(null); setDetailId(result.data.id); addToast({ type: 'success', title: '品种已更新', description: result.data.genericName });
        return { ok: true };
      }}
      onCreateFromRecord={(record) => { setEditingId(null); setDetailId(null); openCreate({ record }); }}
    />}
    <ConfirmDialog
      open={Boolean(deleteTarget)} variant="danger" title="删除品种"
      description={deleteTarget ? `确定删除品种「${varietyDisplayName(deleteTarget)}」吗？若已被任务、预算计划或授权引用将无法删除。` : ''}
      confirmLabel="确认删除" onConfirm={confirmDelete} onCancel={() => setDeleteTargetId(null)}
    />
  </div>;
}
