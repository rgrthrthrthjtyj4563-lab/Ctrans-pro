/**
 * 品种授权（药厂侧）：药厂向服务商授予品种推广资格（品种 + 区域）。
 * - 左栏「授权服务商」：有合作关系的服务商一家一行（含尚未授权的），一行显示已授权品种数与覆盖区域数，支持名称搜索；
 * - 右侧：筛选 + 授权清单（授权品种 / 授权区域 / 授权时间 / 操作：详情 / 编辑 / 撤销）；
 * - 品种、区域默认只显示前 4 个，鼠标移入看全部；
 * - 本页不区分授权状态：清单只列未撤销、未失效的授权，撤销后即从清单移除；
 * - 合作中可新增、编辑与撤销授权；合作暂停时禁止新增（编辑只能缩减）、允许撤销；合作终止时仅可查阅历史
 *   （规则在 cooperationModel，本页不展示合作状态，仅在操作被拦截时给出提示）。
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { usePermission } from '../context/PermissionContext';
import {
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  grantBusinessAuth,
  latestRelationshipsOfPharma,
  revokeBusinessAuth,
  subscribeCooperation,
  tenantNameOf,
  updateBusinessAuth,
  type BusinessAuthorization as BusinessAuthRecord,
  type CoopOpResult,
} from '../data/cooperationModel';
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
import {
  buildVarietyPickerOptions,
  type VarietyPickerOption,
} from './variety-auth/varietyPickerModel';
import { VarietyNames } from '../components/VarietyNames';
import { varietyLineOfName } from '../domain/varietyLine';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  /** 从合作关系 / 准入详情跳转过来时预选的服务商租户 id */
  focusProviderTenantId?: string;
}

/** 授予 / 撤销原因不在此页录入；服务商端详情与门页提示会展示该文案 */
const GRANT_REASON = '药厂授予品种授权';
const REVOKE_REASON = '药厂撤销品种授权';
/** 清单筛选：variety = 品种登记键，region = 区域名；选项取自当前服务商的授权清单 */
const EMPTY_FILTERS = { variety: '', region: '' };

/** 单行省略：品种 / 区域过多时不换行，完整内容见悬停提示与「详情」 */
const ellipsis: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

/** 授权清单列：授权品种列吃剩余宽度，其余列固定宽，保证「操作」列在 1280 宽下无需横向滚动 */
const COLUMNS: Array<{ title: string; width?: CSSProperties['width'] }> = [
  { title: '授权品种' },
  { title: '授权区域', width: '18%' },
  { title: '授权时间', width: 136 },
  { title: '操作', width: 236 },
];

/**
 * 本页只管品种授权：关系下的项目 / 区域类记录不在页面展示（区域类仅作未指定区域时的回退来源）。
 * 页面不区分授权状态：已撤销 / 已失效的授权不再列出（模型层仍保留记录，仅不可再编辑、撤销）。
 */
function varietyAuthsOf(relationshipId: string): BusinessAuthRecord[] {
  return authorizationsOfRelationship(relationshipId).filter((a) => {
    if (a.kind !== 'variety') return false;
    const runtime = businessAuthRuntimeStatus(a);
    return runtime === 'active' || runtime === 'pending';
  });
}

/** 品种行未指定区域时，回退该关系的区域授权（与下游任务 / 范围口径一致） */
function fallbackRegionsOf(relationshipId: string): string[] {
  return authorizationsOfRelationship(relationshipId)
    .filter((x) => x.kind === 'region' && businessAuthRuntimeStatus(x) === 'active')
    .flatMap((x) => x.items);
}

function regionsOfAuth(a: BusinessAuthRecord, fallback: string[]): string[] {
  return a.lineRegions && a.lineRegions.length > 0 ? a.lineRegions : fallback;
}

/** 一家服务商的授权概况：去重后的品种数与覆盖区域数（左栏一行展示） */
function authStatsOf(relationshipId: string): { varietyCount: number; regionCount: number } {
  const fallback = fallbackRegionsOf(relationshipId);
  const auths = varietyAuthsOf(relationshipId);
  return {
    varietyCount: new Set(auths.flatMap((a) => a.items)).size,
    regionCount: new Set(auths.flatMap((a) => regionsOfAuth(a, fallback))).size,
  };
}

