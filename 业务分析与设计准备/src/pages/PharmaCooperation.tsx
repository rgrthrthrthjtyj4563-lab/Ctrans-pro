/**
 * 合作关系（药厂侧 · 二态收口：合作中 / 已停止）：
 * - 药厂通过「合作关系」决定能否向某一家服务商发新任务；
 * - 停止合作后，新任务从该次操作生效起停止发出；此前已发出的任务，双方继续按原流程履行；
 * - 取消原暂停/终止拆分、取消终止影响盘点与手输确认、取消终止自动撤权及重新发起准入。
 * - 删除（2026-12-01 简化规则）：本厂向该服务商发过任务就不能删，其余可删；支持单条与勾选批量；
 *   规则判定见 data/cooperationDeleteRules，弹窗见 CoopDeleteModal / CoopBatchDeleteModal。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Eye, KeyRound, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { StatusTag } from '../components/StatusTag';
import { usePermission } from '../context/PermissionContext';
import { useTaskData } from '../context/TaskDataContext';
import { useContract } from '../context/ContractContext';
import { subscribeTenantRegistry, tenantLoginAllowed } from '../data/tenantRegistry';
import {
  activeAuthSummaryOfRelationship,
  deleteRelationships,
  latestRelationshipsOfPharma,
  relationshipSourceLabel,
  resumeRelationship,
  stopRelationship,
  subscribeCooperation,
  tenantNameOf,
  type ProviderPharmaRelationship,
} from '../data/cooperationModel';
import { evaluateRelationshipDeletion } from '../data/cooperationDeleteRules';
import type { NavigateFn } from '../types';
import type { ToastMessage } from '../components/Toast';
import { usccOfProvider } from './vendor-management/parts';
import { Field, InfoBanner, inputStyle, tdStyle, thStyle } from './permUi';
import { CoopImportModal } from './CoopImportModal';
import { CoopDeleteModal } from './CoopDeleteModal';
import { CoopBatchDeleteModal, type BatchDeleteOutcome, type BatchDeleteRow } from './CoopBatchDeleteModal';

const mono = "'JetBrains Mono', monospace";
const SERVICE_PAUSED_TIP = '对方系统服务已暂停，暂无法承接业务或恢复合作';

/** 对方平台服务不可用时附加在原合作状态旁的异常标签，移入即显提示气泡 */
function PlatformAbnormalTag() {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; placement: 'top' | 'bottom' } | null>(null);

  const showTip = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const placeBottom = rect.top < 56;
    setPos({
      left: rect.left + rect.width / 2,
      top: placeBottom ? rect.bottom + 6 : rect.top - 6,
      placement: placeBottom ? 'bottom' : 'top',
    });
  };

  const hideTip = () => setPos(null);

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={0}
        aria-label={SERVICE_PAUSED_TIP}
        onMouseEnter={showTip}
        onMouseLeave={hideTip}
        onFocus={showTip}
        onBlur={hideTip}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          padding: '2px 6px',
          borderRadius: 9999,
          fontSize: '11px',
          fontWeight: 500,
          lineHeight: 1,
          color: '#C73A3A',
          backgroundColor: '#FEECEC',
          border: '1px solid #F5C6C6',
          cursor: 'help',
          whiteSpace: 'nowrap',
        }}
      >
        <AlertCircle size={11} aria-hidden />
        异常
      </span>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              transform: pos.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
              zIndex: 2000,
              padding: '6px 10px',
              borderRadius: 6,
              backgroundColor: '#1F2937',
              color: '#FFFFFF',
              fontSize: '12px',
              lineHeight: 1.45,
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.2)',
              pointerEvents: 'none',
            }}
          >
            {SERVICE_PAUSED_TIP}
          </div>,
          document.body,
        )}
    </>
  );
}

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  navigate?: NavigateFn;
}

function statusLabelOf(status: ProviderPharmaRelationship['status']): '合作中' | '已停止' {
  return status === 'active' ? '合作中' : '已停止';
}

