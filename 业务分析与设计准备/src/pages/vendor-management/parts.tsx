/**
 * 服务商准入 · 复用件（2026-10-20 自统一页拆回两页版后保留的共享组件）
 * 发起/审核交互件与主体解析器，供药厂侧「服务商准入」任务页（PharmaAccessTasks）使用：
 * - VerdictControl：审核逐项结论标记（通过/驳回二选一，驳回原因必填）
 * - ComposeTaskModal：发起准入任务（只选模板 → 确认 → 一次性准入码）
 * - 主体解析器：服务商租户 → 企业名 / 统一社会信用代码（registry 为权威 + 内置映射兜底）
 * 服务商端页面（ApplicationTab/RecordsTab）不受影响，仍在 vendor-access/ 目录。
 */
import { useState, type CSSProperties } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import type { ToastMessage } from '../../components/Toast';
import type { PharmaAccessTemplate } from '../../types';
import { PROVIDER_USCC_OF_ORG, templateVersionLabel, useVendorAccess, type VendorAccessOpResult } from '../../context/VendorAccessContext';
import { usePermission } from '../../context/PermissionContext';
import { tenantNameOf } from '../../data/cooperationModel';
import { getTenantRegistrySnapshot } from '../../data/tenantRegistry';
import { mono } from '../vendor-access/shared';

export { mono };

/** 外部导入声明文案（需求方案 §4.1 固定文案） */
export const EXTERNAL_IMPORT_DECLARATION =
  '本批次服务提供方均已由本厂完成准入审核，相关材料在本厂自有系统或线下渠道留存备查，审核责任由本厂承担。';

/** 服务商租户 → 企业名（registry 组织树优先，内置映射兜底；再兜底返回 undefined 由任务 vendorName 顶上） */
export function providerNameOf(providerTenantId: string): string | undefined {
  const name = tenantNameOf(providerTenantId);
  if (name && name !== providerTenantId) return name;
  return PROVIDER_USCC_OF_ORG[providerTenantId]?.name;
}

/** 2026-12-01 删除合作关系演示服务商的统一社会信用代码兜底 */
const DEMO_DELETE_PROVIDER_USCC: Record<string, string> = {
  'org-provider-mingyuan': '91330108MA2K8MY01X',
  'org-provider-ankang': '91320106MA2L9AK02Y',
  'org-provider-jiahe': '91440101MA5M7JH03Z',
};

/** 服务商租户 → 统一社会信用代码（registry 为权威，内置 org 映射兜底） */
export function usccOfProvider(providerTenantId: string): string | undefined {
  const tenant = getTenantRegistrySnapshot().tenants.find(
    (t) => t.type === 'provider' && t.enterpriseOrgId === providerTenantId,
  );
  return tenant?.uscc ?? PROVIDER_USCC_OF_ORG[providerTenantId]?.uscc ?? DEMO_DELETE_PROVIDER_USCC[providerTenantId];
}

export const modalInputStyle = {
  width: '100%', border: '1px solid var(--color-border-strong)', borderRadius: 6,
  padding: '8px 10px', fontSize: 'var(--fs-13)', outline: 'none', background: '#fff',
} as const;

// ─── 审核逐项结论标记（审核中任务：通过/驳回显式二选一，驳回展开原因必填）──────────

export function VerdictControl({ value, onChange }: {
  value?: { verdict: 'pass' | 'reject'; reason: string };
  onChange: (v: { verdict: 'pass' | 'reject'; reason: string } | undefined) => void;
}) {
  const pass = value?.verdict === 'pass';
  const reject = value?.verdict === 'reject';
  const toggle = (active: boolean, tone: 'pass' | 'reject'): CSSProperties => ({
    padding: '3px 12px', borderRadius: 999, fontSize: 'var(--fs-12)', fontWeight: 600, cursor: 'pointer',
    border: `1px solid ${active ? (tone === 'pass' ? '#248A5A' : '#C73A3A') : 'var(--color-border-strong)'}`,
    background: active ? (tone === 'pass' ? '#E6F5ED' : '#FEECEC') : '#fff',
    color: active ? (tone === 'pass' ? '#248A5A' : '#C73A3A') : 'var(--color-text-2)',
  });
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', flexShrink: 0 }}>审核结论</span>
        <button type="button" style={toggle(pass, 'pass')} onClick={() => onChange(pass ? undefined : { verdict: 'pass', reason: '' })}>
          ✓ 通过
        </button>
        <button type="button" style={toggle(reject, 'reject')} onClick={() => onChange(reject ? undefined : { verdict: 'reject', reason: '' })}>
          ✗ 驳回
        </button>
        {!value && <span style={{ fontSize: 'var(--fs-11)', color: '#9CA3AF' }}>未标记</span>}
      </div>
      {reject && (
        <input
          value={value.reason}
          onChange={(e) => onChange({ verdict: 'reject', reason: e.target.value })}
          placeholder="驳回原因（必填，说明该材料哪里需要修改）"
          style={{ marginTop: 8, width: '100%', maxWidth: 560, border: '1px solid #F5C6C6', borderRadius: 6, padding: '7px 10px', fontSize: 'var(--fs-12)', outline: 'none', color: '#C73A3A', background: '#FFF' }}
        />
      )}
    </div>
  );
}

