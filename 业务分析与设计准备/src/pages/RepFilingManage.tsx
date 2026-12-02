import { useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  File,
  FileSpreadsheet,
  FileText,
  Plus,
  Presentation,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { FilterBar } from '../components/FilterBar';
import { StatusTag, Tag } from '../components/StatusTag';
import { Pagination } from '../components/Pagination';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FieldGroup, FieldItem } from '../components/DetailDrawer';
import type { ToastMessage } from '../components/Toast';
import type { Representative, Role, TrainingLink, TrainingRecord } from '../types';
import { PLATFORM_FILING_TRUTH, daysUntil, maskIdNo, maskMobile } from '../data/complianceData';
import { usePermission } from '../context/PermissionContext';
import { useRepFiling } from '../context/RepFilingContext';
import { Field, inputStyle, nowText, today } from './complianceUi';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  currentRole?: Role;
}

const PAGE_SIZE = 10;
const EXPIRY_WINDOW = 30;

/** 备案状态共 4 种：已备案 / 未备案为存库状态；即将到期 / 已过期按授权截止日期推导 */
const LEDGER_STATUSES = ['已备案', '即将到期', '已过期', '未备案'] as const;
type LedgerStatus = (typeof LEDGER_STATUSES)[number];

interface UploadForm {
  kind: '考核' | '培训';
  title: string;
  repIds: string[];
  date: string;
  note: string;
  files: string[];
  links: TrainingLink[];
}

