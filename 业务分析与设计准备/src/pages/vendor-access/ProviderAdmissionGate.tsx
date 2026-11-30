import type { ReactNode } from 'react';
import { ArrowRight, ClipboardCheck, KeyRound, ListChecks, Lock, ShieldAlert, Upload } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { StatusTag } from '../../components/StatusTag';
import type { PageId, VendorAccessRecord } from '../../types';
import {
  ADMISSION_GATED_PAGE_LABELS,
  openAccessClaim,
  openAccessTask,
  type ProviderAdmissionState,
} from './providerAdmission';

/**
 * 服务商「未准入」登录后场景（《准入管理》模块前提：建号 ≠ 可用）
 * 由 AppShell 在服务商会话且尚未准入时挂载，三件套：
 * - ProviderAdmissionGuide：业务工作台落地页——账号已创建但还不能开展业务，给出准入流程与在途任务入口；
 * - ProviderAdmissionBlocked：其余业务页（任务执行 / 医院拜访 / 绩效 / 业务明细导出）的拦截面板；
 * - ProviderAdmissionNotice：全工作空间常驻横幅（与「合作暂停 / 已终止」横幅同位）。
 * 准入任务、提交记录与企业管理不受拦截。
 */

const cardStyle = {
  background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden',
} as const;

const muted = { fontSize: 'var(--fs-13)', color: 'var(--color-text-2)', lineHeight: 1.7 } as const;

/** 在途任务摘要（横幅 / 拦截面板的状态行）：「百益制药」审核中、「朗盛生物」待服务商提交 */
function inflightSummary(state: ProviderAdmissionState): string {
  const parts = state.inflight.map((t) => `「${t.pharmaName}」${taskStatusLabel(t.status)}`);
  if (parts.length <= 2) return parts.join('、');
  return `${parts.slice(0, 2).join('、')}等 ${parts.length} 条`;
}

function taskStatusLabel(status: VendorAccessRecord['status']): string {
  if (status === '待服务商提交') return '待提交材料';
  return status;
}

/** 当前状态一行文案 */
function statusLineOf(state: ProviderAdmissionState): string {
  if (state.phase === 'pending') return `当前状态：准入进行中 · ${inflightSummary(state)}`;
  if (state.withdrawn > 0) {
    return `当前状态：未准入 · 此前 ${state.withdrawn} 条准入任务已被药厂撤回，撤回后需由药厂重新发起，请重新获取准入码`;
  }
  return '当前状态：未准入 · 暂无在途准入任务';
}

/** 状态胶囊：未准入（琥珀）/ 准入进行中（信息蓝） */
function PhaseBadge({ state }: { state: ProviderAdmissionState }) {
  const pending = state.phase === 'pending';
  return (
    <span
      style={{
        fontSize: 'var(--fs-12)', fontWeight: 600, padding: '2px 10px', borderRadius: 999,
        background: pending ? '#EBF2FE' : '#FEF3E2',
        color: pending ? '#2F6BCE' : '#92400E',
        border: `1px solid ${pending ? '#C9DDF7' : '#F5D99A'}`,
      }}
    >
      {pending ? '准入进行中' : '未准入'}
    </span>
  );
}

interface GateProps {
  state: ProviderAdmissionState;
  onNavigate: (page: PageId) => void;
}

export function ProviderAdmissionGate({ page, state, tenantName, onNavigate }: GateProps & { page: PageId; tenantName: string }) {
  return page === 'dashboard' ? (
    <ProviderAdmissionGuide state={state} tenantName={tenantName} onNavigate={onNavigate} />
  ) : (
    <ProviderAdmissionBlocked page={page} state={state} onNavigate={onNavigate} />
  );
}

// ─── 落地页：业务工作台 ───────────────────────────────────────────────────────

const STEPS: Array<{ title: string; desc: string; Icon: typeof KeyRound }> = [
  {
    title: '输入准入码',
    desc: '向合作药厂获取 8 位一次性准入码，在「准入任务」页输入，任务即绑定本企业。',
    Icon: KeyRound,
  },
  {
    title: '上传材料',
    desc: '按药厂材料模板快照逐项上传资质材料；必传项不齐无法提交，被驳回的项修改后重新上传。',
    Icon: Upload,
  },
  {
    title: '药厂逐项审核',
    desc: '药厂对每项材料标记通过或驳回；存在驳回项时退回修改，重新提交后进入复审。',
    Icon: ListChecks,
  },
  {
    title: '审核通过',
    desc: '自动建立合作关系，可承接业务；具体品种授权由药厂另行配置。',
    Icon: ClipboardCheck,
  },
];

