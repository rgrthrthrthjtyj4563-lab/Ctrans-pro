/**
 * 品种授权（药厂侧）：药厂向服务商授予品种推广资格（品种 + 区域）。
 * - 左栏「授权服务商」：有合作关系的服务商一家一行（含尚未授权的），支持名称搜索；
 * - 右侧：授权概况 + 筛选 + 授权清单（授权品种 / 授权区域 / 授权状态 / 授权时间 / 操作：详情 / 编辑 / 撤销）；
 * - 品种、区域默认只显示前 4 个，鼠标移入看全部；
 * - 合作中可新增、编辑与撤销授权；合作暂停时禁止新增（编辑只能缩减）、允许撤销；合作终止时仅可查阅历史
 *   （规则在 cooperationModel，本页不展示合作状态，仅在操作被拦截时给出提示）。
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusTag } from '../components/StatusTag';
import type { MultiSelectOption } from '../components/MultiSelect';
import { usePermission } from '../context/PermissionContext';
import {
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  businessAuthStatusLabel,
  grantBusinessAuth,
  latestRelationshipsOfPharma,
  revokeBusinessAuth,
  subscribeCooperation,
  tenantNameOf,
  updateBusinessAuth,
  type BusinessAuthorization as BusinessAuthRecord,
} from '../data/cooperationModel';
import {
  legacyAuthKeyOf,
  productOptionLabel,
} from '../data/productCatalog';
import { useProductNames } from '../hooks/useProductNames';
import type { ToastMessage } from '../components/Toast';
import { inputStyle, tdStyle, thStyle } from './permUi';
import {
  VarietyAuthDetailModal,
  VarietyAuthFormModal,
  alignRegionValues,
  type VarietyAuthFormValue,
} from './variety-auth/VarietyAuthModals';
import { HoverNames } from './variety-auth/HoverNames';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  /** 从合作关系 / 准入详情跳转过来时预选的服务商租户 id */
  focusProviderTenantId?: string;
}

/** 授予 / 撤销原因不在此页录入；服务商端详情与门页提示会展示该文案 */
const GRANT_REASON = '药厂授予品种授权';
const REVOKE_REASON = '药厂撤销品种授权';
const EMPTY_FILTERS = { kw: '', status: '' };

/** 单行省略：品种 / 区域过多时不换行，完整内容见悬停提示与「详情」 */
const ellipsis: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const labelStyle: CSSProperties = { fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 3 };

/** 授权清单列：授权品种列吃剩余宽度，其余列固定宽，保证「操作」列在 1280 宽下无需横向滚动 */
const COLUMNS: Array<{ title: string; width?: CSSProperties['width'] }> = [
  { title: '授权品种' },
  { title: '授权区域', width: '18%' },
  { title: '授权状态', width: 84 },
  { title: '授权时间', width: 136 },
  { title: '操作', width: 236 },
];

/** 本页只管品种授权：关系下的项目 / 区域类记录不在页面展示（区域类仅作未指定区域时的回退来源） */
function varietyAuthsOf(relationshipId: string): BusinessAuthRecord[] {
  return authorizationsOfRelationship(relationshipId).filter((a) => a.kind === 'variety');
}

/**
 * 授权品种登记键的候选项：显示名走统一口径（完整通用名（商品名）），保存值仍是既有的名称登记键
 * （任务链按它匹配）。名称无法唯一落到一个键上的品种 —— 仅演示数据未进入授权 / 任务链档案、
 * 或与另一款药登记同名 —— 置灰并写明原因，不代选，避免授权扩大到另一款药。
 */
