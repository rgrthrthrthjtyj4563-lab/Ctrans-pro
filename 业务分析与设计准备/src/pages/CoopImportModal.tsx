/**
 * 新增外部已准入合作弹窗 · 药厂侧（单家快速添加 + CSV 批量导入双模式）
 * 适用于客户已在本厂自有系统或线下完成准入审核的服务商，直接建立生效合作关系。
 * 校验口径：已注册 → 租户正常 → 非生效/非暂停关系 → 无在途准入任务（含待服务商提交/审核中/已驳回）；
 * 历史终止方向允许重新建立（新建生效周期，历史保留）。
 * 提交统一走 cooperationModel.importRelationshipsBatch 整批原子落库。
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { FileText, Search, Upload, UserPlus } from 'lucide-react';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import type { ToastMessage } from '../components/Toast';
import { usePermission } from '../context/PermissionContext';
import { PROVIDER_USCC_OF_ORG, useVendorAccess } from '../context/VendorAccessContext';
import { getTenantRegistrySnapshot } from '../data/tenantRegistry';
import {
  importRelationshipsBatch,
  relationshipBetween,
  relationshipSourceLabel,
} from '../data/cooperationModel';
import { EXTERNAL_IMPORT_DECLARATION } from './vendor-management/parts';
import { DrawerTabs } from './vendor-access/shared';
import { Field, InfoBanner, inputStyle } from './permUi';

const mono = "'JetBrains Mono', monospace";
const INFLIGHT_ACCESS_STATUSES = ['待服务商提交', '审核中', '已驳回'];

interface ProviderCandidate {
  orgId: string;
  name: string;
  uscc: string;
  status: string;
}

/** 汇总系统全部已注册服务商（注册中心优先 + 内置映射兜底） */
function allRegisteredProviders(): ProviderCandidate[] {
  const byOrg = new Map<string, ProviderCandidate>();
  for (const t of getTenantRegistrySnapshot().tenants) {
    if (t.type !== 'provider') continue;
    byOrg.set(t.enterpriseOrgId, {
      orgId: t.enterpriseOrgId,
      name: t.legalName,
      uscc: t.uscc.trim().toUpperCase(),
      status: t.status,
    });
  }
  for (const [orgId, v] of Object.entries(PROVIDER_USCC_OF_ORG)) {
    if (byOrg.has(orgId)) continue;
    byOrg.set(orgId, { orgId, name: v.name, uscc: v.uscc.toUpperCase(), status: 'active' });
  }
  return [...byOrg.values()];
}

/** 按统一社会信用代码定位服务商主体 */
function lookupProvider(uscc: string): ProviderCandidate | null {
  const u = uscc.trim().toUpperCase();
  if (!u) return null;
  return allRegisteredProviders().find((p) => p.uscc === u) ?? null;
}

