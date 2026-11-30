/**
 * 合作关系（药厂侧）：本药厂与各服务商的合作关系台账与生命周期控制。
 * - 主列表按服务商聚合（一家服务商一行，展示当前最新合作周期），历史终止周期收纳于详情弹窗；
 * - 所有核心业务字段独立成列（服务商名称 / 统一社会信用代码 / 准入来源 / 合作状态 / 品种授权状态 / 合作生效日期 / 最近变更时间 / 最近变更说明 / 操作），禁止混拼；
 * - 权限严格对齐 permissions.ts：edit=暂停/恢复/终止合作，approve=导入合作确认；
 * - 终止合作采用「影响盘点 + 强警示（思路 A）+ 手输「我已知悉」防误触」；终止后行内提供「重新发起准入」快捷入口。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Eye, KeyRound, Pause, Play, Plus, RefreshCw, ShieldX } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { StatusTag } from '../components/StatusTag';
import { usePermission } from '../context/PermissionContext';
import { useTaskData } from '../context/TaskDataContext';
import { subscribeTenantRegistry, tenantLoginAllowed } from '../data/tenantRegistry';
import {
  activeAuthSummaryOfRelationship,
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  latestRelationshipsOfPharma,
  pauseRelationship,
  relationshipHistoryBetween,
  relationshipSourceLabel,
  resumeRelationship,
  subscribeCooperation,
  tenantNameOf,
  terminateRelationship,
  type ProviderPharmaRelationship,
} from '../data/cooperationModel';
import type { NavigateFn } from '../types';
import type { ToastMessage } from '../components/Toast';
import { ComposeTaskModal, usccOfProvider } from './vendor-management/parts';
import { Field, InfoBanner, inputStyle, tdStyle, thStyle } from './permUi';
import { CoopImportModal } from './CoopImportModal';

const mono = "'JetBrains Mono', monospace";
const TERMINATE_CONFIRM_PHRASE = '我已知悉';
const SERVICE_PAUSED_TIP = '对方平台服务已暂停，暂无法承接业务或恢复合作';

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

const LOG_ACTION_LABEL: Record<string, string> = {
  created: '建立合作',
  paused: '暂停合作',
  resumed: '恢复合作',
  terminated: '终止合作',
};

function statusLabelOf(status: ProviderPharmaRelationship['status']): '合作中' | '已暂停' | '已终止' {
  return status === 'active' ? '合作中' : status === 'paused' ? '已暂停' : '已终止';
}

export function PharmaCooperation({ addToast, navigate }: Props) {
  const { principal, can, previewReadOnly, logAudit } = usePermission();
  const { tasks } = useTaskData();
  const pharmaTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const pharmaName = principal.realm === 'TENANT' ? principal.tenantName : '';

  const [coopRev, bump] = useState(0);
  useEffect(() => subscribeCooperation(() => bump((x) => x + 1)), []);
  const [tenantRev, bumpTenant] = useState(0);
  useEffect(() => subscribeTenantRegistry(() => bumpTenant((x) => x + 1)), []);

  // 权限键严格对齐 permissions.ts：edit = 暂停/恢复/终止合作；approve = 导入合作确认；发起准入需同时具备 create 与 approve
  const canLifecycle = can('pharma-cooperation', 'edit') && !previewReadOnly;
  const canImport = can('pharma-cooperation', 'approve') && !previewReadOnly;
  const canReapply = can('vendor-access', 'create') && can('vendor-access', 'approve') && !previewReadOnly;

  const [filters, setFilters] = useState<Record<string, string>>({ kw: '', status: '', source: '', authState: '' });
  const [applied, setApplied] = useState<Record<string, string>>({ kw: '', status: '', source: '', authState: '' });

  const [op, setOp] = useState<{
    kind: 'pause' | 'resume' | 'terminate';
    rel: ProviderPharmaRelationship;
    providerName: string;
    reason: string;
    confirmText: string;
    error: string;
  } | null>(null);
  const [detailProviderId, setDetailProviderId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [reapplyOpen, setReapplyOpen] = useState(false);

  const allRows = useMemo(() => {
    void coopRev;
    void tenantRev;
    return latestRelationshipsOfPharma(pharmaTenantId).map((rel) => {
      const providerName = tenantNameOf(rel.providerTenantId);
      const uscc = usccOfProvider(rel.providerTenantId) ?? '';
      const activeAuths = activeAuthSummaryOfRelationship(rel.id);
      const varietyCount = activeAuths.varieties.length;
      const tenantActive = tenantLoginAllowed(rel.providerTenantId);
      const lastChangedAt = rel.lastChangedAt ?? rel.terminatedAt ?? rel.pausedAt ?? '';
      const lastChangedReason =
        rel.lastChangedReason ??
        (rel.status === 'terminated' ? rel.terminatedReason : rel.status === 'paused' ? rel.pausedReason : '') ??
        '';
      return {
        rel,
        providerName,
        uscc,
        source: rel.source ?? 'access',
        varietyCount,
        tenantActive,
        lastChangedAt,
        lastChangedReason,
      };
    });
  }, [pharmaTenantId, coopRev, tenantRev]);

  const filteredRows = useMemo(() => {
    const kw = (applied.kw ?? '').trim().toLowerCase();
    return allRows.filter((item) => {
      if (kw && !`${item.providerName} ${item.uscc}`.toLowerCase().includes(kw)) return false;
      if (applied.status && item.rel.status !== applied.status) return false;
      if (applied.source && item.source !== applied.source) return false;
      if (applied.authState === 'granted' && (item.rel.status === 'terminated' || item.varietyCount === 0)) return false;
      if (applied.authState === 'missing' && (item.rel.status === 'terminated' || item.varietyCount > 0)) return false;
      return true;
    });
  }, [allRows, applied]);

  const stats = useMemo(() => {
    const active = allRows.filter((r) => r.rel.status === 'active').length;
    const paused = allRows.filter((r) => r.rel.status === 'paused').length;
    const terminated = allRows.filter((r) => r.rel.status === 'terminated').length;
    return { total: allRows.length, active, paused, terminated };
  }, [allRows]);

  /** 终止前影响盘点（思路 A：只读汇总，强警示不硬拦截） */
  const terminateImpact = useMemo(() => {
    if (!op || op.kind !== 'terminate') return null;
    const activeAuthCount = authorizationsOfRelationship(op.rel.id).filter((a) => {
      const rt = businessAuthRuntimeStatus(a);
      return rt === 'active' || rt === 'pending';
    }).length;
    const providerTasks = tasks.filter((t) => t.holderPharma === pharmaName && t.provider === op.providerName);
    const ongoingTaskCount = providerTasks.filter((t) => t.taskStatus === '待确认' || t.taskStatus === '执行中').length;
    const unsettledTaskCount = providerTasks.filter(
      (t) => t.taskStatus !== '已结算' && (t.reconStatus === '对账中' || t.taskStatus === '执行中'),
    ).length;
    return { activeAuthCount, ongoingTaskCount, unsettledTaskCount };
  }, [op, tasks, pharmaName]);

  function goBusinessAuth(providerTenantId: string) {
    if (!navigate) {
      addToast({ type: 'info', title: '请前往「合作与授权 › 业务授权」', description: '在左侧选择对应服务商维护业务授权。' });
      return;
    }
    navigate('variety-auth', { businessAuthProviderTenantId: providerTenantId });
  }

  function submitOp() {
    if (!op) return;
    if (!op.reason.trim()) {
      setOp({ ...op, error: '请填写原因（对外展示文案）' });
      return;
    }
    if (op.kind === 'terminate' && op.confirmText.trim() !== TERMINATE_CONFIRM_PHRASE) {
      setOp({ ...op, error: `请输入「${TERMINATE_CONFIRM_PHRASE}」以确认终止合作` });
      return;
    }
    const actor = principal.name;
    const result =
      op.kind === 'pause'
        ? pauseRelationship(op.rel.id, op.reason.trim(), actor)
        : op.kind === 'resume'
          ? resumeRelationship(op.rel.id, op.reason.trim(), actor)
          : terminateRelationship(op.rel.id, op.reason.trim(), actor);
    if (!result.ok) {
      setOp({ ...op, error: result.error || '操作失败' });
      return;
    }
    for (const a of result.audits) {
      logAudit({
        module: '合作关系',
        action: { pause: '暂停合作', resume: '恢复合作', terminate: '终止合作' }[op.kind],
        target: a.target,
        resource: `cooperation.${op.kind}`,
        reason: a.detail ?? op.reason.trim(),
      });
    }
    addToast({
      type: 'success',
      title: { pause: '合作已暂停', resume: '合作已恢复', terminate: '合作已终止' }[op.kind],
      description:
        op.kind === 'terminate'
          ? `${op.providerName} 合作已终止，全部业务授权已同步撤销；如需再次合作可通过「重新发起准入」重建。`
          : `${op.providerName} · ${result.audits[0]?.reasonCode ?? ''}`,
    });
    setOp(null);
  }

  const detailRow = detailProviderId ? allRows.find((r) => r.rel.providerTenantId === detailProviderId) ?? null : null;
  const detailHistory = useMemo(() => {
    void coopRev;
    return detailProviderId ? relationshipHistoryBetween(pharmaTenantId, detailProviderId) : [];
  }, [pharmaTenantId, detailProviderId, coopRev]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="合作关系"
        description={`管理「${pharmaName}」与各服务商的合作生命周期（一家服务商一行，展示当前最新合作周期）。品种/项目/区域资格在「业务授权」维护。`}
        actions={
          canImport ? (
            <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setImportOpen(true)}>
              新增外部已准入合作
            </Button>
          ) : undefined
        }
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <div style={{ marginBottom: 12 }}>
          <InfoBanner>
            合作关系控制是否允许开展新业务：暂停后禁止发新任务、新增授权与新拜访，服务商可继续完成在途任务收尾与结算；终止后将自动撤销全部业务授权，服务商仅保留历史数据只读与导出权限。
          </InfoBanner>
        </div>

        <FilterBar
          fields={[
            { id: 'kw', label: '服务商', type: 'text', placeholder: '服务商名称 / 统一社会信用代码', width: 240 },
            {
              id: 'status',
              label: '合作状态',
              type: 'select',
              options: [
                { value: '', label: '全部状态' },
                { value: 'active', label: '合作中' },
                { value: 'paused', label: '已暂停' },
                { value: 'terminated', label: '已终止' },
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
            const empty = { kw: '', status: '', source: '', authState: '' };
            setFilters(empty);
            setApplied(empty);
          }}
          stats={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-12)', color: '#667085' }}>
              <span>共 <strong style={{ color: 'var(--color-text-1)', fontFamily: mono }}>{filteredRows.length}</strong> / {stats.total} 家</span>
              <span>合作中 <strong style={{ color: '#248A5A', fontFamily: mono }}>{stats.active}</strong></span>
              <span>已暂停 <strong style={{ color: '#C77A16', fontFamily: mono }}>{stats.paused}</strong></span>
              <span>已终止 <strong style={{ color: '#C73A3A', fontFamily: mono }}>{stats.terminated}</strong></span>
            </span>
          }
        />

        <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
          {allRows.length === 0 ? (
            <EmptyState
              title="暂无合作关系"
              description="服务商通过「服务商准入」审核后自动进入本台账，或点击右上角「新增外部已准入合作」直接建联。"
            />
          ) : filteredRows.length === 0 ? (
            <EmptyState title="没有符合筛选条件的合作关系" description="调整搜索关键词或筛选条件后重试。" />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1180 }}>
                <thead>
                  <tr>
                    {[
                      '服务商名称',
                      '统一社会信用代码',
                      '准入来源',
                      '合作状态',
                      '品种授权状态',
                      '合作生效日期',
                      '最近变更时间',
                      '最近变更说明',
                      '操作',
                    ].map((h) => (
                      <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((item) => {
                    const { rel, providerName, uscc, source, varietyCount, tenantActive, lastChangedAt, lastChangedReason } = item;
                    return (
                      <tr key={rel.id}>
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
                            {rel.status !== 'terminated' && !tenantActive && <PlatformAbnormalTag />}
                          </div>
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          {rel.status === 'terminated' ? (
                            <span style={{ color: '#9CA3AF' }}>—</span>
                          ) : varietyCount > 0 ? (
                            <span style={{ color: '#248A5A', fontWeight: 500 }}>已授权 {varietyCount} 项</span>
                          ) : (
                            <span style={{ color: '#C77A16', fontWeight: 500 }}>待配置</span>
                          )}
                        </td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>
                          {rel.effectiveFrom}
                        </td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', color: '#667085', whiteSpace: 'nowrap' }}>
                          {lastChangedAt || '—'}
                        </td>
                        <td style={{ ...tdStyle, maxWidth: 240, color: rel.status === 'terminated' ? '#C73A3A' : rel.status === 'paused' ? '#C77A16' : '#475467' }}>
                          {lastChangedReason || <span style={{ color: '#9CA3AF' }}>—</span>}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => setDetailProviderId(rel.providerTenantId)}>
                              详情
                            </Button>
                            {rel.status !== 'terminated' && (
                              <Button variant="ghost" size="sm" icon={<KeyRound size={13} />} onClick={() => goBusinessAuth(rel.providerTenantId)}>
                                业务授权
                              </Button>
                            )}
                            {canLifecycle && rel.status === 'active' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Pause size={13} />}
                                onClick={() => setOp({ kind: 'pause', rel, providerName, reason: '', confirmText: '', error: '' })}
                              >
                                暂停
                              </Button>
                            )}
                            {canLifecycle && rel.status === 'paused' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Play size={13} />}
                                disabled={!tenantActive}
                                title={tenantActive ? undefined : SERVICE_PAUSED_TIP}
                                onClick={() => setOp({ kind: 'resume', rel, providerName, reason: '', confirmText: '', error: '' })}
                              >
                                恢复
                              </Button>
                            )}
                            {canLifecycle && rel.status !== 'terminated' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<ShieldX size={13} />}
                                onClick={() => setOp({ kind: 'terminate', rel, providerName, reason: '', confirmText: '', error: '' })}
                              >
                                终止
                              </Button>
                            )}
                            {rel.status === 'terminated' && canReapply && (
                              <Button
                                variant="outline"
                                size="sm"
                                icon={<RefreshCw size={13} />}
                                onClick={() => setReapplyOpen(true)}
                              >
                                重新发起准入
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

      {/* 暂停 / 恢复 / 终止弹窗 */}
      {op && (
        <Modal
          open
          title={{ pause: '暂停合作', resume: '恢复合作', terminate: '终止合作' }[op.kind]}
          onClose={() => setOp(null)}
          width={560}
          footer={
            <>
              <Button variant="outline" onClick={() => setOp(null)}>取消</Button>
              <Button
                variant={op.kind === 'terminate' ? 'danger' : 'primary'}
                disabled={op.kind === 'terminate' && op.confirmText.trim() !== TERMINATE_CONFIRM_PHRASE}
                onClick={submitOp}
              >
                {op.kind === 'terminate' ? '确认终止' : '确认'}
              </Button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 12 }}>
            {op.error && <div style={{ color: '#C73A3A', fontSize: 'var(--fs-13)' }}>{op.error}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '10px 12px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
              <div>
                <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>服务商名称</div>
                <strong>{op.providerName}</strong>
              </div>
              <div>
                <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>当前状态</div>
                <StatusTag status={statusLabelOf(op.rel.status)} size="sm" />
              </div>
            </div>

            {op.kind === 'terminate' && terminateImpact && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {[
                  { label: '生效业务授权', value: `${terminateImpact.activeAuthCount} 项`, hint: '将立即全部撤销', warn: terminateImpact.activeAuthCount > 0 },
                  { label: '进行中任务', value: `${terminateImpact.ongoingTaskCount} 个`, hint: '本厂单方收尾', warn: terminateImpact.ongoingTaskCount > 0 },
                  { label: '待结算任务', value: `${terminateImpact.unsettledTaskCount} 笔`, hint: '请核对收尾方式', warn: terminateImpact.unsettledTaskCount > 0 },
                ].map((c) => (
                  <div key={c.label} style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${c.warn ? '#F5D99A' : 'var(--color-border)'}`, background: c.warn ? '#FEF8EE' : '#fff' }}>
                    <div style={{ fontSize: 'var(--fs-11)', color: '#667085' }}>{c.label}</div>
                    <div style={{ fontSize: 'var(--fs-16)', fontWeight: 700, fontFamily: mono, color: c.warn ? '#C77A16' : 'var(--color-text-1)', marginTop: 2 }}>{c.value}</div>
                    <div style={{ fontSize: 'var(--fs-11)', color: '#98A2B3', marginTop: 2 }}>{c.hint}</div>
                  </div>
                ))}
              </div>
            )}

            <InfoBanner tone={op.kind === 'terminate' ? 'danger' : 'warning'}>
              {op.kind === 'terminate' ? (
                <>
                  终止后将<strong>立即撤销该关系下全部有效业务授权</strong>，禁止一切新增与收尾写操作，服务商仅保留历史业务数据的只读与导出权限；如仍有未结清任务需要对方在线配合收尾，建议先「暂停合作」待结清后再终止。
                  {terminateImpact && terminateImpact.unsettledTaskCount > 0 && (
                    <div style={{ marginTop: 6, fontWeight: 600 }}>
                      提醒：当前仍有 {terminateImpact.unsettledTaskCount} 笔待结算任务，如仍需服务商在线配合收尾，建议先「暂停合作」待结清后再终止。
                    </div>
                  )}
                </>
              ) : op.kind === 'pause' ? (
                '暂停后将禁止向该服务商发新任务和新增业务授权，服务商亦不可承接新任务或新增拜访；在途任务可继续推进验收与结算，历史数据可正常查阅。暂停期间仍可在「业务授权」撤销既有授权。'
              ) : (
                '恢复合作后，既有未被撤销且在有效期内的业务授权将自动恢复生效。'
              )}
            </InfoBanner>

            <Field label="变更原因" required hint="只填适合对外展示的文案（记入合作变更记录与审计日志）">
              <textarea
                value={op.reason}
                onChange={(e) => setOp({ ...op, reason: e.target.value, error: '' })}
                rows={2}
                style={{ ...inputStyle, height: 'auto', padding: 10, resize: 'vertical' }}
                placeholder={op.kind === 'terminate' ? '例如：年度推广合作协议到期终止' : op.kind === 'pause' ? '例如：合作协议待续签' : '例如：已完成合规整改，恢复合作'}
              />
            </Field>

            {op.kind === 'terminate' && (
              <Field label={`二次确认（请手动输入「${TERMINATE_CONFIRM_PHRASE}」）`} required>
                <input
                  value={op.confirmText}
                  onChange={(e) => setOp({ ...op, confirmText: e.target.value, error: '' })}
                  style={inputStyle}
                  placeholder={`请输入：${TERMINATE_CONFIRM_PHRASE}`}
                />
              </Field>
            )}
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
          footer={
            <>
              <Button variant="outline" onClick={() => setDetailProviderId(null)}>关闭</Button>
              {detailRow.rel.status !== 'terminated' && (
                <Button
                  variant="primary"
                  icon={<KeyRound size={14} />}
                  onClick={() => {
                    const pid = detailRow.rel.providerTenantId;
                    setDetailProviderId(null);
                    goBusinessAuth(pid);
                  }}
                >
                  前往业务授权
                </Button>
              )}
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {detailRow.rel.status !== 'terminated' && !detailRow.tenantActive && (
              <InfoBanner tone="danger">{SERVICE_PAUSED_TIP}</InfoBanner>
            )}

            {/* 一、基础信息（独立字段格） */}
            <section>
              <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>① 合作基础信息</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, padding: 14, borderRadius: 8, border: '1px solid var(--color-border)', background: '#FAFBFC', fontSize: 'var(--fs-13)' }}>
                {[
                  ['服务商名称', detailRow.providerName],
                  ['统一社会信用代码', <span style={{ fontFamily: mono }}>{detailRow.uscc || '—'}</span>],
                  ['准入来源', relationshipSourceLabel(detailRow.rel.source)],
                  [
                    '当前合作状态',
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <StatusTag status={statusLabelOf(detailRow.rel.status)} size="sm" />
                      {detailRow.rel.status !== 'terminated' && !detailRow.tenantActive && <PlatformAbnormalTag />}
                    </div>,
                  ],
                  ['合作生效日期', <span style={{ fontFamily: mono }}>{detailRow.rel.effectiveFrom}</span>],
                  ['有效品种授权', detailRow.rel.status === 'terminated' ? '—' : detailRow.varietyCount > 0 ? `${detailRow.varietyCount} 项` : '待配置'],
                  ['最近业务使用', <span style={{ fontFamily: mono }}>{detailRow.rel.lastUsedAt ?? '—'}</span>],
                ].map(([label, val]) => (
                  <div key={String(label)}>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>{label}</div>
                    <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{val}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* 二、外部准入留档信息 */}
            {detailRow.rel.source === 'manual' && (
              <section>
                <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>② 外部准入留档信息</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, padding: 14, borderRadius: 8, border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
                  <div>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>导入批次号</div>
                    <div style={{ fontFamily: mono }}>{detailRow.rel.importMeta?.importBatchId ?? '—'}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>导入时间</div>
                    <div style={{ fontFamily: mono }}>{detailRow.rel.importMeta?.importedAt ?? '—'}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>导入操作人</div>
                    <div>{detailRow.rel.importMeta?.importedBy ?? '—'}</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>外部准入声明</div>
                    <div style={{ fontSize: 'var(--fs-12)', color: '#475467', lineHeight: 1.6 }}>
                      {detailRow.rel.importMeta?.declaration ?? '—'}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 三、状态变更记录 */}
            <section>
              <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>
                {detailRow.rel.source === 'manual' ? '③' : '②'} 合作周期与状态变更记录
              </h4>
              <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      {['合作周期', '准入来源', '周期状态', '生效日期', '变更时间', '说明'].map((h) => (
                        <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {detailHistory.map((h, idx) => (
                      <tr key={h.id}>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap', fontWeight: 600 }}>
                          {idx === 0 ? '当前周期' : `历史周期 #${detailHistory.length - idx}`}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{relationshipSourceLabel(h.source)}</td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}><StatusTag status={statusLabelOf(h.status)} size="sm" /></td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>{h.effectiveFrom}</td>
                        <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>
                          {h.lastChangedAt ?? h.terminatedAt ?? h.pausedAt ?? '—'}
                        </td>
                        <td style={{ ...tdStyle, fontSize: 'var(--fs-12)', color: '#475467' }}>
                          {h.lastChangedReason ?? h.terminatedReason ?? h.pausedReason ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(detailRow.rel.statusLogs?.length ?? 0) > 0 && (
                <div style={{ marginTop: 10, border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ padding: '7px 12px', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#667085' }}>
                    当前周期操作流水
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {['操作动作', '操作时间', '操作人', '原因说明'].map((h) => (
                          <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detailRow.rel.statusLogs!.map((log, i) => (
                        <tr key={`${log.at}-${i}`}>
                          <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>{LOG_ACTION_LABEL[log.action] ?? log.action}</td>
                          <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>{log.at}</td>
                          <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{log.actor}</td>
                          <td style={{ ...tdStyle, fontSize: 'var(--fs-12)', color: '#475467' }}>{log.reason ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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

      {reapplyOpen && (
        <ComposeTaskModal
          pharmaName={pharmaName}
          addToast={addToast}
          onClose={() => setReapplyOpen(false)}
        />
      )}
    </div>
  );
}