// ─── 发起准入审核（准入码制：只选模板 → 确认 → 大字一次性准入码）──────────────────

export function ComposeTaskModal({
  pharmaName,
  addToast,
  onClose,
  onCreated,
}: {
  pharmaName: string;
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  onClose: () => void;
  /** 创建成功后回调（携带新任务 id，供调用方定位/刷新） */
  onCreated?: (taskId?: string) => void;
}) {
  const { templatesOf, createTask } = useVendorAccess();
  const { principal } = usePermission();
  const pharmaTenantId = principal.realm === 'TENANT' && principal.tenantKind === 'pharma' ? principal.tenantId : '';
  const templates: PharmaAccessTemplate[] = templatesOf(pharmaTenantId);
  const enabledTemplate = templates.find((t) => t.enabled);

  const [templateId, setTemplateId] = useState(enabledTemplate?.id ?? '');
  const [error, setError] = useState('');
  /** 0=选择段 1=确认段 2=成功段（大字准入码） */
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const [createdCode, setCreatedCode] = useState('');

  const selectedTemplate = templates.find((t) => t.id === templateId);

  function handleCreate() {
    if (!templateId) { setError('请选择材料模板'); return; }
    const res = createTask({ templateId });
    if (!res.ok) {
      setError(res.error ?? '创建失败');
      addToast({ type: 'error', title: res.error ?? '创建失败' });
      return;
    }
    setCreatedCode(res.admissionCode ?? '');
    setStage(2);
    onCreated?.(res.taskId);
  }

  // 成功段：大字准入码 + 线下告知提示
  if (stage === 2) {
    return (
      <Modal
        open
        title="准入任务已创建"
        onClose={onClose}
        width={480}
        footer={<Button variant="primary" onClick={onClose}>完成</Button>}
      >
        <div style={{ textAlign: 'center', padding: '6px 0 2px' }}>
          <div style={{ fontSize: 'var(--fs-13)', color: 'var(--color-text-2)' }}>一次性准入码</div>
          <div style={{ fontFamily: mono, fontSize: 30, fontWeight: 700, letterSpacing: '0.18em', color: 'var(--color-brand)', margin: '10px 0 6px' }}>
            {createdCode}
          </div>
          <Button
            variant="outline"
            size="sm"
            icon={<KeyRound size={13} />}
            onClick={() => addToast({ type: 'info', title: '（演示）准入码已复制', description: '原型不访问剪贴板，请手动记录。' })}
          >
            复制准入码
          </Button>
        </div>
        <div style={{ marginTop: 14, padding: '10px 14px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', lineHeight: 1.8 }}>
          请通过<strong>线下渠道</strong>（电话/微信/邮件）将准入码告知意向服务提供方；服务提供方在「服务提供方准入」输入码后，任务即绑定其主体并开始提交材料。
          <br />系统不发送任何邀请、不提供服务提供方检索——把码给谁由贵司线下决定；该码只能使用一次。
        </div>
      </Modal>
    );
  }

  // 确认段（文档 4.4：所选模板的分组和审查项预览 + 绑定方式说明；此步尚未创建任务，可返回重选）
  if (stage === 1) {
    const groups = [...new Set((selectedTemplate?.items ?? []).map((i) => i.group))];
    return (
      <Modal
        open
        title="确认创建准入任务"
        onClose={() => setStage(0)}
        width={600}
        footer={
          <>
            <Button variant="outline" onClick={() => setStage(0)}>返回重选</Button>
            <Button variant="primary" onClick={handleCreate}>确认创建</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 16px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-13)' }}>
          {[
            ['药厂名称', pharmaName],
            ['材料模板', selectedTemplate ? `${selectedTemplate.name} ${templateVersionLabel(selectedTemplate)}` : '—'],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 12 }}>
              <span style={{ width: 84, flexShrink: 0, color: 'var(--color-text-3)' }}>{k}</span>
              <span style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{v}</span>
            </div>
          ))}
        </div>
        {/* 分组和审查项预览 */}
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, marginBottom: 8 }}>审查项预览（共 {selectedTemplate?.items.length ?? 0} 项）</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {groups.map((g) => {
              const gi = (selectedTemplate?.items ?? []).filter((i) => i.group === g);
              return (
                <div key={g} style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ padding: '7px 12px', background: '#F9FAFB', fontSize: 'var(--fs-12)', fontWeight: 700, color: 'var(--color-text-1)', borderBottom: '1px solid var(--color-border)', borderLeft: '3px solid var(--color-brand)' }}>
                    {g} <span style={{ fontWeight: 400, color: 'var(--color-text-3)' }}>（{gi.length} 项 · 必传 {gi.filter((i) => i.required).length} 项）</span>
                  </div>
                  <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {gi.map((i) => (
                      <div key={i.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-12)' }}>
                        <span style={{ color: i.required ? '#C73A3A' : '#98A2B3', fontWeight: 600, width: 26, flexShrink: 0 }}>{i.required ? '必传' : '选传'}</span>
                        <span style={{ color: 'var(--color-text-1)' }}>{i.name}</span>
                        <span style={{ fontSize: 'var(--fs-11)', color: '#98A2B3' }}>{i.kind === 'image' ? `图片类（至少 ${i.minCount ?? 1} 张）` : i.kind === 'checklist' ? '核查（仅审核方）' : '文件类'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {/* 绑定方式说明 */}
        <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', lineHeight: 1.8 }}>
          <strong>绑定方式：</strong>创建后生成一次性准入码，请通过<strong>线下渠道</strong>（电话/微信/邮件）告知意向服务提供方；服务提供方在「服务提供方准入」输入码完成绑定后开始提交材料。此步尚未创建任务，可返回重选模板。
        </div>
      </Modal>
    );
  }

  // 选择段（文档 4.4：模板卡片单选，只有「启用中」的模板可选，停用的变灰并标注「已停用，不可选用」）
  return (
    <Modal
      open
      title="发起准入审核"
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={!templateId} onClick={() => { if (!templateId) { setError('请选择材料模板'); return; } setStage(1); }}>下一步</Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, marginBottom: 8 }}>材料模板 <span style={{ color: '#C73A3A' }}>*</span></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
            {templates.map((t) => {
              const selected = t.id === templateId;
              const usable = t.enabled;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={!usable}
                  onClick={() => { if (usable) { setTemplateId(t.id); if (error) setError(''); } }}
                  style={{
                    position: 'relative', textAlign: 'left', padding: '12px 14px', borderRadius: 8, cursor: usable ? 'pointer' : 'not-allowed',
                    border: selected ? '1.5px solid var(--color-brand)' : '1px solid var(--color-border)',
                    background: selected ? 'var(--color-brand-subtle)' : '#fff',
                    opacity: usable ? 1 : 0.6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>{t.name}</span>
                    <span style={{ fontFamily: mono, fontSize: 'var(--fs-11)', color: 'var(--color-brand)', fontWeight: 600 }}>{templateVersionLabel(t)}</span>
                  </div>
                  <div style={{ marginTop: 5, fontSize: 'var(--fs-11)', color: 'var(--color-text-3)' }}>
                    {t.items.length} 项（必传 {t.items.filter((i) => i.required).length} 项）
                  </div>
                  {!usable && (
                    <div style={{ marginTop: 5, fontSize: 'var(--fs-11)', fontWeight: 600, color: '#98A2B3' }}>已停用，不可选用</div>
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 8, fontSize: 'var(--fs-11)', color: 'var(--color-text-3)' }}>
            只有「启用中」的模板可选；按任务创建时点的模板版本执行，模板维护在本页「准入模板」入口。
          </div>
        </div>

        {selectedTemplate && (
          <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--color-brand-subtle)', fontSize: 'var(--fs-12)', color: 'var(--color-brand)' }}>
            「{selectedTemplate.name} {templateVersionLabel(selectedTemplate)}」共 {selectedTemplate.items.length} 项（必传 {selectedTemplate.items.filter((i) => i.required).length} 项）。
          </div>
        )}

        <div style={{ padding: '10px 14px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', lineHeight: 1.8 }}>
          创建后系统生成<strong>一次性准入码</strong>：不指定、不检索服务提供方，由贵司线下把码告知意向服务提供方；服务提供方输入码后任务即绑定其主体。
        </div>

        {error && <div style={{ fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{error}</div>}
      </div>
    </Modal>
  );
}