function plusOneYear(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setFullYear(d.getFullYear() + 1);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function displayStatusOf(rep: Representative): LedgerStatus {
  if (rep.status !== '已备案') return '未备案';
  if (rep.filingValidUntil) {
    const days = daysUntil(rep.filingValidUntil);
    if (days !== null && days < 0) return '已过期';
    if (days !== null && days <= EXPIRY_WINDOW) return '即将到期';
  }
  return '已备案';
}

function allocTrainingId(records: TrainingRecord[]): string {
  const max = records.reduce((m, r) => {
    const n = Number(r.id.replace(/^TR-/, ''));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `TR-${String(max + 1).padStart(3, '0')}`;
}

const emptyUpload = (): UploadForm => ({ kind: '考核', title: '', repIds: [], date: today(), note: '', files: [], links: [] });

/** 根据文件名扩展名返回对应的图标与色标 */
function docMetaOf(fileName: string): { Icon: typeof FileText; color: string; badge: string } {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return { Icon: FileText, color: '#C73A3A', badge: 'PDF' };
  if (ext === 'ppt' || ext === 'pptx') return { Icon: Presentation, color: '#D97706', badge: 'PPT' };
  if (ext === 'doc' || ext === 'docx') return { Icon: FileText, color: '#2F6BCE', badge: 'Word' };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { Icon: FileSpreadsheet, color: '#248A5A', badge: 'Excel' };
  return { Icon: File, color: '#667085', badge: ext ? ext.toUpperCase() : '文件' };
}

/** 触发原型演示用的同名占位文件下载 */
function downloadPlaceholderFile(fileName: string) {
  const blob = new Blob([`演示占位文件：${fileName}\n仅用于原型下载交互演示。`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** 文档附件芯片：支持按扩展名区分图标、上传态移除、详情态点击下载 */
function DocChip({
  name,
  downloadable,
  onRemove,
}: {
  name: string;
  downloadable?: boolean;
  onRemove?: () => void;
}) {
  const { Icon, color, badge } = docMetaOf(name);
  const [hover, setHover] = useState(false);

  const inner = (
    <>
      <Icon size={13} style={{ color, flexShrink: 0 }} />
      <span style={{ fontSize: 'var(--fs-11)', fontWeight: 600, color, flexShrink: 0 }}>{badge}</span>
      <span style={{ color: '#1F2937' }}>{name}</span>
      {downloadable && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 2, color: hover ? '#2F6BCE' : '#9CA3AF', fontSize: 'var(--fs-11)' }}>
          <Download size={12} />
          {hover && '下载'}
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="移除"
          style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9CA3AF', padding: 0, lineHeight: 1, fontSize: 13 }}
        >
          ×
        </button>
      )}
    </>
  );

  if (downloadable) {
    return (
      <button
        type="button"
        title="下载"
        onClick={() => downloadPlaceholderFile(name)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 10px',
          borderRadius: 6,
          border: `1px solid ${hover ? '#2F6BCE' : 'var(--color-border)'}`,
          background: hover ? '#EFF6FF' : '#F9FAFB',
          fontSize: 'var(--fs-12)',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
      >
        {inner}
      </button>
    );
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 6,
        border: '1px solid var(--color-border)',
        background: '#F9FAFB',
        fontSize: 'var(--fs-12)',
      }}
    >
      {inner}
    </span>
  );
}

export function RepFilingManage({ addToast }: Props) {
  const { can, principal } = usePermission();
  const canWrite = can('rep-filing', 'create') || can('rep-filing', 'edit');
  const canSeeFullId = can('rep-filing', 'edit');

  const { reps: rows, updateRep, trainingRecords, addTrainingRecord, removeTrainingRecord } = useRepFiling();

  const [activeTab, setActiveTab] = useState<'ledger' | 'training'>('ledger');

  // ===== 备案台账（只读） =====
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState(false);

  const [detail, setDetail] = useState<Representative | null>(null);
  const [deadlineTarget, setDeadlineTarget] = useState<Representative | null>(null);
  const [deadline, setDeadline] = useState('');

  // ===== 考核培训存档 =====
  const [tPage, setTPage] = useState(1);
  const [tFilters, setTFilters] = useState<Record<string, string>>({});
  const [tApplied, setTApplied] = useState<Record<string, string>>({});
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upload, setUpload] = useState<UploadForm>(emptyUpload);
  const [uploadError, setUploadError] = useState('');
  const [repSearch, setRepSearch] = useState('');
  const [trainingDetail, setTrainingDetail] = useState<TrainingRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TrainingRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lastSyncAt = useMemo(
    () => rows.reduce((m, r) => (r.syncedAt && r.syncedAt > m ? r.syncedAt : m), ''),
    [rows],
  );

  const filtered = useMemo(
    () => rows.filter((r) => !applied.status || displayStatusOf(r) === applied.status),
    [rows, applied],
  );

  const pageData = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const tFiltered = useMemo(() => trainingRecords.filter((rec) => {
    if (tApplied.kind && rec.kind !== tApplied.kind) return false;
    if (tApplied.rep && !rec.repIds.includes(tApplied.rep)) return false;
    if (tApplied.kw && !rec.title.includes(tApplied.kw) && !(rec.note ?? '').includes(tApplied.kw)) return false;
    return true;
  }), [trainingRecords, tApplied]);

  const tPageData = tFiltered.slice((tPage - 1) * PAGE_SIZE, tPage * PAGE_SIZE);

  function patch(id: string, updater: (r: Representative) => Representative) {
    updateRep(id, updater);
    setDetail((d) => (d && d.id === id ? updater(d) : d));
  }

  /** 同步备案状态：向国家平台查询核对（模拟约 1 秒），状态有变化才写操作记录 */
  function runSync() {
    if (syncing) return;
    setSyncing(true);
    window.setTimeout(() => {
      const stamp = nowText();
      let changed = 0;
      rows.forEach((r) => {
        const truth = PLATFORM_FILING_TRUTH[r.id];
        updateRep(r.id, (prev) => {
          const next = { ...prev, syncedAt: stamp };
          if (truth?.status === '已备案' && prev.status !== '已备案') {
            changed += 1;
            return {
              ...next,
              status: '已备案' as const,
              filingNo: truth.filingNo ?? prev.filingNo,
              filingValidUntil: prev.filingValidUntil || plusOneYear(today()),
              operations: [
                {
                  at: stamp,
                  by: '系统',
                  action: '同步备案状态',
                  note: `国家平台已备案，备案号 ${truth.filingNo ?? ''}，授权截止日期默认 +1 年，可手动调整`,
                },
                ...prev.operations,
              ],
            };
          }
          return next;
        });
      });
      setSyncing(false);
      addToast({
        type: 'success',
        title: '备案状态已同步',
        description: changed > 0 ? `${changed} 名专员状态有更新（新备案自动带出备案号）` : '国家平台备案状态无变化',
      });
    }, 1000);
  }

  const filterFields = [
    {
      id: 'status',
      label: '备案状态',
      type: 'select' as const,
      options: [{ value: '', label: '全部' }, ...LEDGER_STATUSES.map((s) => ({ value: s, label: s }))],
    },
  ];

  const repOptions = rows.map((r) => ({ value: r.id, label: r.name }));
  const tFilterFields = [
    { id: 'kind', label: '类型', type: 'select' as const, options: [{ value: '', label: '全部' }, { value: '考核', label: '考核' }, { value: '培训', label: '培训' }] },
    { id: 'rep', label: '专员', type: 'select' as const, options: [{ value: '', label: '全部' }, ...repOptions] },
    { id: 'kw', label: '关键词', type: 'text' as const, placeholder: '标题或说明' },
  ];

  function openDeadline(r: Representative) {
    setDeadlineTarget(r);
    setDeadline(r.filingValidUntil || plusOneYear(today()));
  }

  function saveDeadline() {
    if (!deadlineTarget) return;
    if (!deadline) {
      addToast({ type: 'warning', title: '请选择授权截止日期' });
      return;
    }
    const target = deadlineTarget;
    patch(target.id, (r) => ({
      ...r,
      filingValidUntil: deadline,
      operations: [{ at: nowText(), by: principal.name, action: '设置授权截止日期', note: `授权截止日期设为 ${deadline}` }, ...r.operations],
    }));
    addToast({ type: 'success', title: '授权截止日期已保存', description: `${target.name} · ${deadline}，到期前 30 天将自动提醒` });
    setDeadlineTarget(null);
  }

  // ===== 考核培训存档：上传 / 删除 =====
  function openUpload() {
    setUpload(emptyUpload());
    setUploadError('');
    setRepSearch('');
    setUploadOpen(true);
  }

  function toggleRep(id: string) {
    setUpload((u) => ({
      ...u,
      repIds: u.repIds.includes(id) ? u.repIds.filter((x) => x !== id) : [...u.repIds, id],
    }));
  }

  function setLink(i: number, key: keyof TrainingLink, value: string) {
    setUpload((u) => ({ ...u, links: u.links.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)) }));
  }

  function submitUpload() {
    const u = upload;
    const fail = (error: string) => setUploadError(error);
    if (!u.title.trim()) return fail('请填写标题');
    if (u.repIds.length === 0) return fail('请选择涉及的专员');
    if (!u.date) return fail('请选择完成日期');
    const badLink = u.links.some((l) => (l.name.trim() || l.url.trim()) && !(l.name.trim() && l.url.trim()));
    if (badLink) return fail('链接附件须同时填写名称与地址（未填完整的行请补全或删除）');
    const validLinks = u.links.filter((l) => l.name.trim() && l.url.trim());
    if (u.files.length === 0 && validLinks.length === 0) return fail('请至少上传一个文档附件或填写一个链接附件');
    const record: TrainingRecord = {
      id: allocTrainingId(trainingRecords),
      kind: u.kind,
      title: u.title.trim(),
      repIds: u.repIds,
      date: u.date,
      note: u.note.trim() || undefined,
      files: u.files,
      links: validLinks.map((l) => ({ name: l.name.trim(), url: l.url.trim() })),
      uploadedBy: principal.name,
      uploadedAt: nowText(),
    };
    addTrainingRecord(record);
    addToast({ type: 'success', title: '存档记录已上传', description: `${record.title} · ${record.repIds.length} 名专员` });
    setUploadOpen(false);
  }

  function nameOf(repId: string): string {
    return rows.find((r) => r.id === repId)?.name ?? repId;
  }

  const current = detail ? (rows.find((r) => r.id === detail.id) ?? detail) : null;
  const currentTrainings = useMemo(
    () => (current ? trainingRecords.filter((rec) => rec.repIds.includes(current.id)) : []),
    [current, trainingRecords],
  );
  const repSearchHit = repSearch.trim()
    ? rows.filter((r) => r.name.includes(repSearch.trim()))
    : rows;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="医药代表备案管理"
        description="备案由药厂在国家备案平台办理，本系统只做存档并与平台对照；人员新增入口在「系统管理 → 用户与组织」。"
        dataRange="本企业全部代表"
        updatedAt={activeTab === 'ledger' ? (lastSyncAt ? `最近同步 ${lastSyncAt}` : '尚未同步') : undefined}
        tabs={[
          { id: 'ledger', label: '备案台账', count: rows.length },
          { id: 'training', label: '考核培训存档', count: trainingRecords.length },
        ]}
        activeTab={activeTab}
        onTabChange={(t) => { setActiveTab(t as 'ledger' | 'training'); setPage(1); setTPage(1); }}
        actions={activeTab === 'ledger' ? (
          <Button variant="secondary" icon={<RefreshCw size={14} />} loading={syncing} onClick={runSync}>同步备案状态</Button>
        ) : canWrite ? (
          <Button variant="primary" icon={<Plus size={14} />} onClick={openUpload}>上传存档记录</Button>
        ) : undefined}
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {activeTab === 'ledger' ? (
          <>
            <FilterBar
              fields={filterFields}
              values={filters}
              onChange={(id, val) => setFilters((p) => ({ ...p, [id]: val }))}
              onSearch={() => { setApplied(filters); setPage(1); }}
              onReset={() => { setFilters({}); setApplied({}); setPage(1); }}
            />

            <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 820 }}>
                  <thead>
                    <tr>
                      {['专员姓名', '备案号', '授权截止日期', '备案状态', '最近同步', '操作'].map((h) => (
                        <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#667085', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageData.length === 0 ? (
                      <tr><td colSpan={6} style={{ padding: 0 }}><EmptyState title="暂无代表" description="调整筛选，或在「系统管理 → 用户与组织」新建服务专员生成存档档案" /></td></tr>
                    ) : pageData.map((r, idx) => {
                      const ds = displayStatusOf(r);
                      return (
                        <tr key={r.id} style={{ background: idx % 2 === 0 ? '#fff' : '#FAFAFA' }}>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontWeight: 600 }}>{r.name}</td>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontFamily: "'JetBrains Mono', monospace", fontSize: 'var(--fs-12)' }}>
                            {r.status === '已备案' && r.filingNo ? r.filingNo : '—'}
                          </td>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                            {r.status === '已备案' && r.filingValidUntil ? (
                              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 'var(--fs-12)', color: ds === '已过期' ? '#C73A3A' : '#374151', fontWeight: ds === '已过期' ? 600 : 400 }}>
                                {r.filingValidUntil}
                              </span>
                            ) : '—'}
                          </td>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}><StatusTag status={ds} /></td>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontSize: 'var(--fs-11)', color: '#9CA3AF', fontFamily: "'JetBrains Mono', monospace" }}>{r.syncedAt || '—'}</td>
                          <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                              <Button variant="ghost" size="sm" onClick={() => setDetail(r)}>查看</Button>
                              {canWrite && r.status === '已备案' && (
                                <Button variant="ghost" size="sm" onClick={() => openDeadline(r)}>设置截止日期</Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ padding: '0 16px' }}>
                {pageData.length > 0 && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />}
              </div>
            </div>
          </>
        ) : (
          <>
            <FilterBar
              fields={tFilterFields}
              values={tFilters}
              onChange={(id, val) => setTFilters((p) => ({ ...p, [id]: val }))}
              onSearch={() => { setTApplied(tFilters); setTPage(1); }}
              onReset={() => { setTFilters({}); setTApplied({}); setTPage(1); }}
              stats={<span style={{ fontSize: 'var(--fs-13)', color: '#667085' }}>共 <strong style={{ color: 'var(--color-text-1)', fontFamily: "'JetBrains Mono', monospace" }}>{tFiltered.length}</strong> 条存档</span>}
            />

            <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 960 }}>
                  <thead>
                    <tr>
                      {['标题', '类型', '涉及专员', '完成时间', '附件', '上传人', '上传时间', '操作'].map((h) => (
                        <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#667085', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tPageData.length === 0 ? (
                      <tr><td colSpan={8} style={{ padding: 0 }}><EmptyState title="暂无存档记录" description="点击右上角「上传存档记录」，上传专员的考核 / 培训材料（文档或链接）" /></td></tr>
                    ) : tPageData.map((rec, idx) => (
                      <tr key={rec.id} style={{ background: idx % 2 === 0 ? '#fff' : '#FAFAFA' }}>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontWeight: 600 }}>{rec.title}</td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                          <Tag label={rec.kind} color={rec.kind === '考核' ? 'info' : 'success'} />
                        </td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontSize: 'var(--fs-13)' }}>
                          {rec.repIds.map(nameOf).join('、')}
                        </td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontFamily: "'JetBrains Mono', monospace", fontSize: 'var(--fs-12)' }}>{rec.date}</td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontSize: 'var(--fs-12)', color: '#667085' }}>
                          {rec.files.length > 0 && <span>{rec.files.length} 文档</span>}
                          {rec.files.length > 0 && rec.links.length > 0 && ' / '}
                          {rec.links.length > 0 && <span>{rec.links.length} 链接</span>}
                        </td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontSize: 'var(--fs-13)' }}>{rec.uploadedBy}</td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle', fontSize: 'var(--fs-11)', color: '#9CA3AF', fontFamily: "'JetBrains Mono', monospace" }}>{rec.uploadedAt}</td>
                        <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <Button variant="ghost" size="sm" onClick={() => setTrainingDetail(rec)}>查看</Button>
                            {canWrite && (
                              <Button variant="ghost" size="sm" style={{ color: '#C73A3A' }} onClick={() => setDeleteTarget(rec)}>删除</Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ padding: '0 16px' }}>
                {tPageData.length > 0 && <Pagination page={tPage} pageSize={PAGE_SIZE} total={tFiltered.length} onChange={setTPage} />}
              </div>
            </div>
          </>
        )}
      </div>

      {/* 代表备案档案详情（只读） */}
      <Modal
        open={!!current}
        title={current ? `代表存档详情 · ${current.name}` : ''}
        onClose={() => setDetail(null)}
        width={680}
        footer={<Button variant="outline" onClick={() => setDetail(null)}>关闭</Button>}
      >
        {current && (
          <div>
            <FieldGroup title="基本信息">
              <FieldItem label="姓名" value={current.name} />
              <FieldItem label="性别" value={current.gender} />
              <FieldItem label="身份证号" value={<span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{canSeeFullId ? current.idNo : maskIdNo(current.idNo)}</span>} />
              <FieldItem label="手机号" value={canSeeFullId ? current.mobile : maskMobile(current.mobile)} />
            </FieldGroup>
            <FieldGroup title="雇佣关系">
              <FieldItem label="所属 MAH" value={`${current.mah}（${current.mahId}）`} />
              <FieldItem label="服务提供方" value={current.providerId ? `${current.provider}（${current.providerId}）` : 'MAH直聘'} />
            </FieldGroup>
            <FieldGroup title="备案留底">
              <FieldItem label="备案号" value={current.status === '已备案' && current.filingNo ? current.filingNo : '—'} />
              <FieldItem label="授权截止日期" value={current.status === '已备案' && current.filingValidUntil ? current.filingValidUntil : '—'} />
              <FieldItem label="备案状态" value={<StatusTag status={displayStatusOf(current)} />} />
              <FieldItem label="最近同步" value={current.syncedAt || '尚未同步'} />
            </FieldGroup>
            <FieldGroup title="考核培训记录">
              {currentTrainings.length === 0 ? (
                <div style={{ fontSize: 'var(--fs-13)', color: '#9CA3AF' }}>暂无记录，可在「考核培训存档」页签上传</div>
              ) : currentTrainings.map((rec) => (
                <div key={rec.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 'var(--fs-12)', borderBottom: '1px dashed #F0F1F3' }}>
                  <Tag label={rec.kind} color={rec.kind === '考核' ? 'info' : 'success'} />
                  <span style={{ fontWeight: 600 }}>{rec.title}</span>
                  <span style={{ color: '#9CA3AF', fontFamily: "'JetBrains Mono', monospace" }}>{rec.date}</span>
                </div>
              ))}
            </FieldGroup>
          </div>
        )}
      </Modal>

      {/* 设置授权截止日期 */}
      <Modal
        open={!!deadlineTarget}
        title={deadlineTarget ? `设置授权截止日期 · ${deadlineTarget.name}` : ''}
        onClose={() => setDeadlineTarget(null)}
        width={520}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeadlineTarget(null)}>取消</Button>
            <Button variant="primary" onClick={saveDeadline}>保存</Button>
          </>
        }
      >
        <Field label="授权截止日期" required>
          <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} style={inputStyle} />
        </Field>
        <div style={{ marginTop: 12, padding: '8px 10px', background: '#FEF3E2', borderRadius: 6, fontSize: 'var(--fs-12)', color: '#C77A16', lineHeight: 1.6 }}>
          国家对医药代表备案没有统一有效期年限，按合同期 / 授权期限填写；到期前 30 天系统自动提醒；停止授权或专员离职后，须在 30 日内到国家平台注销备案。
        </div>
      </Modal>

      {/* 上传考核 / 培训存档记录 */}
      <Modal
        open={uploadOpen}
        title="上传考核 / 培训存档记录"
        onClose={() => setUploadOpen(false)}
        width={720}
        footer={
          <>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>取消</Button>
            <Button variant="primary" onClick={submitUpload}>提交存档</Button>
          </>
        }
      >
        {uploadError && <div style={{ color: '#C73A3A', fontSize: 'var(--fs-13)', marginBottom: 12 }}>{uploadError}</div>}
        <FieldGroup title="类型与标题">
          <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '140px 1fr', gap: 12, alignItems: 'center' }}>
            <div style={{ display: 'inline-flex', border: '1px solid var(--color-border)', borderRadius: 6, overflow: 'hidden' }}>
              {(['考核', '培训'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setUpload((u) => ({ ...u, kind: k }))}
                  style={{
                    padding: '7px 0',
                    flex: 1,
                    fontSize: 'var(--fs-13)',
                    border: 'none',
                    cursor: 'pointer',
                    background: upload.kind === k ? 'var(--color-brand)' : '#fff',
                    color: upload.kind === k ? '#fff' : '#667085',
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
            <input
              value={upload.title}
              onChange={(e) => setUpload((u) => ({ ...u, title: e.target.value }))}
              placeholder="如：2026 年 Q3 产品知识考核"
              style={inputStyle}
            />
          </div>
        </FieldGroup>
        <FieldGroup title="涉及专员（可多选）">
          <div style={{ gridColumn: '1 / -1' }}>
            {upload.repIds.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <span style={{ fontSize: 'var(--fs-12)', color: '#667085' }}>已选 {upload.repIds.length} 人：</span>
                {upload.repIds.map((id) => (
                  <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 999, background: 'var(--color-brand-subtle)', color: 'var(--color-brand)', fontSize: 'var(--fs-12)', fontWeight: 500 }}>
                    {nameOf(id)}
                    <button type="button" onClick={() => toggleRep(id)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-brand)', padding: 0, lineHeight: 1, fontSize: 13 }}>×</button>
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <input value={repSearch} onChange={(e) => setRepSearch(e.target.value)} placeholder="搜索专员姓名" style={{ ...inputStyle, flex: 1 }} />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-13)', color: '#374151', cursor: 'pointer', flexShrink: 0, padding: '0 4px' }}>
                <input
                  type="checkbox"
                  checked={repSearchHit.length > 0 && repSearchHit.every((r) => upload.repIds.includes(r.id))}
                  onChange={() => {
                    const allPicked = repSearchHit.length > 0 && repSearchHit.every((r) => upload.repIds.includes(r.id));
                    setUpload((u) => ({
                      ...u,
                      repIds: allPicked
                        ? u.repIds.filter((id) => !repSearchHit.some((r) => r.id === id))
                        : Array.from(new Set([...u.repIds, ...repSearchHit.map((r) => r.id)])),
                    }));
                  }}
                />
                全选
              </label>
            </div>
            <div style={{ border: '1px solid var(--color-border)', borderRadius: 6, maxHeight: 200, overflowY: 'auto' }}>
              {repSearchHit.length === 0 ? (
                <div style={{ padding: 12, fontSize: 'var(--fs-13)', color: '#9CA3AF' }}>未找到匹配的专员</div>
              ) : repSearchHit.map((r) => (
                <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #F3F4F6' }}>
                  <input type="checkbox" checked={upload.repIds.includes(r.id)} onChange={() => toggleRep(r.id)} />
                  <span style={{ fontWeight: 500, fontSize: 'var(--fs-13)' }}>{r.name}</span>
                  <span style={{ marginLeft: 'auto' }}><StatusTag status={displayStatusOf(r)} size="sm" /></span>
                </label>
              ))}
            </div>
          </div>
        </FieldGroup>
        <FieldGroup title="完成日期与说明">
          <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <Field label="完成日期" required><input type="date" value={upload.date} onChange={(e) => setUpload((u) => ({ ...u, date: e.target.value }))} style={inputStyle} /></Field>
            <Field label="说明"><input value={upload.note} onChange={(e) => setUpload((u) => ({ ...u, note: e.target.value }))} placeholder="如：满分 100 分、80 分合格，均通过" style={inputStyle} /></Field>
          </div>
        </FieldGroup>
        <FieldGroup title="附件（文档与链接至少一项）">
          <div style={{ gridColumn: '1 / -1' }}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).map((f) => f.name).filter(Boolean);
                if (picked.length) setUpload((u) => ({ ...u, files: [...u.files, ...picked.filter((n) => !u.files.includes(n))] }));
                e.target.value = '';
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Button variant="outline" size="sm" icon={<Upload size={14} />} onClick={() => fileInputRef.current?.click()}>上传文档</Button>
              <Button variant="ghost" size="sm" icon={<Plus size={14} />} onClick={() => setUpload((u) => ({ ...u, links: [...u.links, { name: '', url: '' }] }))}>添加链接</Button>
            </div>
            {(upload.files.length > 0 || upload.links.some((l) => l.name.trim() || l.url.trim())) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {upload.files.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {upload.files.map((f) => (
                      <DocChip key={f} name={f} onRemove={() => setUpload((u) => ({ ...u, files: u.files.filter((x) => x !== f) }))} />
                    ))}
                  </div>
                )}
                {upload.links.map((l, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '200px 1fr 26px', gap: 8 }}>
                    <input value={l.name} onChange={(e) => setLink(i, 'name', e.target.value)} placeholder="链接名称，如 课程回放" style={inputStyle} />
                    <input value={l.url} onChange={(e) => setLink(i, 'url', e.target.value)} placeholder="https://…" style={inputStyle} />
                    <button
                      type="button"
                      onClick={() => setUpload((u) => ({ ...u, links: u.links.filter((_, idx) => idx !== i) }))}
                      title="删除此链接"
                      style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#C73A3A', fontSize: 15 }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </FieldGroup>
      </Modal>

      {/* 存档记录详情 */}
      <Modal
        open={!!trainingDetail}
        title={trainingDetail ? `${trainingDetail.kind}存档 · ${trainingDetail.title}` : ''}
        onClose={() => setTrainingDetail(null)}
        width={640}
        footer={<Button variant="outline" onClick={() => setTrainingDetail(null)}>关闭</Button>}
      >
        {trainingDetail && (
          <div>
            <FieldGroup title="基本信息">
              <FieldItem label="类型" value={<Tag label={trainingDetail.kind} color={trainingDetail.kind === '考核' ? 'info' : 'success'} />} />
              <FieldItem label="完成时间" value={trainingDetail.date} />
              <FieldItem label="上传人" value={trainingDetail.uploadedBy} />
              <FieldItem label="上传时间" value={trainingDetail.uploadedAt} />
              {trainingDetail.note && <FieldItem label="说明" value={trainingDetail.note} span />}
            </FieldGroup>
            <FieldGroup title={`涉及专员（${trainingDetail.repIds.length} 人）`}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {trainingDetail.repIds.map((id) => (
                  <span key={id} style={{ padding: '3px 10px', borderRadius: 999, background: '#F3F4F6', color: '#374151', fontSize: 'var(--fs-12)' }}>
                    {nameOf(id)}
                  </span>
                ))}
              </div>
            </FieldGroup>
            <FieldGroup title="附件">
              {trainingDetail.files.length === 0 && trainingDetail.links.length === 0 ? (
                <div style={{ fontSize: 'var(--fs-13)', color: '#9CA3AF' }}>无附件</div>
              ) : (
                <div>
                  {trainingDetail.files.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: trainingDetail.links.length ? 8 : 0 }}>
                      {trainingDetail.files.map((f) => <DocChip key={f} name={f} downloadable />)}
                    </div>
                  )}
                  {trainingDetail.links.map((l, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 'var(--fs-12)', borderBottom: '1px dashed #F0F1F3' }}>
                      <ExternalLink size={13} style={{ color: '#2F6BCE', flexShrink: 0 }} />
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontWeight: 600, color: '#2F6BCE', textDecoration: 'none', flexShrink: 0 }}
                      >
                        {l.name}
                      </a>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#9CA3AF', fontFamily: "'JetBrains Mono', monospace", overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: 'none' }}
                      >
                        {l.url}
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </FieldGroup>
          </div>
        )}
      </Modal>

      {/* 删除存档记录 */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="删除存档记录"
        description={`确定删除「${deleteTarget?.title ?? ''}」？删除后不可恢复，专员的备案存档不受影响。`}
        confirmLabel="确认删除"
        variant="danger"
        onConfirm={() => {
          if (!deleteTarget) return;
          removeTrainingRecord(deleteTarget.id);
          addToast({ type: 'info', title: '存档记录已删除', description: deleteTarget.title });
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
