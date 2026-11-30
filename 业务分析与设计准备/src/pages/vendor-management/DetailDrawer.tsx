/**
 * 准入任务详情抽屉（2026-11-30 对齐《准入管理》4.6 / 4.9，双模式单滚动布局）
 * 仅被药厂侧「服务商准入」任务页挂载（合作关系页不经此抽屉）：
 * - 审核模式（审核中 + 审核权限）：审核摘要（只保留三行：服务提供商 / 当前状态 / 材料模板含版本快照，
 *   原「档案信息」整块已去掉）→ 资质材料逐项判定 → 核查清单 → 历史留痕；
 *   复审任务顶部提示「上轮通过项已预填结论（可改判），仅需裁决驳回项」；
 *   页脚按 R8 三阶段动态提示；驳回原因至少 5 字（R7）；驳回二次确认列出全部驳回项及原因（R10）。
 * - 查看模式（其余状态）：准入码横幅（待提交阶段 + 复制）、状态与状态说明、档案信息
 *   （药厂 / 服务商 / 模板及版本快照 / 各阶段时间，不展示准入有效期——准入不设有效期起止）、
 *   材料清单（含逐项结论和驳回原因）、核查清单（仅审核方可见）、处理历史时间线。
 * - 核查清单：系统内置、仅审核方可见，逐条勾选仅作核对记录（不参与判定、不落库）。
 * - 审核通过（分两段）：确认段不填任何日期，确认即通过（长期有效）；成功段 ✓ 已准入（长期有效）+
 *   合作关系已自动建立（来源：准入审核通过）+ 品种授权衔接提示；成功段不展示「准入有效期」信息块。
 * - 外部准入：展示「外部已完成准入」与导入批次、时间、操作人、声明。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  ClipboardCheck,
  Copy,
  FileText,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { StatusTag } from '../../components/StatusTag';
import type { ToastMessage } from '../../components/Toast';
import type { AccessTemplateItem, NavigateFn, VendorAccessRecord } from '../../types';
import {
  relationshipsOfPharma,
  subscribeCooperation,
  varietyAuthStateOf,
  type ProviderPharmaRelationship,
} from '../../data/cooperationModel';
import { subscribeTenantRegistry, tenantLoginAllowed } from '../../data/tenantRegistry';
import { useVendorAccess } from '../../context/VendorAccessContext';
import { usePermission } from '../../context/PermissionContext';
import { useContract } from '../../context/ContractContext';
import {
  GroupHeader,
  HistoryTimeline,
  SnapshotItemsView,
  VerdictBadge,
} from '../vendor-access/shared';
import { mono, providerNameOf, usccOfProvider, VerdictControl } from './parts';

const INFLIGHT_STATUSES = ['待服务商提交', '审核中', '已驳回'];

function taskTimeOf(t: VendorAccessRecord): string {
  return t.submittedAt ?? t.claimedAt ?? t.createdAt ?? '';
}

interface Props {
  providerTenantId: string;
  pharmaTenantId: string;
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  navigate?: NavigateFn;
  onClose: () => void;
  /** 兼容旧调用签名（现按任务状态自动区分审核/查看模式） */
  initialSection?: 'base' | 'basis';
  /** 从列表「审核/查看」进入时预选的任务 */
  initialTaskId?: string;
}