/** 筛选初值 / 重置值（kw 服务商 · status 合作状态 · source 准入来源 · authState 品种授权） */
const EMPTY_FILTERS: Record<string, string> = { kw: '', status: '', source: '', authState: '' };

export function PharmaCooperation({ addToast, navigate }: Props) {
  const { principal, can, previewReadOnly, logAudit } = usePermission();
  const pharmaTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const pharmaName = principal.realm === 'TENANT' ? principal.tenantName : '';

  const [coopRev, bump] = useState(0);
  useEffect(() => subscribeCooperation(() => bump((x) => x + 1)), []);
  const [tenantRev, bumpTenant] = useState(0);
  useEffect(() => subscribeTenantRegistry(() => bumpTenant((x) => x + 1)), []);

  // 权限键严格对齐 permissions.ts：edit = 停止/恢复/删除合作；approve = 导入合作确认
  const canLifecycle = can('pharma-cooperation', 'edit') && !previewReadOnly;
  const canImport = can('pharma-cooperation', 'approve') && !previewReadOnly;

  // 删除规则判定所需的外部引用：本厂任务全集、归档合同（未发出的任务草稿在 allRows 内读取）
  const { tasks } = useTaskData();
  const { contractOf, deleteContract } = useContract();

  const [filters, setFilters] = useState<Record<string, string>>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Record<string, string>>(EMPTY_FILTERS);

  const [op, setOp] = useState<{
    kind: 'stop' | 'resume';
    rel: ProviderPharmaRelationship;
    providerName: string;
    reason: string;
    error: string;
  } | null>(null);
  const [detailProviderId, setDetailProviderId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // 删除：单条目标 / 批量勾选 / 打开批量弹窗时的行快照（删除后列表变化，结果页仍按快照展示）
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [batchRows, setBatchRows] = useState<BatchDeleteRow[] | null>(null);

  const allRows = useMemo(() => {
    void coopRev;
    void tenantRev;
    return latestRelationshipsOfPharma(pharmaTenantId).map((rel) => {
      const providerName = tenantNameOf(rel.providerTenantId);
      const uscc = usccOfProvider(rel.providerTenantId) ?? '';
      const activeAuths = activeAuthSummaryOfRelationship(rel.id);
      const varietyCount = activeAuths.varieties.length;
      const tenantActive = tenantLoginAllowed(rel.providerTenantId);
      return {
        rel,
        providerName,
        uscc,
        source: rel.source ?? 'access',
        varietyCount,
        tenantActive,
        contract: contractOf(rel.providerTenantId),
        verdict: evaluateRelationshipDeletion({ pharmaName, providerName, tasks }),
      };
    });
  }, [pharmaTenantId, pharmaName, coopRev, tenantRev, tasks, contractOf]);

  const filteredRows = useMemo(() => {
    const kw = (applied.kw ?? '').trim().toLowerCase();
    return allRows.filter((item) => {
      if (kw && !`${item.providerName} ${item.uscc}`.toLowerCase().includes(kw)) return false;
      if (applied.status && item.rel.status !== applied.status) return false;
      if (applied.source && item.source !== applied.source) return false;
      if (applied.authState === 'granted' && item.varietyCount === 0) return false;
      if (applied.authState === 'missing' && item.varietyCount > 0) return false;
      return true;
    });
  }, [allRows, applied]);

  // 批量勾选：按当前筛选结果全选 / 反选；已删除的行自动从勾选中失效
  const selectedRows = useMemo(() => allRows.filter((r) => selected.includes(r.rel.id)), [allRows, selected]);
  const allFilteredSelected = filteredRows.length > 0 && filteredRows.every((r) => selected.includes(r.rel.id));
  function toggleRow(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function toggleAll() {
    setSelected(allFilteredSelected ? [] : filteredRows.map((r) => r.rel.id));
  }

  const deleteRow = deleteId ? allRows.find((r) => r.rel.id === deleteId) ?? null : null;

  function openBatchDelete() {
    if (selectedRows.length === 0) return;
    setBatchRows(
      selectedRows.map((r) => ({
        relId: r.rel.id,
        providerName: r.providerName,
        uscc: r.uscc,
        verdict: r.verdict,
        varietyCount: r.varietyCount,
        contract: r.contract,
      })),
    );
  }

  function closeDelete() {
    setDeleteId(null);
    setDeleteError('');
  }

  const stats = useMemo(() => {
    const active = allRows.filter((r) => r.rel.status === 'active').length;
    const stopped = allRows.filter((r) => r.rel.status === 'stopped').length;
    return { total: allRows.length, active, stopped };
  }, [allRows]);

  function goBusinessAuth(providerTenantId: string) {
    if (!navigate) {
      addToast({ type: 'info', title: '请前往「合作与授权 › 品种授权」', description: '在左侧选择对应服务提供方维护品种授权。' });
      return;
    }
    navigate('variety-auth', { businessAuthProviderTenantId: providerTenantId });
  }

  function submitOp() {
    if (!op) return;
    const actor = principal.name;
    const result =
      op.kind === 'stop'
        ? stopRelationship(op.rel.id, op.reason.trim(), actor)
        : resumeRelationship(op.rel.id, op.reason.trim(), actor);
    if (!result.ok) {
      setOp({ ...op, error: result.error || '操作失败' });
      return;
    }
    for (const a of result.audits) {
      logAudit({
        module: '合作关系',
        action: op.kind === 'stop' ? '停止合作' : '恢复合作',
        target: a.target,
        resource: `cooperation.${op.kind}`,
        reason: a.detail ?? op.reason.trim(),
      });
    }
    addToast({
      type: 'success',
      title: op.kind === 'stop' ? '合作已停止' : '合作已恢复',
      description:
        op.kind === 'stop'
          ? `${op.providerName} 合作已停止，无法再向其发新任务；此前已发出的任务按原流程继续履行。`
          : `${op.providerName} 已恢复合作，将按当前有效品种与区域授权重新参与发包筛选。`,
    });
    setOp(null);
  }

  /** 单条删除：删关系记录（同步移除该关系下的业务授权），有归档合同时连带删除合同记录；不触碰任务 / 准入记录 / 服务商租户 */
  function submitDelete() {
    if (!deleteRow) return;
    const res = deleteRelationships([deleteRow.rel.id], principal.name);
    if (!res.ok) {
      setDeleteError(res.rejected[0]?.error ?? res.error ?? '删除失败');
      return;
    }
    const contractDeleted = !!deleteRow.contract;
    if (deleteRow.contract) deleteContract(deleteRow.contract.id);
    const extras: string[] = [];
    if (deleteRow.varietyCount > 0) extras.push(`${deleteRow.varietyCount} 项品种授权`);
    if (contractDeleted) extras.push('归档合同');
    addToast({
      type: 'success',
      title: '合作关系已删除',
      description: `已删除与「${deleteRow.providerName}」的合作关系${
        extras.length > 0 ? `，并同步删除了${extras.join('与')}` : ''
      }。`,
    });
    setSelected((prev) => prev.filter((id) => id !== deleteRow.rel.id));
    closeDelete();
  }

  /**
   * 批量删除提交：再次按当前数据逐条校验，仅删除仍符合条件的记录，
   * 并返回实际删除数量与保留原因（弹窗内反馈）。行清单取打开弹窗时的快照。
   */
  function submitBatchDelete(): BatchDeleteOutcome {
    const stillDeletable: typeof selectedRows = [];
    const retained: BatchDeleteOutcome['retained'] = [];
    for (const snap of batchRows ?? []) {
      const row = allRows.find((r) => r.rel.id === snap.relId);
      if (!row) {
        retained.push({ providerName: snap.providerName, reason: '合作关系不存在（可能已被删除）' });
        continue;
      }
      const fresh = evaluateRelationshipDeletion({ pharmaName, providerName: row.providerName, tasks });
      if (fresh.deletable) stillDeletable.push(row);
      else retained.push({ providerName: row.providerName, reason: fresh.reason });
    }
    const res = deleteRelationships(
      stillDeletable.map((r) => r.rel.id),
      principal.name,
    );
    const deleted: BatchDeleteOutcome['deleted'] = [];
    for (const id of res.deleted) {
      const row = stillDeletable.find((r) => r.rel.id === id);
      if (!row) continue;
      if (row.contract) deleteContract(row.contract.id);
      deleted.push({ providerName: row.providerName, varietyCount: row.varietyCount, contractDeleted: !!row.contract });
    }
    for (const r of res.rejected) {
      const row = stillDeletable.find((x) => x.rel.id === r.relationshipId);
      retained.push({ providerName: row?.providerName ?? '', reason: r.error });
    }
    addToast({
      type: deleted.length > 0 ? 'success' : 'warning',
      title: `实际删除 ${deleted.length} 条合作关系`,
      description:
        retained.length > 0
          ? `${retained.length} 条因已有任务记录未删除，详见弹窗列表。`
          : '已从双方的合作列表中移除。',
    });
    setSelected([]);
    return { deleted, retained };
  }

  const detailRow = detailProviderId ? allRows.find((r) => r.rel.providerTenantId === detailProviderId) ?? null : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="合作关系"
        description={`管理「${pharmaName}」与各服务提供方的合作状态（合作中 / 已停止），控制是否可向该服务提供方发出新任务。品种与区域授权在「品种授权」独立维护。`}
        actions={
          canImport ? (
            <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setImportOpen(true)}>
              新增外部已准入合作
            </Button>
          ) : undefined
        }
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>

        <FilterBar
          fields={[
            { id: 'kw', label: '服务提供方', type: 'text', placeholder: '服务提供方名称 / 统一社会信用代码', width: 240 },
            {
              id: 'status',
              label: '合作状态',
              type: 'select',
              options: [
                { value: '', label: '全部状态' },
                { value: 'active', label: '合作中' },
                { value: 'stopped', label: '已停止' },
              ],
            },
            {
              id: 'source',
              label: '准入来源',
              type: 'select',
              options: [
                { value: '', label: '全部来源' },
                { value: 'access', label: '平台准入' },
                { value: 'manual', label: '外部准入' },
              ],
            },
            {
              id: 'authState',
              label: '品种授权',
              type: 'select',
              options: [
                { value: '', label: '全部' },
                { value: 'granted', label: '已配置授权' },
                { value: 'missing', label: '待配置授权' },
              ],
            },
          ]}
          values={filters}
          onChange={(id, val) => setFilters((p) => ({ ...p, [id]: val }))}
          onSearch={() => setApplied(filters)}
          onReset={() => {
            setFilters(EMPTY_FILTERS);
            setApplied(EMPTY_FILTERS);
          }}
          extraActions={
            canLifecycle && selectedRows.length > 0 ? (
              <Button variant="secondary" size="sm" icon={<Trash2 size={13} />} style={{ color: '#C73A3A' }} onClick={openBatchDelete}>
                批量删除（{selectedRows.length}）
              </Button>
            ) : undefined
          }
          stats={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-12)', color: '#667085' }}>
              <span>共 <strong style={{ color: 'var(--color-text-1)', fontFamily: mono }}>{filteredRows.length}</strong> / {stats.total} 家</span>
              <span>合作中 <strong style={{ color: '#248A5A', fontFamily: mono }}>{stats.active}</strong></span>
              <span>已停止 <strong style={{ color: '#667085', fontFamily: mono }}>{stats.stopped}</strong></span>
            </span>
          }
        />

        <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
          {allRows.length === 0 ? (
            <EmptyState
              title="暂无合作关系"
              description="服务提供方通过「服务提供方准入」审核后自动进入本台账，或点击右上角「新增外部已准入合作」直接建联。"
            />
          ) : filteredRows.length === 0 ? (
            <EmptyState title="没有符合筛选条件的合作关系" description="调整搜索关键词或筛选条件后重试。" />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {canLifecycle && (
                      <th style={{ ...thStyle, width: 44 }}>
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleAll}
                          aria-label="全选当前筛选结果"
                          style={{ cursor: 'pointer', accentColor: 'var(--color-brand)' }}
                        />
                      </th>
                    )}
                    {[
                      '服务提供方名称',
                      '统一社会信用代码',
                      '准入来源',
                      '合作状态',
                      '品种授权状态',
                      '合作生效日期',
                      '操作',
                    ].map((h) => (
                      <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((item) => {
                    const { rel, providerName, uscc, source, varietyCount, tenantActive } = item;
                    return (
                      <tr key={rel.id}>
                        {canLifecycle && (
                          <td style={{ ...tdStyle }}>
                            <input
                              type="checkbox"
                              checked={selected.includes(rel.id)}
                              onChange={() => toggleRow(rel.id)}
                              aria-label={`选择 ${providerName}`}
                              style={{ cursor: 'pointer', accentColor: 'var(--color-brand)' }}
                            />
                          </td>
                        )}
                        <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--color-text-1)', whiteSpace: 'nowrap' }}>
                          {providerName}
                        </td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', color: '#475467', whiteSpace: 'nowrap' }}>
                          {uscc || '—'}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              fontSize: 'var(--fs-12)',
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontWeight: 500,
                              color: source === 'manual' ? '#2F6BCE' : '#475467',
                              background: source === 'manual' ? '#EBF2FE' : '#F3F4F6',
                              border: `1px solid ${source === 'manual' ? '#C9DDF7' : '#E5E7EB'}`,
                            }}
                          >
                            {relationshipSourceLabel(rel.source)}
                          </span>
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <StatusTag status={statusLabelOf(rel.status)} size="sm" />
                            {!tenantActive && <PlatformAbnormalTag />}
                          </div>
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          {varietyCount > 0 ? (
                            <span style={{ color: '#248A5A', fontWeight: 500 }}>已授权 {varietyCount} 项</span>
                          ) : (
                            <span style={{ color: '#C77A16', fontWeight: 500 }}>待配置</span>
                          )}
                        </td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>
                          {rel.effectiveFrom}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => setDetailProviderId(rel.providerTenantId)}>
                              详情
                            </Button>
                            <Button variant="ghost" size="sm" icon={<KeyRound size={13} />} onClick={() => goBusinessAuth(rel.providerTenantId)}>
                              品种授权
                            </Button>
                            {canLifecycle && rel.status === 'active' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Pause size={13} />}
                                onClick={() => setOp({ kind: 'stop', rel, providerName, reason: '', error: '' })}
                              >
                                停止合作
                              </Button>
                            )}
                            {canLifecycle && rel.status === 'stopped' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Play size={13} />}
                                disabled={!tenantActive}
                                title={tenantActive ? undefined : SERVICE_PAUSED_TIP}
                                onClick={() => setOp({ kind: 'resume', rel, providerName, reason: '', error: '' })}
                              >
                                恢复合作
                              </Button>
                            )}
                            {canLifecycle && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Trash2 size={13} />}
                                style={{ color: '#C73A3A' }}
                                onClick={() => { setDeleteError(''); setDeleteId(rel.id); }}
                              >
                                删除
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 停止合作 / 恢复合作弹窗 */}
      {op && (
        <Modal
          open
          title={op.kind === 'stop' ? '停止合作' : '恢复合作'}
          onClose={() => setOp(null)}
          width={520}
          footer={
            <>
              <Button variant="outline" onClick={() => setOp(null)}>取消</Button>
              <Button variant={op.kind === 'stop' ? 'danger' : 'primary'} onClick={submitOp}>
                {op.kind === 'stop' ? '确认停止合作' : '确认恢复合作'}
              </Button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 12 }}>
            {op.error && <div style={{ color: '#C73A3A', fontSize: 'var(--fs-13)' }}>{op.error}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '10px 12px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
              <div>
                <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>服务提供方名称</div>
                <strong>{op.providerName}</strong>
              </div>
              <div>
                <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>当前状态</div>
                <StatusTag status={statusLabelOf(op.rel.status)} size="sm" />
              </div>
            </div>

            <InfoBanner tone={op.kind === 'stop' ? 'warning' : 'brand'}>
              {op.kind === 'stop'
                ? '停止后，贵司将无法向该服务提供方发新任务。已发出的任务仍可确认、执行和结算。'
                : '恢复合作后，该服务提供方将重新按当前有效的品种、区域授权参与新任务发包筛选（已单独撤销的品种须在「品种授权」重新配置）。'}
            </InfoBanner>

            <Field label="变更说明（选填）" hint="将记入合作变更记录与审计日志">
              <textarea
                value={op.reason}
                onChange={(e) => setOp({ ...op, reason: e.target.value, error: '' })}
                rows={2}
                style={{ ...inputStyle, height: 'auto', padding: 10, resize: 'vertical' }}
                placeholder={op.kind === 'stop' ? '例如：合作协议待续签，暂不发出新任务' : '例如：已完成协议续签，恢复合作'}
              />
            </Field>
          </div>
        </Modal>
      )}

      {/* 合作详情弹窗 */}
      {detailRow && (
        <Modal
          open
          title={`合作关系详情 · ${detailRow.providerName}`}
          onClose={() => setDetailProviderId(null)}
          width={760}
          maxHeight="82vh"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {!detailRow.tenantActive && (
              <InfoBanner tone="danger">{SERVICE_PAUSED_TIP}</InfoBanner>
            )}

            {/* 一、基础信息（独立字段格） */}
            <section>
              <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>合作基础信息</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, padding: 14, borderRadius: 8, border: '1px solid var(--color-border)', background: '#FAFBFC', fontSize: 'var(--fs-13)' }}>
                {[
                  ['服务提供方名称', detailRow.providerName],
                  ['统一社会信用代码', <span style={{ fontFamily: mono }}>{detailRow.uscc || '—'}</span>],
                  ['准入来源', relationshipSourceLabel(detailRow.rel.source)],
                  [
                    '当前合作状态',
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <StatusTag status={statusLabelOf(detailRow.rel.status)} size="sm" />
                      {!detailRow.tenantActive && <PlatformAbnormalTag />}
                    </div>,
                  ],
                  ['合作生效日期', <span style={{ fontFamily: mono }}>{detailRow.rel.effectiveFrom}</span>],
                  ['有效品种授权', detailRow.varietyCount > 0 ? `${detailRow.varietyCount} 项` : '待配置'],
                  ['最近业务使用', <span style={{ fontFamily: mono }}>{detailRow.rel.lastUsedAt ?? '—'}</span>],
                ].map(([label, val]) => (
                  <div key={String(label)}>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>{label}</div>
                    <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{val}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </Modal>
      )}

      {importOpen && (
        <CoopImportModal
          pharmaTenantId={pharmaTenantId}
          addToast={addToast}
          onClose={() => setImportOpen(false)}
        />
      )}

      {/* 删除合作关系：单条（核对全称与信用代码；有任务记录时提示原因） */}
      {deleteRow && (
        <CoopDeleteModal
          providerName={deleteRow.providerName}
          uscc={deleteRow.uscc}
          rel={deleteRow.rel}
          verdict={deleteRow.verdict}
          varietyCount={deleteRow.varietyCount}
          contract={deleteRow.contract}
          error={deleteError}
          onClose={closeDelete}
          onConfirm={submitDelete}
        />
      )}

      {/* 删除合作关系：批量（勾选后进入；逐条判定，提交时再次校验） */}
      {batchRows && (
        <CoopBatchDeleteModal
          rows={batchRows}
          onClose={() => setBatchRows(null)}
          onSubmit={submitBatchDelete}
        />
      )}
    </div>
  );
}
