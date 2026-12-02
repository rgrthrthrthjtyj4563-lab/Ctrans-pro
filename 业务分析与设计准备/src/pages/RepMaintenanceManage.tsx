import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  Plus,
  QrCode,
  Search,
  Smartphone,
  Users,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MetricCard } from '../components/MetricCard';
import { Button } from '../components/Button';
import { StatusTag, Tag } from '../components/StatusTag';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { usePermission } from '../context/PermissionContext';
import type { ToastMessage } from '../components/Toast';
import { tdStyle, thStyle } from './permUi';
import {
  createSeedState,
  formatDateTime,
  getBatchStatus,
  isBatchAvailable,
  maskPhone,
  type InviteBatch,
  type RepApplication,
} from './rep-maintenance/repMaintenanceData';
import { InviteBatchModal } from './rep-maintenance/InviteBatchModal';
import { BatchDetailDrawer } from './rep-maintenance/BatchDetailDrawer';
import {
  MiniProgramSimulator,
  type MiniProgramLaunchTarget,
} from './rep-maintenance/MiniProgramSimulator';

type ActiveTab = 'roster' | 'review' | 'batches';
type ReviewStateFilter = '待审核' | '全部' | '已通过' | '已驳回';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
}

export function RepMaintenanceManage({ addToast }: Props) {
  const { principal } = usePermission();
  const providerName = principal.realm === 'TENANT' ? principal.tenantName : '当前服务提供方';
  const operatorName = principal.name || '企业管理员';

  const initial = useMemo(() => createSeedState(operatorName), [operatorName]);
  const [batches, setBatches] = useState<InviteBatch[]>(initial.batches);
  const [applications, setApplications] = useState<RepApplication[]>(initial.applications);

  // 一级页面默认展示「代表名册」数据视图
  const [activeTab, setActiveTab] = useState<ActiveTab>('roster');

  // 筛选与搜索状态
  const [rosterKeyword, setRosterKeyword] = useState('');
  const [rosterBatchFilter, setRosterBatchFilter] = useState<string>('all');
  const [reviewBatchFilter, setReviewBatchFilter] = useState<string>('all');
  const [reviewStateFilter, setReviewStateFilter] = useState<ReviewStateFilter>('待审核');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // 弹窗与抽屉状态
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [detailBatchCode, setDetailBatchCode] = useState<string | null>(null);
  const [closeConfirmBatch, setCloseConfirmBatch] = useState<InviteBatch | null>(null);

  // 驳回弹窗状态（支持单人或批量）
  const [rejectTargetIds, setRejectTargetIds] = useState<string[]>([]);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  // 小程序模拟器状态
  const [miniOpen, setMiniOpen] = useState(false);
  const [miniTarget, setMiniTarget] = useState<MiniProgramLaunchTarget | null>(null);

  const batchMap = useMemo(() => {
    const m = new Map<string, InviteBatch>();
    for (const b of batches) m.set(b.code, b);
    return m;
  }, [batches]);

  const rosterList = useMemo(
    () => applications.filter((a) => a.state === '已通过'),
    [applications],
  );
  const pendingList = useMemo(
    () => applications.filter((a) => a.state === '待审核'),
    [applications],
  );
  const activeBatchCount = useMemo(
    () => batches.filter((b) => isBatchAvailable(b)).length,
    [batches],
  );

  // 过滤后的代表名册
  const filteredRoster = useMemo(() => {
    const kw = rosterKeyword.trim().toLowerCase();
    return rosterList.filter((item) => {
      if (rosterBatchFilter !== 'all' && item.batchCode !== rosterBatchFilter) return false;
      if (!kw) return true;
      return item.name.toLowerCase().includes(kw) || item.phone.includes(kw);
    });
  }, [rosterList, rosterKeyword, rosterBatchFilter]);

  // 过滤后的审核列表
  const filteredReview = useMemo(() => {
    return applications.filter((item) => {
      if (reviewBatchFilter !== 'all' && item.batchCode !== reviewBatchFilter) return false;
      if (reviewStateFilter !== '全部' && item.state !== reviewStateFilter) return false;
      return true;
    });
  }, [applications, reviewBatchFilter, reviewStateFilter]);

  const selectableReviewIds = useMemo(
    () => filteredReview.filter((a) => a.state === '待审核').map((a) => a.id),
    [filteredReview],
  );
  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => selectableReviewIds.includes(id)),
    [selectedIds, selectableReviewIds],
  );

  const detailBatch = detailBatchCode ? batchMap.get(detailBatchCode) ?? null : null;

  function openMiniProgram(target?: Omit<MiniProgramLaunchTarget, 'seq'>) {
    setMiniOpen(true);
    setMiniTarget({
      ...(target ?? {}),
      seq: Date.now() + Math.random(),
    });
  }

  function handleCopyCode(code: string) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    addToast({
      type: 'success',
      title: `已复制邀请码 ${code}`,
      description: '可发送给受邀专员在小程序输入或扫码验证。',
    });
  }

  function handleCreateBatch(payload: {
    name: string;
    phones: string[];
    durationHours: number;
  }): InviteBatch {
    const now = Date.now();
    const nextNo = 6101 + batches.length;
    const newBatch: InviteBatch = {
      code: `HD${nextNo}`,
      name: payload.name,
      phones: payload.phones,
      createdAt: now,
      expiresAt: now + payload.durationHours * 3600 * 1000,
      closed: false,
      createdBy: operatorName,
    };
    setBatches((prev) => [newBatch, ...prev]);
    addToast({
      type: 'success',
      title: `邀请批次「${newBatch.name}」已创建`,
      description: `共用邀请码 ${newBatch.code}，共 ${newBatch.phones.length} 个受邀手机号。`,
    });
    return newBatch;
  }

  function handleConfirmCloseBatch() {
    if (!closeConfirmBatch) return;
    const target = closeConfirmBatch;
    setBatches((prev) =>
      prev.map((b) => (b.code === target.code ? { ...b, closed: true } : b)),
    );
    setCloseConfirmBatch(null);
    addToast({
      type: 'info',
      title: `已关闭邀请批次「${target.name}」`,
      description: `邀请码 ${target.code} 已停用，专员无法再使用该码提交新申请。`,
    });
  }

  /** 小程序端提交加入申请（重复提交同一企业自动回到已有申请） */
  function handleSubmitApplication(payload: {
    batchCode: string;
    phone: string;
    name: string;
  }): { application: RepApplication; existed: boolean } {
    const existing = applications.find((a) => a.phone === payload.phone);
    if (existing) {
      return { application: existing, existed: true };
    }
    const created: RepApplication = {
      id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      phone: payload.phone,
      name: payload.name,
      batchCode: payload.batchCode,
      state: '待审核',
      submittedAt: Date.now(),
    };
    setApplications((prev) => [created, ...prev]);
    addToast({
      type: 'info',
      title: `收到新入驻申请：${created.name}`,
      description: `来自批次 ${created.batchCode}，可在「申请审核」中处理。`,
    });
    return { application: created, existed: false };
  }

  function handleApprove(ids: string[]) {
    if (ids.length === 0) return;
    const now = Date.now();
    setApplications((prev) =>
      prev.map((a) =>
        ids.includes(a.id) && a.state === '待审核'
          ? { ...a, state: '已通过', reviewedAt: now, rejectReason: undefined }
          : a,
      ),
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    addToast({
      type: 'success',
      title: `已通过 ${ids.length} 位专员的入驻申请`,
      description: '已自动加入「代表名册」，专员现可从小程序进入企业空间。',
    });
  }

  function openRejectModal(ids: string[]) {
    if (ids.length === 0) return;
    setRejectTargetIds(ids);
    setRejectReason('');
    setRejectError('');
  }

  function handleConfirmReject() {
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectError('请填写专员可见的驳回原因。');
      return;
    }
    const now = Date.now();
    const ids = rejectTargetIds;
    setApplications((prev) =>
      prev.map((a) =>
        ids.includes(a.id) && a.state === '待审核'
          ? { ...a, state: '已驳回', reviewedAt: now, rejectReason: reason }
          : a,
      ),
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    setRejectTargetIds([]);
    setRejectReason('');
    addToast({
      type: 'warning',
      title: `已驳回 ${ids.length} 条申请`,
      description: '驳回原因已同步至专员小程序端，且不开放企业空间入口。',
    });
  }

  function handleGoReviewBatch(batchCode: string) {
    setReviewBatchFilter(batchCode);
    setReviewStateFilter('待审核');
    setActiveTab('review');
  }

  function toggleSelectAll(checked: boolean) {
    setSelectedIds(checked ? selectableReviewIds : []);
  }

  function toggleSelectOne(id: string, checked: boolean) {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id),
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="代表维护管理"
        description={`「${providerName}」服务专员名单邀请、入驻申请审核与在册代表名册管理。`}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Smartphone size={14} />}
              onClick={() => openMiniProgram()}
            >
              模拟专员小程序
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={14} />}
              onClick={() => setInviteModalOpen(true)}
            >
              邀请代表
            </Button>
          </>
        }
        tabs={[
          { id: 'roster', label: '代表名册', count: rosterList.length },
          {
            id: 'review',
            label: '申请审核',
            count: pendingList.length,
            dot: pendingList.length > 0,
          },
          { id: 'batches', label: '邀请批次', count: batches.length },
        ]}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as ActiveTab)}
      />

      <div
        style={{
          flex: 1,
          overflow: 'auto',
          padding: 16,
          paddingRight: miniOpen ? 412 : 16,
          transition: 'padding-right 180ms ease',
        }}
      >
        {/* 顶部 3 张轻量概览指标卡 */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <MetricCard
            compact
            title="在册代表"
            value={rosterList.length}
            unit="人"
            subtitle="审核通过且已开通企业空间"
            icon={Users}
            onClick={() => setActiveTab('roster')}
          />
          <MetricCard
            compact
            title="待审核申请"
            value={pendingList.length}
            unit="条"
            subtitle={pendingList.length > 0 ? '点击前往批量审核' : '当前无待处理申请'}
            icon={ClipboardCheck}
            urgency={pendingList.length > 0 ? 'warning' : 'normal'}
            accentPosition="left"
            onClick={() => {
              setReviewStateFilter('待审核');
              setActiveTab('review');
            }}
          />
          <MetricCard
            compact
            title="进行中邀请批次"
            value={activeBatchCount}
            unit="批"
            subtitle={`累计已发起 ${batches.length} 个邀请批次`}
            icon={QrCode}
            onClick={() => setActiveTab('batches')}
          />
        </div>

        {/* Tab 1: 代表名册（默认数据展示页） */}
        {activeTab === 'roster' && (
          <div style={{ background: '#FFFFFF', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: 240 }}>
                  <Search
                    size={14}
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }}
                  />
                  <input
                    type="text"
                    value={rosterKeyword}
                    onChange={(e) => setRosterKeyword(e.target.value)}
                    placeholder="搜索专员姓名或手机号"
                    style={{
                      width: '100%',
                      height: 32,
                      padding: '0 10px 0 30px',
                      borderRadius: 6,
                      border: '1px solid var(--color-border-strong)',
                      fontSize: 'var(--fs-13)',
                    }}
                  />
                </div>
                <select
                  aria-label="按邀请批次筛选"
                  value={rosterBatchFilter}
                  onChange={(e) => setRosterBatchFilter(e.target.value)}
                  style={{
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: '1px solid var(--color-border-strong)',
                    fontSize: 'var(--fs-13)',
                    background: '#FFFFFF',
                  }}
                >
                  <option value="all">全部邀请批次</option>
                  {batches.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}（{b.code}）
                    </option>
                  ))}
                </select>
              </div>
              <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>
                共 {filteredRoster.length} 位在册代表
              </span>
            </div>

            {filteredRoster.length === 0 ? (
              <EmptyState
                title="暂无在册代表"
                description="点击右上角「邀请代表」发出名单邀请，专员提交并审核通过后将自动进入本名册。"
              />
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>专员姓名</th>
                    <th style={thStyle}>手机号</th>
                    <th style={thStyle}>来源批次</th>
                    <th style={thStyle}>入册时间</th>
                    <th style={thStyle}>空间状态</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((item) => {
                    const batch = batchMap.get(item.batchCode);
                    return (
                      <tr key={item.id}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{item.name}</td>
                        <td style={tdStyle} className="font-mono-nums">
                          {maskPhone(item.phone)}
                        </td>
                        <td style={tdStyle}>
                          <div>{batch?.name ?? item.batchCode}</div>
                          <div className="font-mono-nums" style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF' }}>
                            {item.batchCode}
                          </div>
                        </td>
                        <td style={tdStyle} className="font-mono-nums">
                          {formatDateTime(item.reviewedAt ?? item.submittedAt)}
                        </td>
                        <td style={tdStyle}>
                          <StatusTag status="已通过" size="sm" />
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Smartphone size={14} />}
                            onClick={() =>
                              openMiniProgram({
                                applicationPhone: item.phone,
                                openSpace: true,
                              })
                            }
                          >
                            查看小程序空间
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: 申请审核 */}
        {activeTab === 'review' && (
          <div style={{ background: '#FFFFFF', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <select
                  aria-label="按批次筛选申请"
                  value={reviewBatchFilter}
                  onChange={(e) => {
                    setReviewBatchFilter(e.target.value);
                    setSelectedIds([]);
                  }}
                  style={{
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: '1px solid var(--color-border-strong)',
                    fontSize: 'var(--fs-13)',
                    background: '#FFFFFF',
                  }}
                >
                  <option value="all">全部邀请批次</option>
                  {batches.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}（{b.code}）
                    </option>
                  ))}
                </select>

                <div style={{ display: 'inline-flex', border: '1px solid var(--color-border)', borderRadius: 6, overflow: 'hidden' }}>
                  {(['待审核', '全部', '已通过', '已驳回'] as ReviewStateFilter[]).map((st) => {
                    const active = reviewStateFilter === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setReviewStateFilter(st);
                          setSelectedIds([]);
                        }}
                        style={{
                          padding: '5px 10px',
                          fontSize: 'var(--fs-12)',
                          fontWeight: active ? 600 : 400,
                          border: 'none',
                          cursor: 'pointer',
                          background: active ? 'var(--color-brand-subtle)' : '#FFFFFF',
                          color: active ? 'var(--color-brand)' : '#667085',
                        }}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              {effectiveSelectedIds.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>
                    已选 <strong>{effectiveSelectedIds.length}</strong> 人
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<CheckCircle2 size={14} />}
                    onClick={() => handleApprove(effectiveSelectedIds)}
                  >
                    批量通过所选
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<XCircle size={14} />}
                    style={{ color: '#C73A3A', borderColor: '#F3B4B4' }}
                    onClick={() => openRejectModal(effectiveSelectedIds)}
                  >
                    批量驳回所选
                  </Button>
                </div>
              )}
            </div>

            {filteredReview.length === 0 ? (
              <EmptyState
                title={reviewStateFilter === '待审核' ? '暂无待审核申请' : '暂无符合条件的申请记录'}
                description="专员在小程序扫码并提交加入申请后，将实时出现在此列表供单人或批量审核。"
              />
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: 40 }}>
                      {selectableReviewIds.length > 0 && (
                        <input
                          type="checkbox"
                          aria-label="全选本页待审申请"
                          checked={
                            selectableReviewIds.length > 0 &&
                            effectiveSelectedIds.length === selectableReviewIds.length
                          }
                          onChange={(e) => toggleSelectAll(e.target.checked)}
                        />
                      )}
                    </th>
                    <th style={thStyle}>专员姓名</th>
                    <th style={thStyle}>手机号</th>
                    <th style={thStyle}>邀请批次</th>
                    <th style={thStyle}>提交时间</th>
                    <th style={thStyle}>审核状态</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReview.map((item) => {
                    const batch = batchMap.get(item.batchCode);
                    const isPending = item.state === '待审核';
                    const checked = effectiveSelectedIds.includes(item.id);
                    return (
                      <tr key={item.id}>
                        <td style={tdStyle}>
                          {isPending ? (
                            <input
                              type="checkbox"
                              aria-label={`选择 ${item.name}`}
                              checked={checked}
                              onChange={(e) => toggleSelectOne(item.id, e.target.checked)}
                            />
                          ) : null}
                        </td>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{item.name}</td>
                        <td style={tdStyle} className="font-mono-nums">
                          {maskPhone(item.phone)}
                        </td>
                        <td style={tdStyle}>
                          <div>{batch?.name ?? item.batchCode}</div>
                          <div className="font-mono-nums" style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF' }}>
                            {item.batchCode}
                          </div>
                        </td>
                        <td style={tdStyle} className="font-mono-nums">
                          {formatDateTime(item.submittedAt)}
                        </td>
                        <td style={tdStyle}>
                          <StatusTag status={item.state} size="sm" />
                          {item.state === '已驳回' && item.rejectReason && (
                            <div style={{ fontSize: 'var(--fs-12)', color: '#C73A3A', marginTop: 4 }}>
                              原因：{item.rejectReason}
                            </div>
                          )}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          {isPending ? (
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <Button
                                variant="ghost"
                                size="sm"
                                style={{ color: '#248A5A' }}
                                onClick={() => handleApprove([item.id])}
                              >
                                通过
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                style={{ color: '#C73A3A' }}
                                onClick={() => openRejectModal([item.id])}
                              >
                                驳回
                              </Button>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Smartphone size={14} />}
                              onClick={() =>
                                openMiniProgram({
                                  applicationPhone: item.phone,
                                  openSpace: false,
                                })
                              }
                            >
                              查看专员端状态
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 3: 邀请批次 */}
        {activeTab === 'batches' && (
          <div style={{ background: '#FFFFFF', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
            {batches.length === 0 ? (
              <EmptyState
                title="暂无邀请批次"
                description="点击右上角「邀请代表」，填写批次名称与受邀手机号即可生成共用邀请码。"
              />
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>批次名称 / 共用邀请码</th>
                    <th style={thStyle}>受邀人数与进度</th>
                    <th style={thStyle}>邀请状态</th>
                    <th style={thStyle}>有效期至</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => {
                    const status = getBatchStatus(b);
                    const available = isBatchAvailable(b);
                    const submittedCount = applications.filter((a) => a.batchCode === b.code).length;
                    const approvedCount = applications.filter(
                      (a) => a.batchCode === b.code && a.state === '已通过',
                    ).length;
                    return (
                      <tr key={b.code}>
                        <td style={tdStyle}>
                          <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{b.name}</div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <span className="font-mono-nums" style={{ fontSize: 'var(--fs-12)', color: '#667085' }}>
                              邀请码：{b.code}
                            </span>
                            <button
                              type="button"
                              title="复制邀请码"
                              aria-label={`复制邀请码 ${b.code}`}
                              onClick={() => handleCopyCode(b.code)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#6B7280',
                                cursor: 'pointer',
                                padding: 2,
                                display: 'inline-flex',
                              }}
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </td>
                        <td style={tdStyle}>
                          <div className="font-mono-nums" style={{ fontWeight: 500 }}>
                            {b.phones.length} 人
                          </div>
                          <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF' }}>
                            已申请 {submittedCount} · 已入册 {approvedCount}
                          </div>
                        </td>
                        <td style={tdStyle}>
                          <Tag
                            label={status}
                            color={status === '邀请中' ? 'brand' : 'default'}
                          />
                        </td>
                        <td style={tdStyle} className="font-mono-nums">
                          {formatDateTime(b.expiresAt)}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Eye size={14} />}
                              onClick={() => setDetailBatchCode(b.code)}
                            >
                              查看
                            </Button>
                            {available && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Smartphone size={14} />}
                                onClick={() => openMiniProgram({ batchCode: b.code })}
                              >
                                模拟扫码
                              </Button>
                            )}
                            {available && (
                              <Button
                                variant="ghost"
                                size="sm"
                                style={{ color: '#C73A3A' }}
                                onClick={() => setCloseConfirmBatch(b)}
                              >
                                关闭
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* 新建邀请弹窗 */}
      <InviteBatchModal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        onCreate={handleCreateBatch}
        onSimulateScan={(batch) => openMiniProgram({ batchCode: batch.code })}
        onCopyCode={handleCopyCode}
      />

      {/* 批次详情抽屉 */}
      <BatchDetailDrawer
        batch={detailBatch}
        applications={applications}
        onClose={() => setDetailBatchCode(null)}
        onSimulateScan={(batch) => openMiniProgram({ batchCode: batch.code })}
        onGoReview={handleGoReviewBatch}
        onRequestCloseBatch={(batch) => setCloseConfirmBatch(batch)}
        onCopyCode={handleCopyCode}
      />

      {/* 驳回原因弹窗（单人/批量共用） */}
      <Modal
        open={rejectTargetIds.length > 0}
        onClose={() => setRejectTargetIds([])}
        title={rejectTargetIds.length > 1 ? `批量驳回 ${rejectTargetIds.length} 条申请` : '驳回入驻申请'}
        titleNote="填写的驳回原因将直接展示在服务专员小程序端，且不开放企业空间入口"
        width={460}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" onClick={() => setRejectTargetIds([])}>
              取消
            </Button>
            <Button variant="danger" onClick={handleConfirmReject}>
              确认驳回
            </Button>
          </div>
        }
      >
        <div>
          <label
            htmlFor="rep-reject-reason"
            style={{ display: 'block', fontSize: 'var(--fs-13)', fontWeight: 600, marginBottom: 6 }}
          >
            驳回原因（专员可见） <span style={{ color: '#C73A3A' }}>*</span>
          </label>
          <textarea
            id="rep-reject-reason"
            rows={3}
            maxLength={120}
            value={rejectReason}
            onChange={(e) => {
              setRejectReason(e.target.value);
              if (rejectError) setRejectError('');
            }}
            placeholder="例如：姓名与培训名单不一致，请核对后联系管理员"
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--color-border-strong)',
              fontSize: 'var(--fs-13)',
              resize: 'vertical',
            }}
          />
          {rejectError && (
            <div role="alert" style={{ color: '#C73A3A', fontSize: 'var(--fs-12)', marginTop: 6 }}>
              {rejectError}
            </div>
          )}
        </div>
      </Modal>

      {/* 关闭批次二次确认 */}
      <ConfirmDialog
        open={Boolean(closeConfirmBatch)}
        title="确认关闭本批邀请？"
        description={
          closeConfirmBatch
            ? `关闭「${closeConfirmBatch.name}」（邀请码 ${closeConfirmBatch.code}）后，未提交的受邀专员将无法再使用该邀请码申请加入。`
            : ''
        }
        impact="已提交的待审核申请与已通过的在册代表不受影响。"
        confirmLabel="确认关闭"
        variant="danger"
        onConfirm={handleConfirmCloseBatch}
        onCancel={() => setCloseConfirmBatch(null)}
      />

      {/* 右侧可停靠服务专员小程序模拟器 */}
      <MiniProgramSimulator
        open={miniOpen}
        providerName={providerName}
        batches={batches}
        applications={applications}
        launchTarget={miniTarget}
        onClose={() => setMiniOpen(false)}
        onSubmitApplication={handleSubmitApplication}
        onGoReviewBatch={handleGoReviewBatch}
      />
    </div>
  );
}