export function VendorDetailDrawer({ providerTenantId, pharmaTenantId, addToast, navigate, onClose, initialSection, initialTaskId }: Props) {
  void initialSection;
  const { records, rejectTask, approveTask, withdrawTask } = useVendorAccess();
  const { contractOf } = useContract();
  const { can, previewReadOnly } = usePermission();
  // 查看资质材料仅看审核角色权限，不受只读预览误伤；写动作与撤回统一对齐底层权限口径
  const canViewMaterials = can('vendor-access', 'approve');
  const canReview = canViewMaterials && !previewReadOnly;
  const canWithdraw = can('vendor-access', 'create') && canViewMaterials && !previewReadOnly;

  // 合作数据与平台服务状态修订号：审核通过 / 合作状态变更 / 服务商平台启停后详情实时刷新
  const [coopRev, bump] = useState(0);
  useEffect(() => subscribeCooperation(() => bump((x) => x + 1)), []);
  const [tenantRev, bumpTenant] = useState(0);
  useEffect(() => subscribeTenantRegistry(() => bumpTenant((x) => x + 1)), []);
  const providerServiceActive = useMemo(() => {
    void tenantRev;
    return tenantLoginAllowed(providerTenantId);
  }, [providerTenantId, tenantRev]);

  const [taskId, setTaskId] = useState<string | null>(initialTaskId ?? null);
  const [checkState, setCheckState] = useState<Record<string, boolean>>({});
  const [verdictDraft, setVerdictDraft] = useState<Record<string, { verdict: 'pass' | 'reject'; reason: string }>>({});

  const [rejectError, setRejectError] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  /** 通过弹框成功段（二段式：确认段（不填日期）→ 就地成功反馈 + 品种授权/合同衔接引导） */
  const [approveDone, setApproveDone] = useState<{
    vendorName: string;
    providerTenantId: string;
    coopCreated: boolean;
    authState: 'granted' | 'missing';
  } | null>(null);

  const providerName = providerNameOf(providerTenantId) ?? providerTenantId;
  const uscc = usccOfProvider(providerTenantId);

  const relationships = useMemo(() => {
    void coopRev;
    return relationshipsOfPharma(pharmaTenantId).filter((r) => r.providerTenantId === providerTenantId);
  }, [pharmaTenantId, providerTenantId, coopRev]);
  const rel: ProviderPharmaRelationship | undefined = relationships[relationships.length - 1];

  const tasks = useMemo(
    () =>
      records
        .filter((r) => r.pharmaTenantId === pharmaTenantId && r.providerTenantId === providerTenantId && r.status !== '已撤回')
        .slice()
        .sort((a, b) => taskTimeOf(b).localeCompare(taskTimeOf(a))),
    [records, pharmaTenantId, providerTenantId],
  );
  const activeTask = tasks.find((t) => INFLIGHT_STATUSES.includes(t.status));

  /** 展示任务：列表「查看/审核」带入指定任务；否则默认在途任务，再退最近一条 */
  const detail = taskId ? tasks.find((t) => t.id === taskId) : activeTask ?? tasks[0];
  const snapItems = detail?.requirementSnapshot.items ?? [];
  const checklistBlocks = snapItems
    .filter((i) => i.kind === 'checklist')
    .map((item) => ({ item, points: (item.checkPoints ?? '').split('\n').map((s) => s.trim()).filter(Boolean) }));
  const checklistTotal = checklistBlocks.reduce((n, b) => n + b.points.length, 0);
  const checklistDone = checklistBlocks.reduce((n, b) => n + b.points.filter((_, i) => checkState[`${b.item.key}-${i}`]).length, 0);

  // 逐项审核结论（材料项参与标记，核查类不参与）
  const reviewableItems = snapItems.filter((i) => i.kind !== 'checklist');
  const markedCount = reviewableItems.filter((i) => verdictDraft[i.key]).length;
  const rejectDrafts = reviewableItems.filter((i) => verdictDraft[i.key]?.verdict === 'reject');
  // R7：驳回原因至少 5 个字，不足视为未填写原因
  const rejectMissingReason = rejectDrafts.filter((i) => (verdictDraft[i.key]?.reason ?? '').trim().length < 5);
  const allVerdictsMarked = !!detail?.submittedAt && reviewableItems.length > 0 && markedCount === reviewableItems.length;

  // 文档 4.6：审核模式 = 审核中且具备审核权限；其余为查看模式（4.9 双方通用详情）
  const reviewMode = detail?.status === '审核中' && canReview;
  /** 复审任务：带上一轮按项结论进入审核（结论已预填、可改判） */
  const isReReview = reviewMode && Object.values(detail?.itemVerdicts ?? {}).some((v) => v.verdict === 'pass');

  // 打开/切换任务时初始化结论草稿：审核中预填上轮结论（复审沿用），其余状态清空
  useEffect(() => {
    const target = taskId ? tasks.find((t) => t.id === taskId) : undefined;
    if (target?.status === '审核中' && target.itemVerdicts) {
      setVerdictDraft(Object.fromEntries(
        Object.entries(target.itemVerdicts).map(([k, v]) => [k, { verdict: v.verdict, reason: v.reason ?? '' }]),
      ));
    } else {
      setVerdictDraft({});
    }
    setCheckState({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  // 每项卡片尾部结论插槽：审核中=标记控件（须审核权限）；已驳回=只读徽章；其余不渲染
  const verdictExtraOf = (item: AccessTemplateItem) => {
    if (!detail) return null;
    if (detail.status === '审核中' && canReview) {
      return (
        <VerdictControl
          value={verdictDraft[item.key]}
          onChange={(v) =>
            setVerdictDraft((p) => {
              const next = { ...p };
              if (v) next[item.key] = v;
              else delete next[item.key];
              return next;
            })
          }
        />
      );
    }
    if (detail.status === '已驳回' && detail.itemVerdicts) {
      const v = detail.itemVerdicts[item.key];
      return v ? <VerdictBadge verdict={v.verdict} reason={v.reason} /> : null;
    }
    return null;
  };

  function confirmApprove() {
    if (!detail) return;
    const res = approveTask(detail.id);
    if (res.ok) {
      setApproveDone({
        vendorName: detail.vendorName,
        providerTenantId,
        coopCreated: !!res.coopCreated,
        authState: varietyAuthStateOf(pharmaTenantId, providerTenantId),
      });
      setApproveOpen(false);
    } else {
      addToast({ type: 'error', title: '审核未生效', description: res.error });
    }
  }

  function confirmReject() {
    if (!detail) return;
    const res = rejectTask(
      detail.id,
      reviewableItems.map((i) => ({
        key: i.key,
        verdict: verdictDraft[i.key]?.verdict ?? 'pass',
        reason: verdictDraft[i.key]?.reason,
      })),
    );
    if (res.ok) {
      addToast({ type: 'warning', title: '已驳回退回修改', description: `${rejectDrafts.length} 项被驳回（其余 ${reviewableItems.length - rejectDrafts.length} 项通过）；服务商在原任务上修改后重新提交，通过项保留。` });
      setRejectOpen(false);
      setRejectError('');
      setVerdictDraft({});
    } else {
      setRejectError(res.error ?? '操作失败');
    }
  }

  function confirmWithdraw() {
    if (!detail) return;
    const res = withdrawTask(detail.id, '');
    if (res.ok) {
      addToast({ type: 'info', title: '任务已撤回', description: '已领取任务服务商端将立即失去权限；撤回记录经审计日志与操作历史查阅。' });
      setWithdrawOpen(false);
      setWithdrawError('');
      onClose();
    } else {
      setWithdrawError(res.error ?? '操作失败');
    }
  }

  /** 品种授权衔接引导：跳「业务授权」并预选该服务商 */
  function goConfigureVarietyAuth() {
    if (!navigate) {
      addToast({ type: 'info', title: '请前往「合作与授权 › 业务授权」', description: `为「${providerName}」配置品种授权。` });
      return;
    }
    navigate('variety-auth', { businessAuthProviderTenantId: providerTenantId });
  }

  /** 合同归档承接引导：跳「合同管理」直接打开该服务商的上传弹窗 */
  function goUploadContract() {
    if (!navigate) {
      addToast({ type: 'info', title: '请前往「合作与授权 › 合同管理」', description: `为「${providerName}」上传已签署合同。` });
      return;
    }
    navigate('contract-management', { contractUploadProviderTenantId: providerTenantId });
  }

  const contract = contractOf(providerTenantId);

  // R8 页脚三阶段动态提示
  const footerHint = !allVerdictsMarked
    ? { tone: 'info' as const, text: `已标记 ${markedCount}/${reviewableItems.length} 项 · 全部标记后可选择通过或驳回` }
    : rejectMissingReason.length > 0
      ? { tone: 'error' as const, text: `尚有 ${rejectMissingReason.length} 个驳回项未填写原因（至少 5 字）` }
      : { tone: 'ok' as const, text: `判定就绪：将通过 ${reviewableItems.length - rejectDrafts.length} 项 · 驳回 ${rejectDrafts.length} 项` };

  return (
    <Modal
      open
      title={detail ? (reviewMode ? `准入审核 · ${detail.vendorName || providerName}` : `任务详情 · ${detail.vendorName || providerName}`) : `任务详情 · ${providerName}`}
      onClose={onClose}
      width={960}
      footer={
        <>
          {reviewMode && (
            <span style={{ marginRight: 'auto', fontSize: 'var(--fs-12)', fontWeight: 600, color: footerHint.tone === 'error' ? '#C73A3A' : footerHint.tone === 'ok' ? '#248A5A' : '#667085' }}>
              {footerHint.text}
            </span>
          )}
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {detail && ['待服务商提交', '审核中', '已驳回'].includes(detail.status) && canWithdraw && (
            <Button variant="danger" onClick={() => { setWithdrawOpen(true); setWithdrawError(''); }}>撤回任务</Button>
          )}
          {detail?.status === '审核中' && canReview && (
            <>
              <Button
                variant="danger"
                disabled={!allVerdictsMarked || rejectDrafts.length === 0 || rejectMissingReason.length > 0}
                title={
                  !allVerdictsMarked
                    ? '请先为全部材料项标记结论'
                    : rejectDrafts.length === 0
                      ? '没有驳回项：如全部通过，请直接「审核通过」'
                      : rejectMissingReason.length > 0
                        ? '每个驳回项须填写原因（至少 5 字）'
                        : undefined
                }
                onClick={() => { setRejectOpen(true); setRejectError(''); }}
              >
                {rejectMissingReason.length > 0 ? `待填 ${rejectMissingReason.length} 项原因` : `驳回退回（${rejectDrafts.length}）`}
              </Button>
              <Button
                variant="primary"
                disabled={!providerServiceActive || !allVerdictsMarked || rejectDrafts.length > 0}
                title={
                  !providerServiceActive
                    ? '对方平台服务已暂停，暂不可通过准入'
                    : !allVerdictsMarked
                      ? '请先为全部材料项标记结论'
                      : rejectDrafts.length > 0
                        ? '存在驳回项时请使用「驳回退回」'
                        : undefined
                }
                onClick={() => { setApproveOpen(true); }}
              >
                审核通过
              </Button>
            </>
          )}
        </>
      }
    >
      {detail ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 4, minHeight: 200 }}>
          {/* ── 审核摘要（审核模式只保留三行；原「档案信息」整块已去掉）── */}
          {reviewMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                ['服务提供商', `${detail.vendorName || providerName}${uscc ? ` · ${uscc}` : ''}`],
                ['当前状态', <StatusTag key="st" status={detail.status} size="sm" />],
                ['材料模板（版本快照）', `${detail.requirementSnapshot.templateName} ${detail.templateVersion}`],
              ].map(([k, v]) => (
                <div key={String(k)} style={{ display: 'flex', gap: 16, padding: '9px 14px', borderRadius: 8, background: '#FAFBFC', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
                  <span style={{ width: 148, flexShrink: 0, color: 'var(--color-text-3)' }}>{k}</span>
                  <span style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{v}</span>
                </div>
              ))}
            </div>
          ) : (
            <>
              {/* ── 查看模式：状态 + 准入码横幅（待提交阶段）── */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <StatusTag status={detail.status} />
                <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>
                  模板：<strong style={{ color: 'var(--color-brand)' }}>{detail.requirementSnapshot.templateName} {detail.templateVersion}</strong>
                </span>
              </div>
              {detail.status === '待服务商提交' && detail.admissionCode && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 8, border: '1px dashed color-mix(in srgb, var(--color-brand) 45%, transparent)', background: 'var(--color-brand-subtle)' }}>
                  <KeyRound size={14} style={{ color: 'var(--color-brand)', flexShrink: 0 }} />
                  <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>准入码</span>
                  <span style={{ fontFamily: mono, fontSize: 18, fontWeight: 700, letterSpacing: '0.18em', color: 'var(--color-brand)' }}>{detail.admissionCode}</span>
                  <Button variant="outline" size="sm" icon={<Copy size={12} />} onClick={() => addToast({ type: 'info', title: '（演示）准入码已复制', description: '原型不访问剪贴板，请手动记录。' })}>复制</Button>
                </div>
              )}
              {rel?.source === 'manual' && <ExternalBasisPanel rel={rel} />}
              {/* ── 档案信息（药厂 / 服务商 / 模板及版本快照 / 各阶段时间；不展示准入有效期）── */}
              <div>
                <GroupHeader name="档案信息" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[
                    ['药厂', detail.pharmaName],
                    ['服务提供商', `${detail.vendorName || providerName}${uscc ? `（${uscc}）` : ''}`],
                    ['材料模板（版本快照）', `${detail.requirementSnapshot.templateName} ${detail.templateVersion}（任务按创建时点快照执行）`],
                    ['任务发起时间', detail.createdAt],
                    ['服务商发起（绑定）', detail.claimedAt],
                    ['最近提交', detail.submittedAt],
                    ['审核结论', detail.reviewedAt ? `${detail.reviewedBy} · ${detail.reviewedAt}` : undefined],
                    ['准入通过', detail.approvedAt],
                  ].map(([k, v]) => (
                    <div key={String(k)} style={{ display: 'flex', gap: 16, padding: '9px 14px', borderRadius: 8, background: '#FAFBFC', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
                      <span style={{ width: 148, flexShrink: 0, color: 'var(--color-text-3)' }}>{k}</span>
                      <span style={{ fontWeight: 600, color: v ? 'var(--color-text-1)' : '#9CA3AF', fontFamily: typeof v === 'string' && /^\d{4}-/.test(v) ? mono : undefined }}>
                        {v ?? '—'}
                      </span>
                    </div>
                  ))}
                </div>
                {detail.status === '已准入' && (
                  <div style={{ marginTop: 10, padding: '10px 14px', borderRadius: 8, background: '#E6F5ED', border: '1px solid #C8E9D6', fontSize: 'var(--fs-13)', color: '#248A5A', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ShieldCheck size={15} style={{ flexShrink: 0 }} />
                    已准入（长期有效，不设有效期起止）
                    {rel?.status === 'active'
                      ? '；当前合作关系生效中'
                      : rel?.status === 'paused'
                        ? '；当前合作关系已暂停'
                        : rel?.status === 'terminated'
                          ? '；原合作关系已终止'
                          : ''}。
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── 对方平台服务暂停提醒（审核中阻断通过）── */}
          {reviewMode && !providerServiceActive && (
            <div style={{ padding: '10px 14px', borderRadius: 8, background: '#FEECEC', border: '1px solid #F5C6C6', fontSize: 'var(--fs-13)', color: '#C73A3A', fontWeight: 500 }}>
              对方平台服务已暂停，暂不可通过准入；待对方平台服务恢复后再执行审核通过。
            </div>
          )}

          {/* ── 复审提示（文档 4.6：复审任务顶部提示）── */}
          {isReReview && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, background: '#EBF2FE', border: '1px solid #C9DDF7', fontSize: 'var(--fs-13)', color: '#2F6BCE' }}>
              <FileText size={14} />
              复审任务：上轮通过项已预填结论（可改判），仅需裁决被驳回的项。
            </div>
          )}

          {/* ── 资质材料逐项判定 / 材料清单 ── */}
          {canViewMaterials ? (
            detail.submittedAt ? (
              <SnapshotItemsView
                snapshot={detail.requirementSnapshot}
                attachments={detail.attachments}
                responses={detail.itemResponses}
                filterChecklist
                review
                licenseData={detail}
                onToast={addToast}
                itemExtra={verdictExtraOf}
              />
            ) : (
              <EmptyState icon={FileText} title="服务商尚未提交材料" description="服务商提交的材料将出现在此处。" />
            )
          ) : (
            <div style={{ padding: '12px 16px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)', color: 'var(--color-text-2)', lineHeight: 1.7 }}>
              材料清单与核查清单仅对具备准入审核权限的角色开放查看；当前角色可查看任务状态与处理时间。
            </div>
          )}

          {/* ── 核查清单（仅审核方可见；勾选仅作核对记录，不参与判定、不落库）── */}
          {canViewMaterials && checklistBlocks.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <GroupHeader
                name="核查清单"
                right={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 999, background: '#FEF3E2', color: '#C77A16', fontWeight: 600 }}>仅审核方</span>
                    <span style={{ fontSize: 'var(--fs-11)', fontWeight: 700, fontFamily: mono, color: '#C77A16' }}>已核查 {checklistDone} / {checklistTotal}</span>
                  </span>
                }
              />
              <div style={{ padding: '8px 12px', borderRadius: 6, background: '#FEF8EE', border: '1px solid #F5D99A', fontSize: 'var(--fs-12)', color: '#92400E' }}>
                核查项仅审核方可见，服务商全程不可见；勾选仅作核对记录，不落库。
              </div>
              {checklistBlocks.map(({ item, points }) => (
                <div key={item.key}>
                  {/* 核查项分组与外层标题同名（「核查清单」）时不重复出分组头，只标核查项名称 */}
                  {item.group === '核查清单' ? (
                    <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: 'var(--color-text-2)', marginBottom: 8 }}>{item.name}</div>
                  ) : (
                    <GroupHeader name={item.group} right={<span style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)' }}>{item.name}</span>} />
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {points.map((pt, i) => {
                      const key = `${item.key}-${i}`;
                      return (
                        <label key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '11px 14px', borderRadius: 8, border: `1px solid ${checkState[key] ? 'var(--color-brand)' : 'var(--color-border)'}`, cursor: 'pointer', background: checkState[key] ? 'var(--color-brand-subtle)' : '#fff' }}>
                          <input
                            type="checkbox"
                            checked={!!checkState[key]}
                            onChange={(e) => setCheckState((p) => ({ ...p, [key]: e.target.checked }))}
                            style={{ marginTop: 2, accentColor: 'var(--color-brand)', width: 15, height: 15 }}
                          />
                          <div style={{ fontSize: 'var(--fs-13)', color: 'var(--color-text-1)', lineHeight: 1.6 }}>{pt}</div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── 处理历史时间线 ── */}
          <div>
            <GroupHeader name="处理历史" />
            <HistoryTimeline history={detail.history} />
          </div>
        </div>
      ) : rel?.source === 'manual' ? (
        <div style={{ paddingTop: 16, minHeight: 200 }}>
          <ExternalBasisPanel rel={rel} />
        </div>
      ) : (
        <div style={{ paddingTop: 16, minHeight: 200 }}>
          <EmptyState icon={ClipboardCheck} title="无平台准入任务" description="该服务商未经本厂线上准入流程（外部导入或历史数据）。" />
        </div>
      )}

      {/* ── 通过（分两段：确认段不填任何日期 → 成功段含品种授权/合同衔接引导）── */}
      <Modal
        open={approveOpen || !!approveDone}
        title={approveDone ? '已通过准入审核' : '确认通过准入审核'}
        onClose={() => { setApproveOpen(false); setApproveDone(null); }}
        width={480}
        footer={
          approveDone ? (
            <>
              <Button variant="outline" onClick={() => { setApproveOpen(false); setApproveDone(null); }}>关闭</Button>
              {approveDone.authState === 'missing' && (
                <Button variant="primary" onClick={() => { setApproveOpen(false); setApproveDone(null); goConfigureVarietyAuth(); }}>
                  去配置品种授权
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setApproveOpen(false)}>取消</Button>
              <Button variant="primary" onClick={confirmApprove}>确认通过</Button>
            </>
          )
        }
      >
        {approveDone ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <span style={{ width: 34, height: 34, borderRadius: '50%', background: '#E6F5ED', color: '#248A5A', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <ShieldCheck size={17} />
              </span>
              <div>
                <div style={{ fontSize: 'var(--fs-15)', fontWeight: 700, color: '#248A5A' }}>「{approveDone.vendorName}」已准入（长期有效）</div>
                <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', marginTop: 2 }}>
                  {approveDone.coopCreated ? '合作关系已自动建立（来源：准入审核通过）' : '合作关系保持生效'}
                </div>
              </div>
            </div>
            {approveDone.authState === 'missing' ? (
              <div style={{ padding: '11px 14px', borderRadius: 8, background: '#FEF3E2', border: '1px solid #F5D99A', lineHeight: 1.8 }}>
                <div style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: '#92400E' }}>还差最后一步：品种授权</div>
                <div style={{ fontSize: 'var(--fs-12)', color: '#92400E' }}>
                  该服务商还没有品种授权，暂时无法承接本厂任何业务；配置品种授权后即可正常开展合作。
                </div>
              </div>
            ) : (
              <div style={{ padding: '11px 14px', borderRadius: 8, background: '#E6F5ED', border: '1px solid #C8E9D6', fontSize: 'var(--fs-13)', color: '#248A5A' }}>
                品种授权已配置，该服务商可直接承接本厂业务。
              </div>
            )}
            {(() => {
              if (contract) {
                return (
                  <div style={{ marginTop: 10, padding: '11px 14px', borderRadius: 8, background: 'var(--color-brand-subtle)', border: '1px solid color-mix(in srgb, var(--color-brand) 25%, transparent)', fontSize: 'var(--fs-13)', color: 'var(--color-brand)', lineHeight: 1.7 }}>
                    合同已归档：《{contract.contractFileName}》；如需更换文件，可在「合同管理」删除后重新上传。
                  </div>
                );
              }
              return (
                <div style={{ marginTop: 10, padding: '12px 14px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', lineHeight: 1.8 }}>
                  <div style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>服务商已完成准入</div>
                  <div style={{ fontSize: 'var(--fs-13)', color: 'var(--color-text-1)', marginTop: 2 }}>下一步，归档双方已签署的合作合同</div>
                  <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>
                    可在此上传归档双方已签署的合作合同，作为合作留档与后续审计依据；未归档不影响先配置品种授权。
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <Button variant="primary" size="sm" icon={<FileText size={13} />} onClick={() => { setApproveOpen(false); setApproveDone(null); goUploadContract(); }}>
                      上传已签署合同
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => { setApproveOpen(false); setApproveDone(null); }}>稍后处理</Button>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <div>
            <div style={{ fontSize: 'var(--fs-14)', lineHeight: 1.7 }}>
              确认通过「{detail?.vendorName || providerName}」的准入任务？
            </div>
            <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 6, background: 'var(--color-brand-subtle)', fontSize: 'var(--fs-12)', color: 'var(--color-brand)', lineHeight: 1.7 }}>
              确认即通过，<strong>不填任何日期</strong>——准入不设有效期起止，通过后长期有效；通过后该服务商的合作关系自动生效（来源：准入审核通过），品种业务授权可在「业务授权」中配置。
            </div>
          </div>
        )}
      </Modal>

      {/* ── 驳回（R10：二次弹窗列出全部驳回项及原因）── */}
      <Modal
        open={rejectOpen}
        title={`驳回退回（${rejectDrafts.length} 项）`}
        onClose={() => { setRejectOpen(false); setRejectError(''); }}
        width={520}
        footer={
          <>
            <Button variant="outline" onClick={() => { setRejectOpen(false); setRejectError(''); }}>取消</Button>
            <Button variant="danger" onClick={confirmReject}>确认驳回退回</Button>
          </>
        }
      >
        <div style={{ marginBottom: 10, padding: '9px 12px', borderRadius: 6, background: '#FEF3E2', border: '1px solid #F5D99A', fontSize: 'var(--fs-12)', color: '#92400E', lineHeight: 1.7 }}>
          任务将退回「{detail?.vendorName ?? providerName}」修改：下列 {rejectDrafts.length} 项须按原因修改后重新提交；其余 {reviewableItems.length - rejectDrafts.length} 项已通过，材料保留、无需重传。
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rejectDrafts.map((i) => (
            <div key={i.key} style={{ padding: '9px 12px', borderRadius: 6, background: '#FEECEC', border: '1px solid #F5C6C6' }}>
              <div style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: '#C73A3A' }}>{i.name}</div>
              <div style={{ marginTop: 3, fontSize: 'var(--fs-12)', color: '#C73A3A', lineHeight: 1.6 }}>驳回原因：{verdictDraft[i.key].reason.trim()}</div>
            </div>
          ))}
        </div>
        {rejectError && <div style={{ marginTop: 6, fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{rejectError}</div>}
      </Modal>

      {/* ── 撤回 ── */}
      <Modal
        open={withdrawOpen}
        title="撤回准入任务"
        onClose={() => { setWithdrawOpen(false); setWithdrawError(''); }}
        width={480}
        footer={
          <>
            <Button variant="outline" onClick={() => { setWithdrawOpen(false); setWithdrawError(''); }}>取消</Button>
            <Button variant="danger" onClick={confirmWithdraw}>确认撤回</Button>
          </>
        }
      >
        <div style={{ marginBottom: 10, padding: '9px 12px', borderRadius: 6, background: '#FEF3E2', border: '1px solid #F5D99A', fontSize: 'var(--fs-12)', color: '#92400E', lineHeight: 1.7 }}>
          撤回后「{detail?.vendorName ?? providerName}」将立即失去该任务的材料提交与查看权限；如需继续准入须重新发起任务。
        </div>
        {withdrawError && <div style={{ marginTop: 6, fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{withdrawError}</div>}
      </Modal>
    </Modal>
  );
}

/** 外部准入依据面板：导入批次/时间/操作人/声明；存量缺省显示「历史数据未记录」 */
function ExternalBasisPanel({ rel }: { rel: ProviderPharmaRelationship }) {
  const meta = rel.importMeta;
  return (
    <div style={{ border: '1px solid #C9DDF7', borderRadius: 8, background: '#F7FAFE', padding: '14px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <BadgeCheck size={16} style={{ color: '#2F6BCE' }} />
        <span style={{ fontSize: 'var(--fs-14)', fontWeight: 700, color: '#2F6BCE' }}>外部已完成准入</span>
        <span style={{ fontSize: 'var(--fs-11)', padding: '1px 8px', borderRadius: 4, color: '#2F6BCE', background: '#EBF2FE', border: '1px solid #C9DDF7', fontWeight: 600 }}>↧ 外部准入</span>
      </div>
      <div style={{ marginTop: 8, fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', lineHeight: 1.8 }}>
        准入审核已在本厂自有系统或线下完成，材料由本厂留存。合作生效日（{rel.effectiveFrom}）为导入当天，不代表外部实际审核通过日期。
      </div>
      <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'fit-content(120px) 1fr', rowGap: 6, columnGap: 14, fontSize: 'var(--fs-12)' }}>
        {[
          ['导入时间', meta?.importedAt],
          ['操作人', meta?.importedBy],
          ['导入批次', meta?.importBatchId],
        ].map(([k, v]) => (
          <div key={String(k)} style={{ display: 'contents' }}>
            <span style={{ color: 'var(--color-text-3)' }}>{k}</span>
            <span style={{ color: 'var(--color-text-1)', fontFamily: k === '导入批次' ? mono : undefined }}>{v ?? <span style={{ color: '#9CA3AF' }}>历史数据未记录</span>}</span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 6, background: '#FEF3E2', border: '1px solid #F5D99A', fontSize: 'var(--fs-12)', color: '#92400E', lineHeight: 1.7 }}>
        <KeyRound size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
        <b>导入声明：</b>{meta?.declaration ?? '历史数据未记录（导入声明留痕自 2026-10-20 起随批次保存）'}
      </div>
    </div>
  );
}
