/**
 * 品种授权（服务商侧 · 只读）：药厂同名页「品种授权」的只读版。
 * - 左栏「授权药厂」：有合作关系的药厂一家一行（含尚未授权的），行内显示已授权品种数与覆盖区域数，支持搜索；
 * - 右侧：筛选 + 授权清单（授权品种 / 授权区域 / 授权时间 / 操作：详情），品种与区域默认只显示前 4 个，鼠标移入看全部；
 * - 授权由药厂控制：本页没有新建、编辑、撤销；清单只列未撤销、未失效的授权（与药厂侧口径一致）。
 */
import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { Eye, Search } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar } from '../../components/FilterBar';
import { EmptyState } from '../../components/EmptyState';
import { Button } from '../../components/Button';
import { usePermission } from '../../context/PermissionContext';
import type { BusinessAuthorization as BusinessAuthRecord } from '../../data/cooperationModel';
import { useProductNames } from '../../hooks/useProductNames';
import { useCooperationRevision } from '../../hooks/useServingBizScope';
import { inputStyle, tdStyle, thStyle } from '../permUi';
import { VarietyAuthDetailModal } from '../variety-auth/VarietyAuthModals';
import { HoverNames } from '../variety-auth/HoverNames';
import { VarietyNames } from '../../components/VarietyNames';
import { varietyLineOfName } from '../../domain/varietyLine';
import {
  authStatsOf,
  fallbackRegionsOf,
  providerCoopRowsOf,
  regionsOfAuth,
  varietyAuthsOf,
} from './providerCoopRows';

/** 清单筛选：variety = 品种登记键，region = 区域名；选项取自当前药厂的授权清单 */
const EMPTY_FILTERS = { variety: '', region: '' };

/** 单行省略：药厂 / 品种 / 区域过多时不换行，完整内容见悬停提示与「详情」 */
const ellipsis: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

/** 授权清单列：授权品种列吃剩余宽度，其余列固定宽（服务商侧操作列只有「详情」） */
const COLUMNS: Array<{ title: string; width?: CSSProperties['width'] }> = [
  { title: '授权品种' },
  { title: '授权区域', width: '18%' },
  { title: '授权时间', width: 136 },
  { title: '操作', width: 96 },
];

export function ProviderVarietyAuth() {
  const { principal } = usePermission();
  const names = useProductNames();
  const providerTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const providerName = principal.realm === 'TENANT' ? principal.tenantName : '';
  const coopRev = useCooperationRevision();

  /** 品种文字：「通用名 规格」（没记品规的历史记录列该品种全部规格）；清单 / 筛选统一口径 */
  const varietyText = useCallback(
    (item: string, specIds?: string[]) => varietyLineOfName(item, names.catalog, specIds),
    [names.catalog],
  );

  const rows = useMemo(() => {
    void coopRev;
    return providerCoopRowsOf(providerTenantId);
  }, [providerTenantId, coopRev]);

  const [pharmaSearch, setPharmaSearch] = useState('');
  const [selectedRelId, setSelectedRelId] = useState<string>('');
  const [filters, setFilters] = useState<{ variety: string; region: string }>(EMPTY_FILTERS);
  const [detailAuth, setDetailAuth] = useState<BusinessAuthRecord | null>(null);

  const visibleRows = useMemo(() => {
    const q = pharmaSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.pharmaName.toLowerCase().includes(q));
  }, [rows, pharmaSearch]);

  const activeRow = rows.find((r) => r.rel.id === selectedRelId) ?? visibleRows[0] ?? rows[0];
  const relAuths = useMemo(() => (activeRow ? varietyAuthsOf(activeRow.rel.id) : []), [activeRow, coopRev]);

  /** 品种行未指定区域时，回退该关系的区域授权（与下游任务 / 范围口径一致） */
  const relRegions = useMemo(() => (activeRow ? fallbackRegionsOf(activeRow.rel.id) : []), [activeRow, coopRev]);
  const regionsOf = (a: BusinessAuthRecord): string[] => regionsOfAuth(a, relRegions);

  /** 筛选下拉的选项：当前药厂清单里出现过的品种（逐个展开）与区域，去重后按清单顺序 */
  const varietyFilterOptions = useMemo(
    () => [...new Set(relAuths.flatMap((a) => a.items))].map((item) => ({ value: item, label: varietyText(item) })),
    [relAuths, varietyText],
  );
  const regionFilterOptions = useMemo(
    () => [...new Set(relAuths.flatMap((a) => regionsOf(a)))].map((region) => ({ value: region, label: region })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relAuths, relRegions],
  );
  /** 选中的值已不在清单里（对应授权被撤销）时按未选处理，下拉回到「全部」 */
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="品种授权"
        description={`各药厂授予「${providerName}」的品种与区域，只读。授权由药厂控制；合作状态在「合作关系」查看。`}
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          {/* 左侧：授权药厂列表（一家药厂一行 + 搜索） */}
          <div style={{ width: 256, flexShrink: 0, background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: '#475467', marginBottom: 8 }}>
              授权药厂（{rows.length}）
            </div>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }} aria-hidden />
              <input
                value={pharmaSearch}
                onChange={(e) => setPharmaSearch(e.target.value)}
                placeholder="搜索药厂…"
                aria-label="搜索授权药厂"
                style={{ ...inputStyle, paddingLeft: 28, height: 32, fontSize: 'var(--fs-12)' }}
              />
            </div>

            {visibleRows.length === 0 ? (
              <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF', padding: '12px 4px', textAlign: 'center' }}>
                {rows.length === 0 ? '暂无合作药厂' : '无匹配药厂'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {visibleRows.map((row) => {
                  const selected = row.rel.id === activeRow?.rel.id;
                  const stats = authStatsOf(row.rel.id);
                  return (
                    <button
                      key={row.rel.id}
                      type="button"
                      onClick={() => {
                        setSelectedRelId(row.rel.id);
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
                        {row.pharmaName}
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
            {!activeRow ? (
              <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8 }}>
                <EmptyState
                  title="暂无品种授权"
                  description="尚未与药厂建立合作。药厂通过「服务提供方准入」审核或添加本企业码建立合作后，其授予的品种授权会显示在这里。"
                />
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

                <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', minWidth: 640 }}>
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
                                description={relAuths.length === 0 ? '该药厂尚未授予本企业品种授权——授权后才能承接该厂业务。' : '调整筛选条件后重试。'}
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
                                  <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => setDetailAuth(a)}>
                                    详情
                                  </Button>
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

      {/* 品种授权详情（只读） */}
      {detailAuth && activeRow && (
        <VarietyAuthDetailModal
          detail={{ providerName, pharmaName: activeRow.pharmaName, auth: detailAuth, regions: regionsOf(detailAuth) }}
          onClose={() => setDetailAuth(null)}
        />
      )}
    </div>
  );
}
