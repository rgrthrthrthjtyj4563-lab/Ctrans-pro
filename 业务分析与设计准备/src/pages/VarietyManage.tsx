import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import type { ToastMessage } from '../components/Toast';
import { DEMO_HOLDER, useTaskData } from '../context/TaskDataContext';
import { usePermission } from '../context/PermissionContext';
import type { NmpaDrugRecord } from '../data/nmpaDrugRegistry';
import type { NavigateFn, Role, Variety } from '../types';
import { VarietyCreatePage } from './variety/VarietyCreatePage';
import { VarietyDetailModal, varietyDisplayName } from './variety/VarietyDetailModal';
import { VarietyEditModal } from './variety/VarietyEditModal';
import './variety/variety.css';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  currentRole?: Role;
  navigate?: NavigateFn;
}

/** 新建成功后置顶行的淡绿高亮停留时长（与 vm-row-new-fade 动画一致） */
const NEW_ROW_HIGHLIGHT_MS = 3000;

export function VarietyManage({ addToast }: Props) {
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
  const [recentCreatedIds, setRecentCreatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const listBodyRef = useRef<HTMLDivElement>(null);

  const filteredVarieties = useMemo(() => {
    const query = search.trim().toLowerCase();
    return varieties.filter((variety) => !query || [variety.genericName, variety.tradeName, variety.approvalNo, variety.holder]
      .some((value) => value.toLowerCase().includes(query)));
  }, [search, varieties]);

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
    setView('list'); setSearch(''); setCreateSession(null);
    setRecentCreatedIds(new Set(rows.map((row) => row.id)));
    if (rows.length === 1) {
      addToast({ type: 'success', title: '品种档案创建成功', description: `${rows[0].genericName}（${rows[0].approvalNo}）已加入品种列表。` });
    } else {
      addToast({ type: 'success', title: `已成功新建 ${rows.length} 条品种档案`, description: '新增品种已置顶展示在列表中。' });
    }
  }

  /** 删除品种：确认后执行；被任务 / 预算 / 授权引用时由上下文拦截并提示原因 */
  function confirmDelete() {
    if (!deleteTarget) return;
    const { id, genericName } = deleteTarget;
    setDeleteTargetId(null);
    const result = deleteVariety(id);
    if (!result.ok) { addToast({ type: 'error', title: result.error ?? '无法删除品种' }); return; }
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
    <PageHeader title="品种管理" description="维护药厂实际经营品种的基础档案。" />
    <div className="vm-list-body" ref={listBodyRef}>
      <div className="vm-toolbar">
        <div className="vm-toolbar-left">
          {canWrite && <Button variant="primary" icon={<Plus size={15} />} onClick={() => openCreate()}>新建品种</Button>}
          {canWrite && <Button variant="outline" onClick={() => openCreate({ importOpen: true })}>批量导入</Button>}
        </div>
        <div className="vm-toolbar-right">
          <label className="vm-search-box"><Search size={15} color="#98A2B3" aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索通用名、商品名、批准文号" aria-label="搜索品种" /></label>
          <button type="button" className="vm-reset-btn" onClick={() => setSearch('')}>重置</button>
        </div>
      </div>

      <div className="vm-table-card">
        <div className="vm-table-wrap" tabIndex={0} role="region" aria-label="药厂经营品种列表">
          <table className="vm-table">
            <thead><tr>{['通用名', '商品名', '规格', '包装', '批准文号', '剂型', '操作'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{filteredVarieties.length === 0 ? <tr><td colSpan={7}><EmptyState title="未找到品种" description="请调整筛选条件，或新建一个品种档案。" /></td></tr> : filteredVarieties.map((variety) => {
              return <tr key={variety.id} className={recentCreatedIds.has(variety.id) ? 'vm-row-new' : undefined}>
                <th scope="row" className="vm-sticky-col">{variety.genericName}</th>
                <td>{variety.tradeName || '—'}</td>
                <td>{variety.spec || '—'}</td>
                <td>{variety.package || '—'}</td>
                <td className="vm-mono">{variety.approvalNo || '—'}</td>
                <td>{variety.dosageForm || '—'}</td>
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
      key={detailVariety.id} variety={detailVariety} canWrite={canWrite}
      onEdit={() => setEditingId(detailVariety.id)} onClose={() => setDetailId(null)}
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