/** 当前进行到的步骤下标（引导高亮用） */
function currentStepOf(state: ProviderAdmissionState): number {
  if (state.phase === 'none') return 0;
  if (state.inflight.some((t) => t.status === '审核中')) return 2;
  return 1;
}

function ProviderAdmissionGuide({ state, tenantName, onNavigate }: GateProps & { tenantName: string }) {
  const currentStep = currentStepOf(state);
  const pending = state.phase === 'pending';
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title="业务工作台"
        badges={<PhaseBadge state={state} />}
        description="账号已创建，但还不能开展业务"
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={pending ? undefined : <KeyRound size={14} />}
            onClick={() => (pending ? onNavigate('vendor-access') : openAccessClaim(onNavigate))}
          >
            {pending ? '准入任务列表' : '输入准入码'}
          </Button>
        }
      />

      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1080, width: '100%', margin: '0 auto' }}>
        {/* 建号 ≠ 可用 */}
        <section style={{ ...cardStyle, padding: '18px 20px', display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <div
            style={{
              width: 44, height: 44, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: pending ? '#EBF2FE' : '#FEF3E2', color: pending ? '#2F6BCE' : '#C77A16',
            }}
          >
            <ShieldAlert size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--fs-16)', fontWeight: 700, color: 'var(--color-text-1)' }}>
              账号已创建，但还不能开展业务
            </div>
            <div style={{ ...muted, marginTop: 6 }}>
              「{tenantName}」的登录账号已生效，但尚未通过药厂准入审核。建号 ≠ 可用：账号只用来登录，不等于已准入；
              准入才是「能不能开始干活」的开关——走完药厂准入流程并通过审核后，才能接任务、被品种授权。
            </div>
            <div style={{ marginTop: 10, fontSize: 'var(--fs-13)', fontWeight: 600, color: pending ? '#2F6BCE' : '#92400E' }}>
              {statusLineOf(state)}
            </div>
          </div>
        </section>

        {/* 在途准入任务（准入进行中才有） */}
        {pending && (
          <section style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)' }}>
              <span style={{ fontSize: 'var(--fs-14)', fontWeight: 700, color: 'var(--color-text-1)' }}>在途准入任务</span>
              <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 999, background: 'var(--color-brand-subtle)', color: 'var(--color-brand)', fontWeight: 600 }}>
                {state.inflight.length} 条
              </span>
              <span style={{ ...muted, marginLeft: 'auto', fontSize: 'var(--fs-12)' }}>审核通过前暂不能承接业务</span>
            </div>
            {state.inflight.map((t) => (
              <InflightRow key={t.id} task={t} onNavigate={onNavigate} />
            ))}
          </section>
        )}

        {/* 准入流程 */}
        <section style={cardStyle}>
          <div style={{ padding: '12px 18px', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)', fontSize: 'var(--fs-14)', fontWeight: 700, color: 'var(--color-text-1)' }}>
            准入流程
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            {STEPS.map((s, i) => {
              const done = i < currentStep;
              const current = i === currentStep;
              return (
                <div
                  key={s.title}
                  style={{
                    padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8,
                    borderLeft: i > 0 ? '1px solid #F3F4F6' : 'none',
                    background: current ? 'var(--color-brand-subtle)' : '#fff',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 24, height: 24, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 'var(--fs-12)', fontWeight: 700,
                        background: current ? 'var(--color-brand)' : done ? '#E6F5ED' : '#F3F4F6',
                        color: current ? '#fff' : done ? '#248A5A' : '#667085',
                      }}
                    >
                      {done ? <ClipboardCheck size={13} /> : i + 1}
                    </span>
                    <span style={{ color: current ? 'var(--color-brand)' : done ? '#248A5A' : '#98A2B3' }}>
                      <s.Icon size={15} />
                    </span>
                    <span style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>{s.title}</span>
                  </div>
                  <div style={{ fontSize: 'var(--fs-12)', color: '#667085', lineHeight: 1.7 }}>{s.desc}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 拦截范围说明 */}
        <section style={{ ...cardStyle, padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <ScopeLine tone="off" label="准入通过前暂不可用" text="任务执行、医院拜访、绩效评价与设置、业务明细导出" />
          <ScopeLine tone="on" label="可正常使用" text="准入任务、提交记录，以及组织架构、用户与角色等企业管理功能" />
        </section>
      </div>
    </div>
  );
}

function ScopeLine({ tone, label, text }: { tone: 'on' | 'off'; label: string; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', fontSize: 'var(--fs-13)', lineHeight: 1.7 }}>
      <span
        style={{
          flexShrink: 0, fontSize: 'var(--fs-11)', fontWeight: 600, padding: '1px 8px', borderRadius: 999,
          background: tone === 'on' ? '#E6F5ED' : '#F3F4F6',
          color: tone === 'on' ? '#248A5A' : '#667085',
        }}
      >
        {label}
      </span>
      <span style={{ color: 'var(--color-text-2)' }}>{text}</span>
    </div>
  );
}

/** 在途任务行：药厂 / 材料模板 / 状态 / 操作（直达任务工作台） */
function InflightRow({ task, onNavigate }: { task: VendorAccessRecord; onNavigate: (page: PageId) => void }) {
  let action: ReactNode;
  if (task.status === '审核中') {
    action = <Button variant="ghost" size="sm" onClick={() => onNavigate('vendor-access')}>查看进度</Button>;
  } else {
    action = (
      <Button variant="primary" size="sm" iconAfter={<ArrowRight size={13} />} onClick={() => openAccessTask(task.id, onNavigate)}>
        {task.status === '已驳回' ? '修改后重新提交' : '提交材料'}
      </Button>
    );
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', borderTop: '1px solid #F3F4F6', flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>{task.pharmaName}</div>
        <div style={{ fontSize: 'var(--fs-12)', color: '#667085', marginTop: 2 }}>
          材料模板：{task.requirementSnapshot.templateName} {task.templateVersion}
        </div>
      </div>
      <StatusTag status={task.status} size="sm" />
      {action}
    </div>
  );
}

// ─── 业务页拦截面板 ───────────────────────────────────────────────────────────

function ProviderAdmissionBlocked({ page, state, onNavigate }: GateProps & { page: PageId }) {
  const pageLabel = ADMISSION_GATED_PAGE_LABELS[page] ?? '该功能';
  return (
    <div style={{ padding: 16 }}>
      <div style={{ ...cardStyle }}>
        <EmptyState
          icon={Lock}
          title="未通过准入，不能承接业务"
          description={`「${pageLabel}」在准入通过后开放。贵司尚未通过药厂准入审核，暂不能承接任务、开展拜访与绩效业务。`}
          hint={statusLineOf(state)}
          action={
            <Button variant="primary" size="md" iconAfter={<ArrowRight size={14} />} onClick={() => onNavigate('vendor-access')}>
              去准入任务
            </Button>
          }
        />
      </div>
    </div>
  );
}

// ─── 常驻横幅（顶栏下方，与「合作暂停 / 已终止」横幅同位同款）───────────────────

export function ProviderAdmissionNotice({ state, onGoAccess }: { state: ProviderAdmissionState; onGoAccess: () => void }) {
  const pending = state.phase === 'pending';
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '9px 20px',
        fontSize: 13, lineHeight: 1.5, flexShrink: 0,
        background: '#FFFBEB', borderBottom: '1px solid #FDE68A', color: '#92400E',
      }}
    >
      <ShieldAlert size={15} style={{ flexShrink: 0, color: '#D97706' }} aria-hidden />
      <span style={{ flex: 1, minWidth: 0 }}>
        {pending
          ? `准入进行中（${inflightSummary(state)}）：审核通过前暂不能承接任务、不能被品种授权。`
          : '尚未完成准入：暂不能承接任务、不能被品种授权，请输入药厂提供的准入码发起准入。'}
      </span>
      <button
        type="button"
        onClick={onGoAccess}
        style={{
          flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer',
          border: '1px solid #F5D99A', borderRadius: 6, padding: '3px 10px', background: '#fff', color: '#92400E',
          fontSize: 12, fontWeight: 600,
        }}
      >
        {pending ? '查看准入进度' : '去准入任务'}
        <ArrowRight size={12} aria-hidden />
      </button>
    </div>
  );
}
