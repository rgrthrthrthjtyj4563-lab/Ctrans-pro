import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Ban,
  ChevronLeft,
  FileText,
  Inbox,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar } from '../../components/FilterBar';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { StatusTag } from '../../components/StatusTag';
import type { ToastMessage } from '../../components/Toast';
import type { AccessItemVerdict, AccessTemplateItem, VendorAccessRecord } from '../../types';
import {
  useVendorAccess,
  validateApplication,
  type AccessValidation,
  type VendorMaterialInput,
} from '../../context/VendorAccessContext';
import { relationshipsOfProvider } from '../../data/cooperationModel';
import { getTenantRegistrySnapshot } from '../../data/tenantRegistry';
import { usePermission } from '../../context/PermissionContext';
import { useCooperationRevision } from '../../hooks/useServingBizScope';
import { consumeOpenAccessClaim, consumeOpenAccessTask } from './providerAdmission';
import { tdStyle, thStyle } from '../permUi';
import { ProviderTemplatesTab } from './ProviderTemplatesTab';
import {
  AuditPointsBox as SharedAuditPoints,
  CountHint,
  DrawerTabs,
  FileChip,
  GroupHeader,
  HistoryTimeline,
  ItemMetaRow,
  mono,
  RefMaterialTag,
  SnapshotItemsView,
  VerdictBadge,
} from './shared';

/**
 * 服务商侧 · 服务提供方准入（2026-12-01 对齐药厂侧板块结构：页面级两页签 准入任务 / 准入模板 + 筛选 + 同款表格）
 * 药厂是准入流程的唯一发起方：任务由药厂创建并线下告知准入码，服务商输码领取后在本页提交材料；
 * 本页只呈现「发给自己的任务」——不提供药厂搜索、药厂浏览或自主发起入口；
 * 服务商可在「待服务商提交」提交材料、在「已驳回」（按项退回）修改驳回项后重新提交。
 * 文档 4.5：输码页对已线下完成准入的服务商直接提示「该服务商已线下操作过准入」，不再走线上输码；
 * 文档 4.9：任务详情在待提交阶段展示准入码横幅；准入通过长期有效（无有效期起止）。
 */

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  /**
   * 只读：无「提交准入材料」权限（服务商菜单按身份固定，角色只决定操作）或角色预览时，
   * 隐藏输码与提交动作，仍可查看任务与模板。
   */
  readOnly?: boolean;
}

/** 服务商可提交材料的窗口态：待服务商提交=首次提交；已驳回=按项退回后修改驳回项重新提交（通过项锁定） */
const EDITABLE_STATUSES = ['待服务商提交', '已驳回'];
/** 列表可见状态（与药厂侧「服务提供方准入」任务列表同口径；已撤回等历史不展示）与排序：待贵司处理在前 */
const VISIBLE_STATUSES = ['待服务商提交', '审核中', '已驳回', '已准入'] as const;
const ORDER: Record<string, number> = { 待服务商提交: 0, 已驳回: 1, 审核中: 2, 已准入: 3 };

/** 任务发起时间（与药厂侧一致：取任务创建时间，格式 MM-DD HH:mm；缺失显示「—」） */
function fmtMDHM(t?: string): string {
  if (!t) return '—';
  const m = t.match(/^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : t;
}

/**
 * 8 格准入码输入（文档 4.5：8 格大输入框，逐格录入，支持整段粘贴，确认前可修改）
 * 值为从左到右紧凑的字符串：单格录入依次填入下一个空位；粘贴满 8 位整段替换，不足 8 位从当前格起填入。
 */
function CodeInput8({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: 8 }, (_, i) => value[i] ?? '');

  function write(index: number, raw: string) {
    const start = raw.length >= 8 ? 0 : Math.min(index, value.length);
    onChange((value.slice(0, start) + raw + value.slice(start + raw.length)).toUpperCase().slice(0, 8));
    inputs.current[Math.min(start + raw.length, 7)]?.focus();
  }

  return (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }} aria-label="8 位准入码">
      {chars.map((ch, i) => (
        <input
          key={i}
          ref={(el) => { inputs.current[i] = el; }}
          value={ch}
          inputMode="text"
          autoFocus={i === 0}
          aria-label={`第 ${i + 1} 位`}
          style={{
            width: 42, height: 52, textAlign: 'center', fontFamily: mono, fontSize: 22, fontWeight: 700,
            textTransform: 'uppercase', border: '1.5px solid var(--color-border-strong)', borderRadius: 8,
            outline: 'none', background: '#fff', padding: 0,
          }}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            if (!raw) {
              // 清空当前格：其后内容依次前移
              onChange(value.slice(0, i) + value.slice(i + 1));
              return;
            }
            write(i, raw);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !chars[i] && i > 0) {
              // 空格退格：清除上一格并前移焦点
              onChange(value.slice(0, i - 1) + value.slice(i));
              inputs.current[i - 1]?.focus();
              e.preventDefault();
            }
            if (e.key === 'ArrowLeft' && i > 0) inputs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 7) inputs.current[i + 1]?.focus();
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
      ))}
    </div>
  );
}