export function BusinessAuthorization({ addToast, focusProviderTenantId }: Props) {
  const { principal, can, previewReadOnly, logAudit } = usePermission();
  const names = useProductNames();
  const baseIds = useMemo(() => new Set(names.archive.map((v) => v.id)), [names.archive]);
  /** 品种文字：「通用名 规格」（没记品规的历史记录列该品种全部规格）；清单 / 筛选 / 提示统一口径 */
  const varietyText = useCallback(
    (item: string, specIds?: string[]) => varietyLineOfName(item, names.catalog, specIds),
    [names.catalog],
  );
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
  const [filters, setFilters] = useState<{ variety: string; region: string }>(EMPTY_FILTERS);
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

  // 2026-12-01 变更单：品种授权独立维护，不再受合作关系「合作中 / 已停止」状态联动限制
  const canGrantNow = Boolean(activeRel);

  /** 品种行未指定区域时，回退该关系的区域授权（与下游任务 / 范围口径一致） */
  const relRegions = useMemo(() => (activeRel ? fallbackRegionsOf(activeRel.id) : []), [activeRel, coopRev]);

  const regionsOf = (a: BusinessAuthRecord): string[] => regionsOfAuth(a, relRegions);

  /** 筛选下拉的选项：当前服务商清单里出现过的品种（逐个展开）与区域，去重后按清单顺序 */
  const varietyFilterOptions = useMemo(
    () => [...new Set(relAuths.flatMap((a) => a.items))].map((item) => ({ value: item, label: varietyText(item) })),
    [relAuths, varietyText],
  );
  const regionFilterOptions = useMemo(
    () => [...new Set(relAuths.flatMap((a) => regionsOf(a)))].map((region) => ({ value: region, label: region })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relAuths, relRegions],
  );
  /** 选中的值已不在清单里（对应授权被撤销 / 调走）时按未选处理，下拉回到「全部」 */
  const activeVariety = varietyFilterOptions.some((o) => o.value === filters.variety) ? filters.variety : '';
  const activeRegion = regionFilterOptions.some((o) => o.value === filters.region) ? filters.region : '';

  /** 下拉一选即过滤：品种命中该行任一品种，区域命中该行覆盖的任一区域，两者都选取交集 */
  const filteredAuths = useMemo(
    () =>
      relAuths.filter(
        (a) =>
          (!activeVariety || a.items.includes(activeVariety)) &&
          (!activeRegion || regionsOf(a).includes(activeRegion)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relAuths, activeVariety, activeRegion, relRegions],
  );

  /** 授权品种候选：一行一个品种（按档案确认归属分组），保存值仍是既有的名称登记键 */
  const varietyOptions = useMemo<VarietyPickerOption[]>(
    () => buildVarietyPickerOptions(names.catalog, baseIds),
    [names.catalog, baseIds],
  );

  /** 操作失败的返回值；查重命中时用统一显示名拼提示（模型里只有品种登记键） */
  function failureOf(result: CoopOpResult): { ok: false; error: string | undefined } {
    if (!result.conflicts?.length) return { ok: false, error: result.error };
    const parts = result.conflicts.map(
      (c) =>
        `「${varietyText(c.item, c.specIds)}」${c.regions.length > 0 ? `在「${c.regions.join('、')}」` : '（不限区域）'}已授权`,
    );
    return { ok: false, error: `${parts.join('；')}，无需重复授予` };
  }

  function submitGrant(input: VarietyAuthFormValue): { ok: boolean; error?: string } {
    if (!activeRel) return { ok: false };
    const result = grantBusinessAuth({
      relationshipId: activeRel.id,
      kind: 'variety',
      items: input.items,
      itemSpecs: input.itemSpecs,
      lineRegions: input.lineRegions,
      reason: GRANT_REASON,
      actor: principal.name,
    });
    if (!result.ok) return failureOf(result);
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
    const result = updateBusinessAuth(auth.id, {
      items: value.items,
      itemSpecs: value.itemSpecs,
      lineRegions: value.lineRegions,
      actor: principal.name,
    });
    if (!result.ok) return failureOf(result);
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
      description: `${providerName} · ${target.items.map((item) => varietyText(item, target.itemSpecs?.[item])).join('、')} 对应业务即时不可操作；历史记录保留。`,
    });
  }

  /** 编辑弹窗的初始值：区域名先对齐标准选项（如「陕西省」→「陕西」），对不上的补进候选 */
  const editingAuth = formTarget && formTarget !== 'create' ? formTarget : null;
  const editRegions = editingAuth ? alignRegionValues(regionsOf(editingAuth)) : null;
  /** 历史登记键在候选里没有对应项（档案未收录 / 已撤销药厂的品种）：补进候选，保证已选项可见、可移除 */
  const extraVarietyOptions = editingAuth
    ? editingAuth.items
        .filter((item) => !varietyOptions.some((o) => o.value === item))
        .map((item) => ({
          id: item,
          value: item,
          label: varietyText(item),
          approvalNo: '',
          disabled: false,
          specIds: [],
          keywords: [],
          note: '历史登记名称（品种档案未收录）',
        }))
    : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="品种授权"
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
              授权服务提供方（{rels.length}）
            </div>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }} aria-hidden />
              <input
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder="搜索服务提供方…"
                aria-label="搜索授权服务提供方"
                style={{ ...inputStyle, paddingLeft: 28, height: 32, fontSize: 'var(--fs-12)' }}
              />
            </div>

            {visibleRels.length === 0 ? (
              <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF', padding: '12px 4px', textAlign: 'center' }}>
                {rels.length === 0 ? '暂无授权服务提供方' : '无匹配服务提供方'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {visibleRels.map((rel) => {
                  const selected = rel.id === activeRel?.id;
                  const stats = authStatsOf(rel.id);
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => {
                        setSelectedProviderId(rel.providerTenantId);
                        setFilters(EMPTY_FILTERS);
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
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                          fontSize: 'var(--fs-11)',
                          color: stats.varietyCount > 0 ? '#475467' : '#98A2B3',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {stats.varietyCount > 0 ? (
                          <>
                            <span>已授权 {stats.varietyCount} 个品种</span>
                            <span>覆盖区域 {stats.regionCount} 个</span>
                          </>
                        ) : (
                          '暂无品种授权'
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 右侧：筛选栏 + 授权清单 */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!activeRel ? (
              <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
                <EmptyState title="请选择授权服务提供方" description="从左侧选择一个服务提供方查看与管理其品种授权。" />
              </div>
            ) : (
              <>
                <FilterBar
                  fields={[
                    { id: 'variety', label: '授权品种', type: 'select', placeholder: '全部品种', width: 220, options: varietyFilterOptions },
                    { id: 'region', label: '授权区域', type: 'select', placeholder: '全部区域', width: 160, options: regionFilterOptions },
                  ]}
                  values={{ variety: activeVariety, region: activeRegion }}
                  onChange={(id, val) => setFilters((p) => ({ ...p, [id]: val }))}
                  // 下拉一选即过滤，「查询」按钮无需再做事（公共 FilterBar 固定带该按钮）
                  onSearch={() => {}}
                  onReset={() => setFilters(EMPTY_FILTERS)}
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
                            <td colSpan={4} style={{ padding: 0 }}>
                              <EmptyState
                                title={relAuths.length === 0 ? '尚无品种授权' : '没有匹配的授权记录'}
                                description={
                                  relAuths.length === 0
                                    ? '该服务提供方暂无品种授权——授权后才能承接本厂业务；点击右上角「新建授权」开始。'
                                    : '调整筛选条件后重试。'
                                }
                              />
                            </td>
                          </tr>
                        ) : (
                          filteredAuths.map((a) => {
                            const regions = regionsOf(a);
                            return (
                              <tr key={a.id}>
                                <td style={{ ...tdStyle, fontWeight: 500 }}>
                                  <VarietyNames names={a.items} specIdsOf={(name) => a.itemSpecs?.[name]} />
                                </td>
                                <td style={{ ...tdStyle, color: regions.length > 0 ? '#344054' : '#9CA3AF' }}>
                                  {regions.length > 0 ? <HoverNames label="授权区域" names={regions} /> : '不限'}
                                </td>
                                <td style={{ ...tdStyle, whiteSpace: 'nowrap', fontSize: 'var(--fs-12)' }}>
                                  <span className="font-mono-nums">{a.grantedAt}</span>
                                </td>
                                <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                    <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => setDetailAuth(a)}>
                                      详情
                                    </Button>
                                    {canEdit && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        icon={<Pencil size={13} />}
                                        onClick={() => setFormTarget(a)}
                                      >
                                        编辑
                                      </Button>
                                    )}
                                    {canDelete && (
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
          initial={
            editingAuth && editRegions
              ? { items: editingAuth.items, itemSpecs: editingAuth.itemSpecs ?? {}, lineRegions: editRegions.values }
              : undefined
          }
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
          impact={`授权品种：${revokeTarget.items.map((item) => varietyText(item, revokeTarget.itemSpecs?.[item])).join('、')}`}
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