function buildVarietyOptions(
  products: ReturnType<typeof useProductNames>['catalog']['products'],
  catalog: ReturnType<typeof useProductNames>['catalog'],
  baseIds: ReadonlySet<string>,
): MultiSelectOption[] {
  const keyOwners = new Map<string, number>();
  products.forEach((p) => {
    const key = legacyAuthKeyOf(p, baseIds);
    if (key) keyOwners.set(key, (keyOwners.get(key) ?? 0) + 1);
  });
  return products.map((p) => {
    const key = legacyAuthKeyOf(p, baseIds);
    const sameKey = key ? (keyOwners.get(key) ?? 0) > 1 : false;
    const disabled = !key || sameKey;
    const note = !key
      ? '未进入授权 / 任务链档案，暂不可登记'
      : sameKey
        ? `与另一款药登记同名「${key}」，按名称登记无法区分，暂不可单独授权`
        : undefined;
    return {
      value: key ?? p.id,
      label: productOptionLabel(p, catalog),
      disabled,
      note,
      keywords: p.specs.flatMap((s) => [s.spec ?? '', s.approvalNo ?? '']).filter(Boolean),
    };
  });
}

export function BusinessAuthorization({ addToast, focusProviderTenantId }: Props) {
  const { principal, can, previewReadOnly, logAudit } = usePermission();
  const names = useProductNames();
  const baseIds = useMemo(() => new Set(names.archive.map((v) => v.id)), [names.archive]);
  const pharmaTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const pharmaName = principal.realm === 'TENANT' ? principal.tenantName : '';

  const [coopRev, bump] = useState(0);
  useEffect(() => subscribeCooperation(() => bump((x) => x + 1)), []);

  // 按服务商聚合：一家服务商一行，取当前最新合作周期
  const rels = useMemo(() => {
    void coopRev;
    return latestRelationshipsOfPharma(pharmaTenantId);
  }, [pharmaTenantId, coopRev]);

  const canCreate = can('variety-auth', 'create') && !previewReadOnly;
  const canDelete = can('variety-auth', 'delete') && !previewReadOnly;
  const canEdit = can('variety-auth', 'edit') && !previewReadOnly;

  const [providerSearch, setProviderSearch] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<string>(() => focusProviderTenantId ?? '');
  const [filters, setFilters] = useState<Record<string, string>>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Record<string, string>>(EMPTY_FILTERS);
  /** 新建 / 编辑弹窗的打开状态：'create' = 新建；记录对象 = 编辑该条 */
  const [formTarget, setFormTarget] = useState<'create' | BusinessAuthRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<BusinessAuthRecord | null>(null);
  const [detailAuth, setDetailAuth] = useState<BusinessAuthRecord | null>(null);

  useEffect(() => {
    if (focusProviderTenantId) {
      setSelectedProviderId(focusProviderTenantId);
    }
  }, [focusProviderTenantId]);

  const visibleRels = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    if (!q) return rels;
    return rels.filter((r) => tenantNameOf(r.providerTenantId).toLowerCase().includes(q));
  }, [rels, providerSearch]);

  const activeRel = rels.find((r) => r.providerTenantId === selectedProviderId) ?? visibleRels[0] ?? rels[0];
  const providerName = activeRel ? tenantNameOf(activeRel.providerTenantId) : '';
  const relAuths = useMemo(() => (activeRel ? varietyAuthsOf(activeRel.id) : []), [activeRel, coopRev]);

  // 合作生效可新增；合作生效或已暂停均可撤销既有有效/未开始授权；已终止只读
  const canGrantNow = activeRel?.status === 'active';
  const canRevokeNow = activeRel?.status === 'active' || activeRel?.status === 'paused';

  /** 品种行未指定区域时，回退该关系的区域授权（与下游任务 / 范围口径一致） */
  const relRegions = useMemo(() => {
    if (!activeRel) return [];
    return authorizationsOfRelationship(activeRel.id)
      .filter((x) => x.kind === 'region' && businessAuthRuntimeStatus(x) === 'active')
      .flatMap((x) => x.items);
  }, [activeRel, coopRev]);

  const regionsOf = (a: BusinessAuthRecord): string[] =>
    a.lineRegions && a.lineRegions.length > 0 ? a.lineRegions : relRegions;

  const filteredAuths = useMemo(() => {
    const kw = (applied.kw ?? '').trim();
    return relAuths.filter((a) => {
      if (applied.status && businessAuthRuntimeStatus(a) !== applied.status) return false;
      if (!kw) return true;
      // 关键词同时匹配品种的通用名 / 商品名 / 批准文号与区域
      return a.items.some((item) => names.match(item, kw)) || regionsOf(a).some((r) => r.toLowerCase().includes(kw.toLowerCase()));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relAuths, applied, relRegions, names]);

  const activeRows = relAuths.filter((a) => businessAuthRuntimeStatus(a) === 'active');
  const activeVarietyCount = new Set(activeRows.flatMap((a) => a.items)).size;
  const activeRegionCount = new Set(activeRows.flatMap((a) => regionsOf(a))).size;

  const varietyOptions = useMemo<MultiSelectOption[]>(
    () => buildVarietyOptions(names.catalog.products, names.catalog, baseIds),
    [names.catalog, baseIds],
  );

  function submitGrant(input: VarietyAuthFormValue): { ok: boolean; error?: string } {
    if (!activeRel) return { ok: false };
    const result = grantBusinessAuth({
      relationshipId: activeRel.id,
      kind: 'variety',
      items: input.items,
      lineRegions: input.lineRegions,
      reason: GRANT_REASON,
      actor: principal.name,
    });
    if (!result.ok) return { ok: false, error: result.error };
    for (const a of result.audits) {
      logAudit({
        module: '品种授权',
        action: '授予品种授权',
        target: a.target,
        resource: 'variety-auth.create',
        reason: a.detail,
      });
    }
    addToast({
      type: 'success',
      title: '品种授权已保存',
      description: `${providerName} · ${input.items.length} 个品种 · ${input.lineRegions.join('、')}`,
    });
    setFormTarget(null);
    return { ok: true };
  }

  /** 编辑：在原记录上改品种与区域（编号、授权时间不变）；暂停期只能缩减等规则由模型校验 */
  function submitEdit(auth: BusinessAuthRecord, value: VarietyAuthFormValue): { ok: boolean; error?: string } {
    const result = updateBusinessAuth(auth.id, { items: value.items, lineRegions: value.lineRegions, actor: principal.name });
    if (!result.ok) return { ok: false, error: result.error };
    for (const a of result.audits) {
      logAudit({
        module: '品种授权',
        action: '调整品种授权',
        target: a.target,
        resource: 'variety-auth.edit',
        reason: a.detail,
      });
    }
    addToast({
      type: 'success',
      title: '品种授权已更新',
      description: `${providerName} · ${value.items.length} 个品种 · ${value.lineRegions.join('、')}`,
    });
    setFormTarget(null);
    return { ok: true };
  }

  function submitRevoke() {
    if (!revokeTarget) return;
    const target = revokeTarget;
    const result = revokeBusinessAuth(target.id, REVOKE_REASON, principal.name);
    setRevokeTarget(null);
    if (!result.ok) {
      addToast({ type: 'error', title: '撤销失败', description: result.error });
      return;
    }
    for (const a of result.audits) {
      logAudit({
        module: '品种授权',
        action: '撤销品种授权',
        target: a.target,
        resource: 'variety-auth.delete',
        reason: a.detail,
      });
    }
    addToast({
      type: 'success',
      title: '品种授权已撤销',
      description: `${providerName} · ${target.items.map(names.of).join('、')} 对应业务即时不可操作；历史记录保留。`,
    });
  }

  /** 编辑弹窗的初始值：区域名先对齐标准选项（如「陕西省」→「陕西」），对不上的补进候选 */
  const editingAuth = formTarget && formTarget !== 'create' ? formTarget : null;
  const editRegions = editingAuth ? alignRegionValues(regionsOf(editingAuth)) : null;
  /** 历史登记键在候选里没有对应项（档案未收录 / 已撤销药厂的品种）：补进候选，保证已选项可见、可移除 */
  const extraVarietyOptions = editingAuth
    ? editingAuth.items
        .filter((item) => !varietyOptions.some((o) => o.value === item))
        .map((item) => ({ value: item, label: names.of(item), note: '历史登记名称（品种档案未收录）' }))
    : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="品种授权"
        description={`向「${pharmaName}」的服务商授予品种推广资格，授权后服务商可在指定区域内开展对应品种业务。`}
        actions={
          activeRel && canCreate ? (
            <Button
              variant="primary"
              size="md"
              icon={<Plus size={14} />}
              disabled={!canGrantNow}
              title={canGrantNow ? undefined : '合作关系未生效，暂不可新增品种授权'}
              onClick={() => setFormTarget('create')}
            >
              新建授权
            </Button>
          ) : undefined
        }
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          {/* 左侧：授权服务商列表（一家服务商一行 + 搜索） */}
          <div style={{ width: 256, flexShrink: 0, background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: '#475467', marginBottom: 8 }}>
              授权服务商（{rels.length}）
            </div>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }} aria-hidden />
              <input
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder="搜索服务商…"
                aria-label="搜索授权服务商"
                style={{ ...inputStyle, paddingLeft: 28, height: 32, fontSize: 'var(--fs-12)' }}
              />
            </div>

            {visibleRels.length === 0 ? (
              <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF', padding: '12px 4px', textAlign: 'center' }}>
                {rels.length === 0 ? '暂无授权服务商' : '无匹配服务商'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {visibleRels.map((rel) => {
                  const selected = rel.id === activeRel?.id;
                  const count = new Set(
                    varietyAuthsOf(rel.id)
                      .filter((a) => businessAuthRuntimeStatus(a) === 'active')
                      .flatMap((a) => a.items),
                  ).size;
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => {
                        setSelectedProviderId(rel.providerTenantId);
                        setFilters(EMPTY_FILTERS);
                        setApplied(EMPTY_FILTERS);
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        padding: '9px 10px',
                        textAlign: 'left',
                        border: `1px solid ${selected ? 'var(--color-brand)' : 'var(--color-border)'}`,
                        background: selected ? 'var(--color-brand-subtle)' : '#fff',
                        borderRadius: 6,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', ...ellipsis }}>
                        {tenantNameOf(rel.providerTenantId)}
                      </div>
                      <div style={{ fontSize: 'var(--fs-11)', color: count > 0 ? '#475467' : '#98A2B3' }}>
                        {count > 0 ? `已授权 ${count} 个品种` : '暂无品种授权'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 右侧：授权概况 + 筛选栏 + 授权清单 */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!activeRel ? (
              <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
                <EmptyState title="请选择授权服务商" description="从左侧选择一个服务商查看与管理其品种授权。" />
              </div>
            ) : (
              <>
                <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, padding: '12px 16px', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                  <div>
                    <div style={labelStyle}>授权服务商</div>
                    <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', ...ellipsis }}>{providerName}</div>
                  </div>
                  <div>
                    <div style={labelStyle}>已授权品种</div>
                    <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: activeVarietyCount > 0 ? '#248A5A' : '#C77A16' }}>
                      {activeVarietyCount} 个
                    </div>
                  </div>
                  <div>
                    <div style={labelStyle}>覆盖区域</div>
                    <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)' }}>{activeRegionCount} 个</div>
                  </div>
                </div>

                <FilterBar
                  fields={[
                    { id: 'kw', label: '关键词', type: 'text', placeholder: '品种 / 区域', width: 220 },
                    {
                      id: 'status',
                      label: '授权状态',
                      type: 'select',
                      options: [
                        { value: '', label: '全部状态' },
                        { value: 'active', label: '生效' },
                        { value: 'revoked', label: '已撤销' },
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
                  stats={
                    <span style={{ fontSize: 'var(--fs-12)', color: '#667085' }}>
                      共 <strong style={{ color: 'var(--color-text-1)' }}>{filteredAuths.length}</strong> 条
                    </span>
                  }
                />

                {/* 授权清单：品种 / 区域默认只显示前 4 个，鼠标移入看全部 */}
                <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', minWidth: 720 }}>
                      <thead>
                        <tr>
                          {COLUMNS.map((c) => (
                            <th key={c.title} style={{ ...thStyle, whiteSpace: 'nowrap', width: c.width }}>{c.title}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAuths.length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ padding: 0 }}>
                              <EmptyState
                                title={relAuths.length === 0 ? '尚无品种授权' : '没有匹配的授权记录'}
                                description={
                                  relAuths.length === 0
                                    ? '该服务商暂无品种授权——授权后才能承接本厂业务；点击右上角「新建授权」开始。'
                                    : '调整筛选条件后重试。'
                                }
                              />
                            </td>
                          </tr>
                        ) : (
                          filteredAuths.map((a) => {
                            const runtime = businessAuthRuntimeStatus(a);
                            const regions = regionsOf(a);
                            const rowEditable = canRevokeNow && (runtime === 'active' || runtime === 'pending');
                            const canEditRow = canEdit && rowEditable;
                            const canRevokeRow = canDelete && rowEditable;
                            return (
                              <tr key={a.id}>
                                <td style={{ ...tdStyle, fontWeight: 500 }}>
                                  <HoverNames label="授权品种" names={a.items.map(names.of)} />
                                </td>
                                <td style={{ ...tdStyle, color: regions.length > 0 ? '#344054' : '#9CA3AF' }}>
                                  {regions.length > 0 ? <HoverNames label="授权区域" names={regions} /> : '不限'}
                                </td>
                                <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                                  <StatusTag status={businessAuthStatusLabel(runtime)} size="sm" />
                                </td>
                                <td style={{ ...tdStyle, whiteSpace: 'nowrap', fontSize: 'var(--fs-12)' }}>
                                  <span className="font-mono-nums">{a.grantedAt}</span>
                                </td>
                                <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                    <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => setDetailAuth(a)}>
                                      详情
                                    </Button>
                                    {canEditRow && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        icon={<Pencil size={13} />}
                                        onClick={() => setFormTarget(a)}
                                      >
                                        编辑
                                      </Button>
                                    )}
                                    {canRevokeRow && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        icon={<Trash2 size={13} />}
                                        onClick={() => setRevokeTarget(a)}
                                      >
                                        撤销
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 新建 / 编辑品种授权 */}
      {formTarget && activeRel && (
        <VarietyAuthFormModal
          mode={editingAuth ? 'edit' : 'create'}
          providerName={providerName}
          pharmaName={pharmaName}
          varietyOptions={varietyOptions}
          extraVarietyOptions={extraVarietyOptions}
          initial={editingAuth && editRegions ? { items: editingAuth.items, lineRegions: editRegions.values } : undefined}
          extraRegionOptions={editRegions?.extraOptions}
          onClose={() => setFormTarget(null)}
          onSubmit={(value) => (editingAuth ? submitEdit(editingAuth, value) : submitGrant(value))}
        />
      )}

      {/* 撤销品种授权 */}
      {revokeTarget && (
        <ConfirmDialog
          open
          title="撤销品种授权"
          description={`撤销后，「${providerName}」对应品种的业务即时不可操作，历史记录保留。`}
          impact={`授权品种：${revokeTarget.items.map(names.of).join('、')}`}
          confirmLabel="确认撤销"
          onCancel={() => setRevokeTarget(null)}
          onConfirm={submitRevoke}
        />
      )}

      {/* 品种授权详情 */}
      {detailAuth && activeRel && (
        <VarietyAuthDetailModal
          detail={{ providerName, pharmaName, auth: detailAuth, regions: regionsOf(detailAuth) }}
          onClose={() => setDetailAuth(null)}
        />
      )}
    </div>
  );
}