export function MyTasksTab({ addToast, readOnly = false }: Props) {
  const { myTasks, claimTask } = useVendorAccess();
  const { principal } = usePermission();
  const coopRev = useCooperationRevision();
  const myTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const [activeId, setActiveId] = useState<string | null>(null);
  /** 页面级两页签（与药厂侧「服务提供方准入」同结构）：准入任务 / 准入模板（服务商只读） */
  const [tab, setTab] = useState<'tasks' | 'templates'>('tasks');
  const [filters, setFilters] = useState<Record<string, string>>({ kw: '', status: '' });
  const [applied, setApplied] = useState<Record<string, string>>({ kw: '', status: '' });
  /** 输入准入码发起准入 */
  const [claimOpen, setClaimOpen] = useState(false);
  const [claimCode, setClaimCode] = useState('');
  const [claimError, setClaimError] = useState('');

  // 工作台引导页带来的定位意图（挂载时消费一次）：
  // 「提交材料 / 修改后重新提交」→ 直接进入该任务的工作台；「输入准入码」→ 直接弹出输码框
  useEffect(() => {
    const targetId = consumeOpenAccessTask();
    if (targetId) setActiveId(targetId);
    if (!readOnly && consumeOpenAccessClaim()) setClaimOpen(true);
  }, [readOnly]);

  /** 尚未建立任何合作：空列表给出双路径（准入码发起准入 / 药厂用企业码直接添加）引导 */
  const unadmitted = useMemo(() => {
    void coopRev;
    return myTenantId ? relationshipsOfProvider(myTenantId).length === 0 : false;
  }, [myTenantId, coopRev]);
  const myEnterpriseCode = useMemo(
    () =>
      myTenantId
        ? getTenantRegistrySnapshot().tenants.find((t) => t.enterpriseOrgId === myTenantId)?.primaryCode
        : undefined,
    [myTenantId],
  );

  function handleClaim() {
    const res = claimTask(claimCode);
    if (res.ok) {
      const claimed = myTasks.find((r) => r.id === res.taskId) ?? null;
      setClaimOpen(false);
      setClaimCode('');
      setClaimError('');
      addToast({
        type: 'success',
        title: '已发起准入',
        description: `任务已绑定本服务提供方主体（${claimed ? claimed.pharmaName : '药厂'}），请在列表中提交材料。`,
      });
    } else {
      setClaimError(res.error ?? '发起失败');
    }
  }

  const active = activeId ? myTasks.find((r) => r.id === activeId) : undefined;

  /** 列表展示口径：可见状态内按处理紧迫度排序（撤回任务数据与操作记录保留，不在列表展示） */
  const shownTasks = useMemo(
    () =>
      myTasks
        .filter((r) => (VISIBLE_STATUSES as readonly string[]).includes(r.status))
        .slice()
        .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [myTasks],
  );
  const filteredTasks = useMemo(() => {
    const kw = applied.kw?.trim().toLowerCase();
    return shownTasks.filter((t) => {
      if (kw && !`${t.pharmaName} ${t.id}`.toLowerCase().includes(kw)) return false;
      if (applied.status && t.status !== applied.status) return false;
      return true;
    });
  }, [shownTasks, applied]);
  /** 待贵司首次提交的任务数（「已驳回」需修改重提，在列表中单独标注，不计入此数） */
  const toSubmit = shownTasks.filter((r) => r.status === '待服务商提交').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="服务提供方准入"
        description="药厂发起准入任务并线下提供一次性准入码；输入准入码领取任务，按药厂的材料模板提交材料，审核通过即建立合作。"
        dataRange="本服务提供方主体"
        actions={
          !readOnly ? (
            <Button variant="primary" size="sm" icon={<KeyRound size={14} />} onClick={() => setClaimOpen(true)}>
              输入准入码
            </Button>
          ) : undefined
        }
      />

      {active ? (
        /* 任务工作台：详情 + 状态内提交材料 */
        <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
          <TaskWorkspace task={active} addToast={addToast} onBack={() => setActiveId(null)} readOnly={readOnly} />
        </div>
      ) : (
        <>
          <div style={{ padding: '0 16px' }}>
            <DrawerTabs<'tasks' | 'templates'>
              tabs={[
                { key: 'tasks', label: '准入任务' },
                { key: 'templates', label: '准入模板' },
              ]}
              active={tab}
              onChange={setTab}
            />
          </div>

          {tab === 'templates' ? (
            <ProviderTemplatesTab tasks={myTasks} />
          ) : (
            <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
              {shownTasks.length === 0 ? (
                unadmitted ? (
                  /* 尚未建立合作的服务商空列表：明确准入码与企业码直连两种合作建立方式 */
                  <EmptyState
                    icon={ShieldAlert}
                    title="尚未与药厂建立合作关系"
                    description="可通过两种方式建立合作：① 输入药厂提供的 8 位准入码发起准入，审核通过后生效；② 联系合作药厂，在「合作关系」中添加本企业的企业码直接建立合作。"
                    hint={myEnterpriseCode ? `本企业码：${myEnterpriseCode}（可提供给合作药厂直接添加）` : undefined}
                    action={!readOnly ? { label: '输入准入码', onClick: () => setClaimOpen(true) } : undefined}
                  />
                ) : (
                  <EmptyState
                    icon={Inbox}
                    title="暂无准入任务"
                    description="暂无药厂发给本企业的准入任务；可请合作药厂发起准入任务并提供准入码，或联系药厂在「合作关系」中添加本企业码直接建立合作。"
                  />
                )
              ) : (
                <>
                  <FilterBar
                    fields={[
                      { id: 'kw', label: '药厂', type: 'text' as const, placeholder: '药厂名称 / 任务编号', width: 230 },
                      { id: 'status', label: '状态', type: 'select' as const, options: [{ value: '', label: '全部' }, ...VISIBLE_STATUSES.map((v) => ({ value: v, label: v }))] },
                    ]}
                    values={filters}
                    onChange={(id, val) => setFilters((p) => ({ ...p, [id]: val }))}
                    onSearch={() => setApplied(filters)}
                    onReset={() => { setFilters({ kw: '', status: '' }); setApplied({ kw: '', status: '' }); }}
                    stats={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-13)', color: '#667085' }}>
                        共 <strong style={{ color: 'var(--color-text-1)', fontFamily: mono }}>{filteredTasks.length}</strong> 条
                        {toSubmit > 0 && (
                          <button
                            onClick={() => {
                              setFilters((p) => ({ ...p, status: '待服务商提交' }));
                              setApplied((p) => ({ kw: p.kw ?? '', status: '待服务商提交' }));
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: '1px solid #F5D99A', background: '#FEF3E2', color: '#C77A16', borderRadius: 999, padding: '2px 10px', fontSize: 'var(--fs-12)', fontWeight: 600, cursor: 'pointer' }}
                          >
                            待提交 {toSubmit}
                          </button>
                        )}
                      </span>
                    }
                  />

                  <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                    {filteredTasks.length === 0 ? (
                      <EmptyState title="没有符合筛选条件的任务" description="调整搜索或状态筛选后重试。" />
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
                          <thead>
                            <tr>
                              {/* 与药厂侧任务列表同结构 5 列：对方主体 / 材料模板 / 状态 / 任务发起时间 / 操作 */}
                              {['药厂', '材料模板', '状态', '任务发起时间', '操作'].map((h) => (
                                <th key={h} style={thStyle}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTasks.map((r) => {
                              const editable = EDITABLE_STATUSES.includes(r.status) && !readOnly;
                              return (
                                <tr key={r.id}>
                                  <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--color-text-1)' }}>{r.pharmaName}</td>
                                  <td style={tdStyle}>
                                    <div style={{ fontSize: 'var(--fs-13)' }}>{r.requirementSnapshot.templateName}</div>
                                    <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)' }}>{r.templateVersion}</div>
                                  </td>
                                  <td style={tdStyle}><StatusTag status={r.status} size="sm" /></td>
                                  <td style={{ ...tdStyle, fontFamily: mono, whiteSpace: 'nowrap' }}>{fmtMDHM(r.createdAt)}</td>
                                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                      {editable ? (
                                        <Button variant="primary" size="sm" onClick={() => setActiveId(r.id)}>
                                          {r.status === '已驳回' ? '修改后重新提交' : '提交材料'}
                                        </Button>
                                      ) : (
                                        <Button variant="ghost" size="sm" onClick={() => setActiveId(r.id)}>查看详情</Button>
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
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* 输入准入码发起准入（一次性；发起即绑定本服务商主体） */}
      <Modal
        open={claimOpen}
        title="输入准入码"
        onClose={() => setClaimOpen(false)}
        width={480}
        footer={
          <>
            <Button variant="outline" onClick={() => setClaimOpen(false)}>取消</Button>
            <Button variant="primary" icon={<KeyRound size={13} />} disabled={claimCode.trim().length !== 8} onClick={handleClaim}>发起准入</Button>
          </>
        }
      >
        <div style={{ textAlign: 'center', padding: '4px 0' }}>
          <CodeInput8 value={claimCode} onChange={(v) => { setClaimCode(v); if (claimError) setClaimError(''); }} />
          <div style={{ marginTop: 10, fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>
            请输入药厂线下提供给贵司的一次性准入码；确认前可修改，发起后任务将绑定本服务提供方主体。
            <br />演示环境固定准入码：<span style={{ fontFamily: mono, fontWeight: 700, color: 'var(--color-text-2)' }}>12345678</span>
          </div>
          {claimError && <div style={{ marginTop: 8, fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{claimError}</div>}
        </div>
      </Modal>
    </div>
  );
}


// ─── 任务工作台（详情 + 状态内编辑）────────────────────────────────────────────

interface FormState {
  vendorName: string;
  creditCode: string;
  legalRep: string;
  address: string;
  contactName: string;
  contactMobile: string;
  itemResponses: Record<string, string>;
  attachments: Record<string, string[]>;
}

type CompanyFields = Pick<FormState, 'vendorName' | 'creditCode' | 'legalRep' | 'address' | 'contactName' | 'contactMobile'>;

/** 建号资料带入：租户登记的企业资料作为首次提交「企业基础资料」的默认值（登记未填的项由服务商补填） */
function companyDefaultsOf(tenantId: string): Partial<CompanyFields> {
  const tenant = getTenantRegistrySnapshot().tenants.find((t) => t.enterpriseOrgId === tenantId);
  const profile = tenant?.profile;
  if (!profile) return {};
  return {
    vendorName: profile.legalName || tenant.shortName || '',
    creditCode: profile.uscc || '',
    address: profile.address || '',
    contactName: profile.contactName || '',
    contactMobile: profile.contactPhone || '',
  };
}

function formOfTask(task: VendorAccessRecord, prefill?: VendorAccessRecord, company: Partial<CompanyFields> = {}): FormState {
  const src = task.status === '待服务商提交' && !task.submittedAt && prefill ? prefill : task;
  // 驳回重提：被驳回项的旧材料/旧填写清空，强制按驳回原因重新上传；通过项材料保留（锁定展示）
  const rejectedKeys = new Set(
    Object.entries(task.itemVerdicts ?? {}).filter(([, v]) => v.verdict === 'reject').map(([k]) => k),
  );
  return {
    // 企业基础资料：任务/既往提交优先，缺失项以建号登记资料兜底
    vendorName: src.vendorName || company.vendorName || '',
    creditCode: src.creditCode || company.creditCode || '',
    legalRep: src.legalRep || company.legalRep || '',
    address: src.address || company.address || '',
    contactName: src.contactName || company.contactName || '',
    contactMobile: src.contactMobile || company.contactMobile || '',
    itemResponses: Object.fromEntries(
      Object.entries(task.itemResponses).map(([k, v]) => [k, rejectedKeys.has(k) ? '' : v]),
    ),
    attachments: Object.fromEntries(
      Object.entries(task.attachments).map(([k, v]) => [k, rejectedKeys.has(k) ? [] : [...v]]),
    ),
  };
}

function TaskWorkspace({
  task,
  addToast,
  onBack,
  readOnly = false,
}: {
  task: VendorAccessRecord;
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  onBack: () => void;
  /** 只读（无提交权限 / 角色预览）：工作台内不开放材料编辑与提交 */
  readOnly?: boolean;
}) {
  const { myTasks, submitTaskMaterial } = useVendorAccess();
  const { previewReadOnly } = usePermission();
  const editable = EDITABLE_STATUSES.includes(task.status) && !previewReadOnly && !readOnly;
  /** 驳回重提场景：通过项锁定只读、驳回项按原因修改 */
  const isResubmit = task.status === '已驳回';
  const verdicts = task.itemVerdicts ?? {};

  const [form, setForm] = useState<FormState>(() =>
    formOfTask(task, [...myTasks].find((r) => r.submittedAt), companyDefaultsOf(task.providerTenantId ?? '')),
  );
  const [errors, setErrors] = useState<AccessValidation | null>(null);
  const [uploadFor, setUploadFor] = useState<AccessTemplateItem | null>(null);
  /** 上传弹窗中已勾选的文件名（原型仅记录文件名，不做真实解析） */
  const [pickedNames, setPickedNames] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const errorRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const snapshot = task.requirementSnapshot;
  const items = snapshot.items.filter((i) => i.kind !== 'checklist');
  const groups = useMemo(() => [...new Set(items.map((i) => i.group))], [items]);

  function setFormValue<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function handleSubmit() {
    const validation = validateApplication(items, form);
    if (validation.all > 0) {
      setErrors(validation);
      const first = [...validation.missingFiles, ...validation.insufficient, ...validation.missingForms][0];
      if (first) errorRefs.current[first.key]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setErrors(null);
    const res = submitTaskMaterial(task.id, form);
    if (res.ok) {
      addToast({
        type: 'success',
        title: isResubmit ? '已重新提交' : '已提交材料',
        description: isResubmit
          ? `修改后的材料已重新提交给${task.pharmaName}，等待药厂复审（通过项材料保留）。`
          : `已提交给${task.pharmaName}（按「${snapshot.templateName} ${task.templateVersion}」快照），等待药厂审核。`,
      });
      onBack();
    } else {
      addToast({ type: 'error', title: res.error ?? '提交失败' });
    }
  }

  function openUpload(item: AccessTemplateItem) {
    setUploadFor(item);
    setPickedNames([]);
    setUploadError('');
  }

  function addPicked(files: FileList | null) {
    if (!files || files.length === 0) return;
    const names = Array.from(files).map((f) => f.name).filter((n) => n.trim());
    setPickedNames((prev) => [...prev, ...names]);
    if (uploadError) setUploadError('');
  }

  function confirmUpload() {
    if (!uploadFor) return;
    if (pickedNames.length === 0) { setUploadError('请先选择文件'); return; }
    if (uploadFor.kind === 'file') {
      // 文件类：仅保留一份（批量勾选时取第一份），重新选择即替换
      setForm((f) => ({ ...f, attachments: { ...f.attachments, [uploadFor.key]: [pickedNames[0]] } }));
    } else {
      // 图片类：一张或多张，分次上传累计
      setForm((f) => ({ ...f, attachments: { ...f.attachments, [uploadFor.key]: [...(f.attachments[uploadFor.key] ?? []), ...pickedNames] } }));
    }
    setUploadFor(null);
  }

  function removeFile(itemKey: string, idx: number) {
    setForm((f) => ({ ...f, attachments: { ...f.attachments, [itemKey]: (f.attachments[itemKey] ?? []).filter((_, i) => i !== idx) } }));
  }

  function groupProgress(group: string) {
    const gi = items.filter((i) => i.group === group);
    const requiredItems = gi.filter((i) => i.required);
    const done = requiredItems.filter((i) => {
      if (i.kind.startsWith('form-')) return String(form.itemResponses[i.key] ?? '').trim() !== '';
      const need = Math.max(1, i.minCount ?? 1);
      return (form.attachments[i.key] ?? []).filter((x) => x.trim()).length >= need;
    });
    const insufficient = gi.some((i) => {
      if (!i.kind.startsWith('form-') && i.minCount) {
        const n = (form.attachments[i.key] ?? []).filter((x) => x.trim()).length;
        return n > 0 && n < i.minCount;
      }
      return false;
    });
    const hasError = errors ? [...errors.missingFiles, ...errors.insufficient, ...errors.missingForms].some((i) => i.group === group) : false;
    return { total: requiredItems.length, done: done.length, insufficient, hasError, satisfied: requiredItems.length > 0 && done.length === requiredItems.length };
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 返回 + 任务信息卡（药厂名称为只读信息，不可搜索/切换/跳转） */}
      <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid #F3F4F6' }}>
          <Button variant="ghost" size="sm" icon={<ChevronLeft size={14} />} onClick={onBack}>返回任务列表</Button>
        </div>
        <div style={{ padding: '14px 18px', display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--color-brand)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 'var(--fs-16)', flexShrink: 0 }}>
            {task.pharmaName.slice(0, 1)}
          </div>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--fs-15)', fontWeight: 700 }}>{task.pharmaName}</span>
              <StatusTag status={task.status} />
            </div>
            <div style={{ marginTop: 6, display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>
              <span>材料模板：{snapshot.templateName} · <strong style={{ color: 'var(--color-brand)' }}>{task.templateVersion}</strong></span>
              <span>发起时间：<span style={{ fontFamily: mono }}>{task.claimedAt || '—'}</span></span>
              {task.submittedAt && <span>最近提交：<span style={{ fontFamily: mono }}>{task.submittedAt}</span></span>}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, background: '#F9FAFB', border: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', maxWidth: 300 }}>
            <ShieldCheck size={13} style={{ color: 'var(--color-brand)', flexShrink: 0 }} />
            该任务由药厂发起，您仅可在任务授权范围内提交材料。
          </div>
        </div>
        {/* 文档 4.9：准入码横幅（待提交阶段展示 + 复制） */}
        {task.status === '待服务商提交' && task.admissionCode && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', borderTop: '1px dashed #F3F4F6', background: '#FDFDFB' }}>
            <KeyRound size={14} style={{ color: 'var(--color-brand)', flexShrink: 0 }} />
            <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>准入码</span>
            <span style={{ fontFamily: mono, fontSize: 18, fontWeight: 700, letterSpacing: '0.18em', color: 'var(--color-brand)' }}>{task.admissionCode}</span>
            <Button variant="outline" size="sm" onClick={() => addToast({ type: 'info', title: '（演示）准入码已复制', description: '原型不访问剪贴板，请手动记录。' })}>复制</Button>
          </div>
        )}
      </div>

      {/* 已驳回：按项退回（新口径）显示驳回统计；存量旧数据回退整单原因 */}
      {task.status === '已驳回' && (task.itemVerdicts ? (() => {
        const vs = Object.values(task.itemVerdicts!);
        const rj = vs.filter((v) => v.verdict === 'reject').length;
        return (
          <div style={{ padding: '14px 16px', borderRadius: 8, background: '#FEECEC', border: '1px solid #F5C6C6' }}>
            <div style={{ fontSize: 'var(--fs-13)', color: '#C73A3A', lineHeight: 1.7 }}>
              <strong>审核退回修改：</strong>{rj} 项材料被驳回（见各项红字原因），请修改后在原任务上重新提交；其余 {vs.length - rj} 项已通过、锁定不可修改。
            </div>
          </div>
        );
      })() : (
        <div style={{ padding: '14px 16px', borderRadius: 8, background: '#F3F4F6', border: '1px solid #E5E7EB' }}>
          <div style={{ fontSize: 'var(--fs-13)', color: '#374151' }}>
            药厂驳回，原因：<strong>{task.rejectionReason ?? '—'}</strong>
          </div>
        </div>
      ))}
      {/* 终态原因横幅（已撤回必须显示原因，并禁用材料提交；已驳回走按项结论横幅） */}
      {CLOSED_REASON_OF[task.status] && (
        <div style={{ padding: '14px 16px', borderRadius: 8, background: '#F3F4F6', border: '1px solid #E5E7EB' }}>
          <div style={{ fontSize: 'var(--fs-13)', color: '#374151' }}>
            {CLOSED_LABEL_OF[task.status]}，原因：<strong>{closedReasonText(task)}</strong>
          </div>
        </div>
      )}
      {task.status === '审核中' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 8, background: '#EBF2FE', border: '1px solid #C9DDF7', fontSize: 'var(--fs-13)', color: '#2F6BCE' }}>
          <FileText size={14} />
          材料已提交，等待{task.pharmaName}审核。
        </div>
      )}
      {task.status === '已准入' && (
        <div style={{ padding: '12px 16px', borderRadius: 8, background: '#E6F5ED', border: '1px solid #C8E9D6', fontSize: 'var(--fs-13)', color: '#248A5A' }}>
          已于 {task.approvedAt} 由 {task.reviewedBy} 审核通过，已准入（长期有效，不设有效期起止）。
        </div>
      )}

      {/* 编辑态：企业基础资料 + 材料清单（按任务快照，不随药厂模板调整变化） */}
      {editable && (
        <>
          <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px', borderBottom: '1px solid #F3F4F6' }}>
              <StepDot n={1} />
              <div>
                <div style={{ fontSize: 'var(--fs-14)', fontWeight: 700 }}>企业基础资料</div>
                <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginTop: 1 }}>提交后展示给药厂审核方</div>
              </div>
            </div>
            <div style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px 14px' }}>
              {([
                { key: 'vendorName', label: '公司名称', mono: false },
                { key: 'creditCode', label: '统一社会信用代码', mono: true },
                { key: 'legalRep', label: '法定代表人', mono: false },
                { key: 'address', label: '注册地址', mono: false },
                { key: 'contactName', label: '联系人姓名', mono: false },
                { key: 'contactMobile', label: '联系电话', mono: true },
              ] as const).map((f) => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', gridColumn: f.key === 'address' ? '1 / -1' : undefined }}>
                  {f.label} <span style={{ color: '#C73A3A' }}>*</span>
                  <input
                    value={form[f.key]}
                    onChange={(e) => setFormValue(f.key, e.target.value)}
                    placeholder={f.key === 'creditCode' ? '18 位统一社会信用代码' : f.key === 'contactMobile' ? '11 位手机号' : `请输入${f.label}`}
                    style={{ ...appInputStyle, minWidth: 0, width: '100%', fontWeight: 400, fontFamily: f.mono ? mono : undefined }}
                  />
                </label>
              ))}
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px' }}>
              <StepDot n={2} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 'var(--fs-14)', fontWeight: 700 }}>
                  {task.pharmaName} · {snapshot.templateName} {task.templateVersion} 准入材料清单
                </div>
                <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginTop: 1 }}>
                  共 {items.length} 项 · 必传 {items.filter((i) => i.required).length} 项
                </div>
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {groups.map((g) => (
                  <span key={g} style={{ fontSize: 10, padding: '2px 8px', borderRadius: 999, background: 'var(--color-brand-subtle)', color: 'var(--color-brand)', fontWeight: 600 }}>
                    {g}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 校验错误汇总条 */}
              {errors && errors.all > 0 && (
            <div className="va-fade-in" style={{ display: 'flex', gap: 10, padding: '12px 16px', borderRadius: 8, background: '#FEECEC', border: '1px solid #F5C6C6' }}>
              <Ban size={15} style={{ color: '#C73A3A', flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 'var(--fs-13)', color: '#C73A3A' }}>
                <strong>还有 {errors.all} 处未完成，请补充后提交：</strong>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 3, fontSize: 'var(--fs-12)' }}>
                  {errors.missingFiles.length > 0 && <span>· 必传材料缺失 {errors.missingFiles.length} 项</span>}
                  {errors.insufficient.length > 0 && <span>· 图片数量不足 {errors.insufficient.length} 项</span>}
                  {errors.missingForms.length > 0 && <span>· 必填项未填 {errors.missingForms.length} 项</span>}
                </div>
              </div>
            </div>
          )}

          {/* 分组清单 */}
          {groups.map((group) => {
            const gi = items.filter((i) => i.group === group);
            const progress = groupProgress(group);
            return (
              <div key={group}>
                <GroupHeader
                  name={group}
                  count={gi.length}
                  right={
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {progress.insufficient ? (
                        <span style={{ fontSize: 'var(--fs-11)', fontWeight: 600, color: '#C73A3A', background: '#FEECEC', padding: '2px 8px', borderRadius: 999 }}>存在份数不足</span>
                      ) : progress.satisfied ? (
                        <span style={{ fontSize: 'var(--fs-11)', fontWeight: 600, color: '#248A5A', background: '#E6F5ED', padding: '2px 8px', borderRadius: 999 }}>✓ 已满足本组要求</span>
                      ) : (
                        <span style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)' }}>必填 {progress.total} · 已完成 {progress.done}</span>
                      )}
                    </span>
                  }
                />
                <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                  {gi.map((item, idx) => (
                    <MaterialItemRow
                      key={item.key}
                      item={item}
                      form={form}
                      hasError={errors ? [...errors.missingFiles, ...errors.insufficient, ...errors.missingForms].some((i) => i.key === item.key) : false}
                      isLast={idx === gi.length - 1}
                      rowRef={(el) => (errorRefs.current[item.key] = el)}
                      onOpenUpload={() => openUpload(item)}
                      onRemoveFile={(i) => removeFile(item.key, i)}
                      onResponse={(v) => setFormValue('itemResponses', { ...form.itemResponses, [item.key]: v })}
                      onToast={addToast}
                      resubmitVerdict={isResubmit ? verdicts[item.key] : undefined}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {/* 底部吸底操作条 */}
          <div style={{ position: 'sticky', bottom: -16, margin: '0 -16px -16px', padding: '12px 16px', background: 'rgba(255,255,255,0.96)', borderTop: '1px solid var(--color-border)', display: 'flex', justifyContent: 'flex-end', gap: 8, zIndex: 10, backdropFilter: 'none' }}>
            <Button variant="outline" onClick={onBack}>暂不提交，返回列表</Button>
            <Button variant="primary" onClick={handleSubmit}>{isResubmit ? '修改完成，重新提交 →' : '提交材料 →'}</Button>
          </div>
        </>
      )}

      {/* 只读态：已提交材料快照 + 处理历史（审核中/已准入/终态） */}
      {!editable && (
        <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 12px' }}>
              已提交材料（{snapshot.templateName} {task.templateVersion} 快照）
            </div>
            {task.submittedAt ? (
              <SnapshotItemsView
                snapshot={snapshot}
                attachments={task.attachments}
                responses={task.itemResponses}
                filterChecklist
                licenseData={task}
                onToast={addToast}
              />
            ) : (
              <EmptyState icon={FileText} title="尚未提交材料" description="药厂撤回任务前您未提交材料，材料区不开放。" />
            )}
          </div>
          <div>
            <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 12px' }}>处理历史</div>
            <HistoryTimeline history={task.history} />
          </div>
        </div>
      )}

      {/* 上传弹窗（文件类=仅一份，可批量勾选；图片类=一至多张；原型仅记录文件名） */}
      <Modal
        open={!!uploadFor}
        title={uploadFor ? `${uploadFor.kind === 'image' ? '上传图片' : '上传文件'} · ${uploadFor.name}` : ''}
        onClose={() => setUploadFor(null)}
        width={480}
        footer={
          <>
            <Button variant="outline" onClick={() => setUploadFor(null)}>取消</Button>
            <Button variant="primary" icon={<Upload size={13} />} disabled={pickedNames.length === 0} onClick={confirmUpload}>确认上传</Button>
          </>
        }
      >
        {uploadFor && (
          <>
            <div style={{ marginBottom: 12, padding: '9px 12px', borderRadius: 6, background: '#F9FAFB', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', lineHeight: 1.7 }}>
              {uploadFor.kind === 'image'
                ? <>可一次选择多张图片，分次上传累计；{uploadFor.minCount ? <>药厂要求至少 <strong>{uploadFor.minCount}</strong> 张。</> : '数量不限。'}</>
                : <>支持批量选择文件，但本项仅保留 <strong>1 份</strong>；重新选择即替换。</>}
            </div>
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => { addPicked(e.target.files); e.target.value = ''; }}
            />
            <button
              onClick={() => uploadInputRef.current?.click()}
              style={{
                width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                padding: '20px 16px', borderRadius: 8, cursor: 'pointer',
                border: '1.5px dashed var(--color-border-strong)', background: '#FAFBFC', color: '#667085',
              }}
            >
              <Upload size={18} style={{ color: 'var(--color-brand)' }} />
              <span style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)' }}>
                {uploadFor.kind === 'image' ? '选择图片（可多选）' : '选择文件（可批量勾选）'}
              </span>
              <span style={{ fontSize: 'var(--fs-12)' }}>原型仅记录文件名，不做真实文件解析</span>
            </button>

            {pickedNames.length > 0 && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                {(uploadFor.kind === 'file' ? pickedNames.slice(0, 1) : pickedNames).map((n, i) => (
                  <FileChip key={`${n}-${i}`} name={n} onRemove={() => setPickedNames((p) => p.filter((_, idx) => idx !== (uploadFor.kind === 'file' ? 0 : i)))} />
                ))}
                {uploadFor.kind === 'file' && pickedNames.length > 1 && (
                  <div style={{ fontSize: 'var(--fs-12)', color: '#C77A16' }}>已批量勾选 {pickedNames.length} 个文件，确认后仅保留第一份。</div>
                )}
              </div>
            )}

            {uploadError && <div style={{ marginTop: 8, fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{uploadError}</div>}
          </>
        )}
      </Modal>
    </div>
  );
}

/** 终态原因字段映射（已撤回显示原因；已驳回走按项结论横幅，存量旧数据在横幅内回退整单原因） */
const CLOSED_REASON_OF: Partial<Record<string, (r: VendorAccessRecord) => string>> = {
  已撤回: (r) => r.withdrawalReason ?? '',
};

const CLOSED_LABEL_OF: Record<string, string> = {
  已撤回: '药厂已撤回该任务',
};

function closedReasonText(task: VendorAccessRecord): string {
  return CLOSED_REASON_OF[task.status]?.(task) || '—';
}

function StepDot({ n }: { n: number }) {
  return (
    <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--color-brand)', color: '#fff', fontSize: 'var(--fs-12)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {n}
    </div>
  );
}

// ─── 材料清单项行（按 kind 渲染）──────────────────────────────────────────────

function MaterialItemRow({
  item,
  form,
  hasError,
  isLast,
  rowRef,
  onOpenUpload,
  onRemoveFile,
  onResponse,
  onToast,
  resubmitVerdict,
}: {
  item: AccessTemplateItem;
  form: FormState;
  hasError: boolean;
  isLast: boolean;
  rowRef: (el: HTMLDivElement | null) => void;
  onOpenUpload: () => void;
  onRemoveFile: (idx: number) => void;
  onResponse: (value: string) => void;
  onToast: (msg: { type: 'info'; title: string; description?: string }) => void;
  /** 驳回重提场景的项级结论：pass=锁定只读，reject=红条原因+正常编辑 */
  resubmitVerdict?: AccessItemVerdict;
}) {
  const files = form.attachments[item.key] ?? [];
  const response = String(form.itemResponses[item.key] ?? '');
  const isUpload = item.kind === 'file' || item.kind === 'image';
  const lockedPass = resubmitVerdict?.verdict === 'pass';
  const rejected = resubmitVerdict?.verdict === 'reject';
  const rowStyle = hasError
    ? { borderLeft: '3px solid #C73A3A', background: '#FFFBF5' }
    : { borderLeft: '3px solid transparent' };

  return (
    <div ref={rowRef} style={{ padding: '13px 16px', borderBottom: isLast ? 'none' : '1px solid #F3F4F6', ...rowStyle, ...(lockedPass ? { background: '#FAFDFB' } : null) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <ItemMetaRow item={item} />
      </div>

      {item.templateRef && (
            <div style={{ margin: '9px 0 0 38px' }}>
              <RefMaterialTag refMat={item.templateRef} onToast={onToast} />
            </div>
          )}

      {rejected && (
        <div style={{ margin: '9px 0 0 38px' }}>
          <VerdictBadge verdict="reject" reason={resubmitVerdict.reason} />
        </div>
      )}

      {lockedPass ? (
        /* 驳回重提：上轮已通过的项锁定只读，材料保留、不可修改 */
        <div style={{ margin: '10px 0 0 38px', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
          <VerdictBadge verdict="pass" />
          {!isUpload && response.trim() !== '' && (
            <div style={{ fontSize: 'var(--fs-13)' }}>
              <span style={{ color: 'var(--color-text-3)' }}>填写值：</span>
              <strong>{response}</strong>
            </div>
          )}
          {isUpload && files.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {files.map((f, i) => <FileChip key={`${f}-${i}`} name={f} />)}
            </div>
          )}
          <span style={{ fontSize: 'var(--fs-11)', color: '#9CA3AF' }}>该项已通过审核，无需修改。</span>
        </div>
      ) : (
        <>
          {isUpload && (
            <div style={{ margin: '10px 0 0 38px', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
              {item.kind === 'image' ? (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {files.map((f, i) => (
                      <div key={`${f}-${i}`} style={{ position: 'relative', width: 64, height: 64, borderRadius: 8, overflow: 'hidden', background: 'var(--color-brand-subtle)', border: '1.5px solid color-mix(in srgb, var(--color-brand) 30%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FileText size={18} style={{ color: 'var(--color-brand)' }} />
                        <button
                          onClick={() => onRemoveFile(i)}
                          title="移除"
                          style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, borderRadius: '50%', border: 'none', background: '#C73A3A', color: '#fff', fontSize: 10, lineHeight: 1, cursor: 'pointer' }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={onOpenUpload}
                      style={{ width: 64, height: 64, borderRadius: 8, border: '1.5px dashed color-mix(in srgb, var(--color-brand) 40%, transparent)', background: '#FAFBFC', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, color: 'var(--color-brand)' }}
                    >
                      <Upload size={14} />
                      <span style={{ fontSize: 10 }}>添加照片</span>
                    </button>
                  </div>
                  {item.minCount ? <CountHint current={files.filter((f) => f.trim()).length} min={item.minCount} unit="张" /> : null}
                </>
              ) : (
                <>
                  {files.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {files.slice(0, 1).map((f, i) => (
                        <FileChip key={`${f}-${i}`} name={f} onRemove={() => onRemoveFile(i)} />
                      ))}
                    </div>
                  )}
                  <Button variant="outline" size="sm" icon={<Upload size={13} />} onClick={onOpenUpload}>
                    {files.length > 0 ? '重新上传（替换）' : '上传文件'}
                  </Button>
                </>
              )}
            </div>
          )}

          {item.kind.startsWith('form-') && (
            <div style={{ margin: '10px 0 0 38px' }}>
              {item.kind === 'form-text' && (
                <input value={response} onChange={(e) => onResponse(e.target.value)} placeholder="请输入" style={appInputStyle} />
              )}
              {item.kind === 'form-number' && (
                <input type="number" value={response} onChange={(e) => onResponse(e.target.value)} placeholder="0" style={{ ...appInputStyle, maxWidth: 140, fontFamily: mono }} />
              )}
              {item.kind === 'form-date' && (
                <input type="date" value={response} onChange={(e) => onResponse(e.target.value)} style={appInputStyle} />
              )}
              {item.kind === 'form-select' && (
                (item.options?.length ?? 0) <= 3 ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(item.options ?? []).map((opt) => (
                      <label
                        key={opt}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 'var(--fs-13)',
                          border: response === opt ? '1.5px solid var(--color-brand)' : '1px solid var(--color-border)',
                          background: response === opt ? 'var(--color-brand-subtle)' : '#fff',
                          fontWeight: response === opt ? 600 : 400,
                        }}
                      >
                        <input type="radio" name={`va-${item.key}`} checked={response === opt} onChange={() => onResponse(opt)} style={{ accentColor: 'var(--color-brand)' }} />
                        {opt}
                      </label>
                    ))}
                  </div>
                ) : (
                  <select value={response} onChange={(e) => onResponse(e.target.value)} style={appInputStyle}>
                    <option value="">请选择…</option>
                    {(item.options ?? []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                )
              )}
            </div>
          )}
        </>
      )}

      <div style={{ margin: '9px 0 0 38px' }}>
        <SharedAuditPoints item={item} />
      </div>
    </div>
  );
}

const appInputStyle: CSSProperties = {
  border: '1px solid var(--color-border-strong)', borderRadius: 6, padding: '8px 10px',
  fontSize: 'var(--fs-13)', outline: 'none', background: '#fff', minWidth: 200,
};