/** 真实下载 CSV 模板 */
function downloadTemplate() {
  const csv = '\uFEFF服务商名称,统一社会信用代码\n（示例，请删除此行）某某医药科技有限公司,91330100MA27WXY000\n';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '服务商导入模板.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sizeTextOf(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

interface ImportRow {
  name: string;
  uscc: string;
}

interface ValidatedRow extends ImportRow {
  lineNo: number;
  registeredName?: string;
  nameMismatch?: boolean;
  recreateHint?: boolean;
  error?: string;
}

export function CoopImportModal({
  pharmaTenantId,
  addToast,
  onClose,
  onImported,
}: {
  pharmaTenantId: string;
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  onClose: () => void;
  onImported?: (providerTenantIds: string[]) => void;
}) {
  const { principal, logAudit } = usePermission();
  const { records } = useVendorAccess();

  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [declared, setDeclared] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // ── 单家快速添加状态 ──
  const [singleUscc, setSingleUscc] = useState('');

  // ── CSV 批量导入状态 ──
  const [file, setFile] = useState<{ name: string; sizeText: string } | null>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  /** 可快捷选用的未合作/已终止服务商候选 */
  const selectableProviders = useMemo(() => {
    return allRegisteredProviders().filter((p) => {
      if (p.status !== 'active') return false;
      const rel = relationshipBetween(pharmaTenantId, p.orgId);
      return !rel || rel.status === 'terminated';
    });
  }, [pharmaTenantId]);

  /** 校验单家服务商建联条件 */
  function validateProviderCandidate(provider: ProviderCandidate | null): {
    error?: string;
    recreateHint?: boolean;
    relStatusLabel: string;
    inflightStatus?: string;
  } {
    if (!provider) {
      return { error: '该服务商尚未注册本系统，请先由软件服务方完成企业开户', relStatusLabel: '—' };
    }
    if (provider.status !== 'active') {
      return {
        error: '对方平台服务已暂停，暂不能建立合作',
        relStatusLabel: '—',
      };
    }
    const rel = relationshipBetween(pharmaTenantId, provider.orgId);
    const relStatusLabel = !rel
      ? '尚未合作'
      : rel.status === 'active'
        ? `合作中（${relationshipSourceLabel(rel.source)}）`
        : rel.status === 'paused'
          ? '已暂停'
          : '已终止（可重建新周期）';
    if (rel?.status === 'active') {
      return { error: `合作关系已生效（${relationshipSourceLabel(rel.source)}），无需重复建立`, relStatusLabel };
    }
    if (rel?.status === 'paused') {
      return { error: '存在暂停中的合作，请直接在合作关系台账执行「恢复」', relStatusLabel };
    }
    const inflight = records.find(
      (t) =>
        t.pharmaTenantId === pharmaTenantId &&
        t.providerTenantId === provider.orgId &&
        INFLIGHT_ACCESS_STATUSES.includes(t.status),
    );
    if (inflight) {
      return {
        error: `该方向存在在途准入任务（${inflight.status}），请先完成审核或撤回任务`,
        relStatusLabel,
        inflightStatus: inflight.status,
      };
    }
    return { recreateHint: rel?.status === 'terminated', relStatusLabel };
  }

  const singleCheck = useMemo(() => {
    const trimmed = singleUscc.trim().toUpperCase();
    if (!trimmed) return null;
    if (!/^[0-9A-Z]{18}$/.test(trimmed)) {
      return { formatError: '请输入完整的 18 位统一社会信用代码' };
    }
    const provider = lookupProvider(trimmed);
    const check = validateProviderCandidate(provider);
    return { provider, ...check };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleUscc, records, pharmaTenantId]);

  const validated = useMemo<ValidatedRow[]>(() => {
    if (!rows) return [];
    return rows.map((r, idx) => {
      const errors: string[] = [];
      let registeredName: string | undefined;
      let nameMismatch = false;
      let recreateHint = false;
      if (!r.name.trim()) errors.push('服务商名称为空');
      if (!/^[0-9A-Z]{18}$/.test(r.uscc.trim().toUpperCase())) {
        errors.push('统一社会信用代码须为 18 位');
      } else {
        const dup = rows.findIndex((x, j) => j < idx && x.uscc.trim().toUpperCase() === r.uscc.trim().toUpperCase());
        if (dup >= 0) {
          errors.push(`与第 ${dup + 2} 行重复（文件内重复）`);
        } else {
          const provider = lookupProvider(r.uscc);
          registeredName = provider?.name;
          if (provider && r.name.trim() && r.name.trim() !== provider.name) {
            nameMismatch = true;
          }
          const check = validateProviderCandidate(provider);
          if (check.error) errors.push(check.error);
          if (check.recreateHint) recreateHint = true;
        }
      }
      return {
        ...r,
        lineNo: idx + 2,
        registeredName,
        nameMismatch,
        recreateHint,
        error: errors.join('；') || undefined,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, records, pharmaTenantId]);

  const okCount = validated.filter((r) => !r.error).length;
  const errCount = validated.length - okCount;
  const canSubmitSingle =
    Boolean(singleCheck && 'provider' in singleCheck && singleCheck.provider && !singleCheck.error) && declared && !submitting;
  const canSubmitBatch = rows !== null && validated.length > 0 && errCount === 0 && declared && !submitting;

  function pickFile(f: File | null) {
    if (!f) return;
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      addToast({
        type: 'info',
        title: '请使用 CSV 格式上传',
        description: 'Excel 文件请「另存为 CSV UTF-8（逗号分隔）」后重新上传。',
      });
      return;
    }
    if (!lower.endsWith('.csv')) {
      addToast({ type: 'error', title: '仅支持 .csv 文件' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '').replace(/^\uFEFF/, '');
      const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const out: ImportRow[] = [];
      lines.forEach((line, i) => {
        const cols = line.split(/[,，\t]/).map((s) => s.trim());
        if (i === 0 && /名称|信用代码/.test(cols.join(''))) return;
        out.push({ name: cols[0] ?? '', uscc: cols[1] ?? '' });
      });
      setFile({ name: f.name, sizeText: sizeTextOf(f.size) });
      setRows(out);
      if (out.length === 0) {
        addToast({ type: 'error', title: '未解析到数据行', description: '请确认文件内容：每行 = 服务商名称, 统一社会信用代码。' });
      }
    };
    reader.readAsText(f);
  }

  function resetBatch() {
    setFile(null);
    setRows(null);
  }

  function executeSubmit(providerRows: Array<{ orgId: string; name: string }>, batchMode: boolean) {
    setSubmitting(true);
    const res = importRelationshipsBatch({
      pharmaTenantId,
      rows: providerRows.map((p) => ({ providerTenantId: p.orgId })),
      actor: principal.name,
      importBatchId: `imp-${Date.now().toString(36)}`,
      declaration: EXTERNAL_IMPORT_DECLARATION,
    });
    setSubmitting(false);
    if (!res.ok || !res.created) {
      addToast({
        type: 'error',
        title: batchMode ? '导入未执行（整批未写入）' : '建立合作失败',
        description: `${res.error ?? '操作失败'}——请核对状态后重试。`,
      });
      return;
    }
    for (const a of res.audits) {
      logAudit({
        module: '合作关系',
        action: batchMode ? '导入合作服务商（外部已准入）' : '单家新增外部已准入合作',
        target: a.target,
        resource: 'cooperation.import',
        reason: EXTERNAL_IMPORT_DECLARATION,
        afterSummary: a.detail,
      });
    }
    if (batchMode) {
      logAudit({
        module: '合作关系',
        action: '批量导入合作服务商（外部已准入）',
        target: `共 ${res.created.length} 家`,
        resource: 'cooperation.import',
        reason: EXTERNAL_IMPORT_DECLARATION,
        afterSummary: `校验通过 ${okCount} 行 · 成功导入 ${res.created.length} 家 · 驳回 0 行（整批原子提交）`,
      });
    }
    addToast({
      type: 'success',
      title: batchMode
        ? `已导入 ${res.created.length} 家，合作即时生效（外部准入）`
        : `已与「${providerRows[0]?.name}」建立合作（外部准入）`,
      description: '承接业务还需配置品种授权，可在合作关系列表行点击「业务授权」继续配置。',
    });
    onImported?.(res.created.map((c) => c.providerTenantId));
    onClose();
  }

  function handleConfirm() {
    if (mode === 'single') {
      if (!singleCheck || !('provider' in singleCheck) || !singleCheck.provider || singleCheck.error) return;
      executeSubmit([{ orgId: singleCheck.provider.orgId, name: singleCheck.provider.name }], false);
      return;
    }
    const okRows = validated.filter((r) => !r.error);
    const providerRows = okRows
      .map((row) => lookupProvider(row.uscc))
      .filter((p): p is ProviderCandidate => !!p);
    executeSubmit(providerRows, true);
  }

  const tdBase: CSSProperties = { padding: '9px 12px', fontSize: 'var(--fs-13)', borderBottom: '1px solid #F3F4F6' };

  return (
    <Modal
      open
      title="新增外部已准入合作"
      onClose={onClose}
      width={760}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>取消</Button>
          {mode === 'single' ? (
            <Button variant="primary" disabled={!canSubmitSingle} onClick={handleConfirm}>
              {declared ? '确认建立合作' : '确认建立合作（须勾选声明）'}
            </Button>
          ) : (
            <Button variant="primary" disabled={!canSubmitBatch} onClick={handleConfirm}>
              {rows === null || validated.length === 0
                ? '请先上传名单文件'
                : errCount > 0
                  ? '存在错误行，全部驳回'
                  : declared
                    ? `确认导入 ${okCount} 家`
                    : `确认导入 ${okCount} 家（须勾选声明）`}
            </Button>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <DrawerTabs<'single' | 'batch'>
          tabs={[
            { key: 'single', label: '单家快速添加' },
            { key: 'batch', label: 'CSV 批量导入' },
          ]}
          active={mode}
          onChange={setMode}
        />

        <InfoBanner>
          适用于<strong>已在贵司内部系统或线下完成准入审核</strong>的服务商：直接建立生效合作，无需在平台重复提交资质材料。目标服务商须已在本系统完成开户且平台服务正常。
        </InfoBanner>

        {mode === 'single' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {selectableProviders.length > 0 && (
              <Field label="快捷选择已开户未合作服务商（可选）" hint="选定后将自动填入对应统一社会信用代码">
                <select
                  value={selectableProviders.some((p) => p.uscc === singleUscc.trim().toUpperCase()) ? singleUscc.trim().toUpperCase() : ''}
                  onChange={(e) => setSingleUscc(e.target.value)}
                  style={inputStyle}
                >
                  <option value="">请选择或直接在下方输入 18 位统一社会信用代码…</option>
                  {selectableProviders.map((p) => (
                    <option key={p.orgId} value={p.uscc}>
                      {p.name}（{p.uscc}）
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="统一社会信用代码" required hint="输入 18 位代码后自动校验系统注册主体与当前合作状态">
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, color: '#9CA3AF' }} aria-hidden />
                <input
                  value={singleUscc}
                  onChange={(e) => setSingleUscc(e.target.value.toUpperCase().slice(0, 18))}
                  placeholder="例如：91310115MA1K38889X"
                  style={{ ...inputStyle, paddingLeft: 32, fontFamily: mono }}
                />
              </div>
            </Field>

            {singleCheck && 'formatError' in singleCheck && (
              <div style={{ padding: '9px 12px', borderRadius: 6, background: '#FFF7F7', border: '1px solid #F5C6C6', fontSize: 'var(--fs-12)', color: '#C73A3A' }}>
                {singleCheck.formatError}
              </div>
            )}

            {singleCheck && 'provider' in singleCheck && (
              <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                <div style={{ padding: '8px 14px', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#475467', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={13} /> 主体核验结果
                </div>
                {singleCheck.provider ? (
                  <div style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px 16px', fontSize: 'var(--fs-13)' }}>
                    <div>
                      <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>系统注册名称</div>
                      <div style={{ fontWeight: 600 }}>{singleCheck.provider.name}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>统一社会信用代码</div>
                      <div style={{ fontFamily: mono }}>{singleCheck.provider.uscc}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>平台服务状态</div>
                      <div>
                        {singleCheck.provider.status === 'active' ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 6px', borderRadius: 9999, fontSize: '11px', fontWeight: 500, lineHeight: 1, backgroundColor: '#E6F5ED', color: '#248A5A' }}>
                            <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#248A5A' }} />
                            正常
                          </span>
                        ) : (
                          <span
                            title="对方平台服务已暂停，暂不能建立合作"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 6px', borderRadius: 9999, fontSize: '11px', fontWeight: 500, lineHeight: 1, backgroundColor: '#FEECEC', color: '#C73A3A', cursor: 'help' }}
                          >
                            <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#C73A3A' }} />
                            异常
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>当前合作状态</div>
                      <div style={{ fontWeight: 500 }}>{singleCheck.relStatusLabel}</div>
                    </div>
                  </div>
                ) : null}

                {singleCheck.error ? (
                  <div style={{ padding: '10px 14px', background: '#FEECEC', borderTop: singleCheck.provider ? '1px solid #F5C6C6' : undefined, fontSize: 'var(--fs-12)', color: '#C73A3A' }}>
                    {singleCheck.error}
                  </div>
                ) : (
                  <div style={{ padding: '10px 14px', background: '#E6F5ED', borderTop: '1px solid #C8E9D6', fontSize: 'var(--fs-12)', color: '#248A5A', fontWeight: 500 }}>
                    ✓ 核验通过，可建立生效合作{singleCheck.recreateHint ? '（该服务商存在历史终止记录，将新建合作周期并保留历史档案）' : ''}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-2)' }}>
              模板列：<strong>服务商名称、统一社会信用代码</strong>（仅 CSV UTF-8，Excel 请另存为 CSV 上传）。{' '}
              <a
                style={{ color: 'var(--color-brand)', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                onClick={downloadTemplate}
              >
                下载 CSV 模板
              </a>
            </div>

            <input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              style={{ display: 'none' }}
              onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
            />
            <div
              onClick={() => inputRef.current?.click()}
              style={{
                border: '1.5px dashed var(--color-border-strong)', borderRadius: 8, background: '#FAFBFC', cursor: 'pointer',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '18px 16px', textAlign: 'center',
              }}
            >
              <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--color-brand-subtle)', color: 'var(--color-brand)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Upload size={16} />
              </div>
              <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)' }}>点击选择 CSV 文件上传</div>
              <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>《服务商导入模板》· 填写服务商名称与统一社会信用代码</div>
            </div>

            {file && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#F9FAFB', border: '1px solid var(--color-border)', borderRadius: 6, fontSize: 'var(--fs-12)' }}>
                <FileText size={14} style={{ color: 'var(--color-brand)' }} />
                <span style={{ fontWeight: 600 }}>{file.name}</span>
                <span style={{ color: 'var(--color-text-3)' }}>{file.sizeText}</span>
                <span style={{ color: '#C73A3A', cursor: 'pointer', marginLeft: 'auto' }} onClick={resetBatch}>移除</span>
              </div>
            )}

            {rows !== null && validated.length > 0 && (
              <div>
                <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: 'var(--color-text-2)', marginBottom: 8 }}>
                  校验预览<span style={{ fontWeight: 400, color: 'var(--color-text-3)' }}>（存在任何错误行时整批驳回，避免半批导入）</span>
                </div>
                <div style={{ border: '1px solid var(--color-border)', borderRadius: 6, overflow: 'hidden' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          {['行', '导入名称', '系统注册名称', '统一社会信用代码', '校验结果'].map((h) => (
                            <th key={h} style={{ textAlign: 'left', padding: '8px 12px', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#667085', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {validated.map((r) => (
                          <tr key={r.lineNo} style={{ background: r.error ? '#FFF7F7' : undefined }}>
                            <td style={{ ...tdBase, fontFamily: mono, color: 'var(--color-text-3)' }}>{r.lineNo}</td>
                            <td style={tdBase}>{r.name || '—'}</td>
                            <td style={tdBase}>
                              {r.registeredName ? (
                                <span style={{ color: r.nameMismatch ? '#C77A16' : 'var(--color-text-1)', fontWeight: r.nameMismatch ? 600 : 400 }}>
                                  {r.registeredName}
                                  {r.nameMismatch && <span style={{ display: 'block', fontSize: 'var(--fs-11)' }}>与导入名称不一致，将以系统注册名为准</span>}
                                </span>
                              ) : '—'}
                            </td>
                            <td style={{ ...tdBase, fontFamily: mono }}>{r.uscc || '—'}</td>
                            <td style={tdBase}>
                              {r.error ? (
                                <span style={{ fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{r.error}</span>
                              ) : (
                                <span style={{ fontSize: 'var(--fs-12)', color: '#248A5A', fontWeight: 600 }}>
                                  ✓ 通过{r.recreateHint ? '（终止后重建）' : ''}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div style={{
                  marginTop: 8, display: 'flex', alignItems: 'center', gap: 14, fontSize: 'var(--fs-12)', borderRadius: 6, padding: '8px 12px',
                  background: errCount > 0 ? '#FEECEC' : '#E6F5ED',
                  border: `1px solid ${errCount > 0 ? '#F5C6C6' : '#C8E9D6'}`,
                  color: errCount > 0 ? '#C73A3A' : '#248A5A',
                }}>
                  <span>校验通过 <b>{okCount}</b> 行 · 错误 <b>{errCount}</b> 行</span>
                  <span style={{ opacity: 0.85 }}>— {errCount > 0 ? '请修正文件后重新上传' : `可整批导入 ${okCount} 家`}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 导入声明（必勾） */}
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '11px 14px', borderRadius: 6, background: '#FEF3E2', border: '1px solid #F5D99A', cursor: 'pointer' }}>
          <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} style={{ width: 15, height: 15, marginTop: 2, accentColor: 'var(--color-brand)', flexShrink: 0 }} />
          <span style={{ fontSize: 'var(--fs-12)', color: '#92400E', lineHeight: 1.7 }}>
            <b>外部准入声明（必勾）：</b>{EXTERNAL_IMPORT_DECLARATION}确认后将记入审计日志。
          </span>
        </label>
      </div>
    </Modal>
  );
}
