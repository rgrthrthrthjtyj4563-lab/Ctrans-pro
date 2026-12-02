/**
 * 合作关系（服务商侧 · 只读）：药厂同名页「合作关系」的只读版。
 * - 一家药厂一行，列与药厂侧一致（对方主体 / 统一社会信用代码 / 准入来源 / 合作状态 / 品种授权状态 / 合作生效日期）；
 * - 合作状态由药厂控制：本页没有新增、停止、恢复、删除，操作列只有「详情」；
 * - 品种与区域授权在服务商「品种授权」页查看。
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Eye } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar } from '../../components/FilterBar';
import { EmptyState } from '../../components/EmptyState';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { StatusTag } from '../../components/StatusTag';
import { usePermission } from '../../context/PermissionContext';
import { relationshipSourceLabel, type ProviderPharmaRelationship } from '../../data/cooperationModel';
import { useCooperationRevision } from '../../hooks/useServingBizScope';
import { tdStyle, thStyle } from '../permUi';
import { providerCoopRowsOf, type ProviderCoopRow } from './providerCoopRows';

const mono = "'JetBrains Mono', monospace";
const PHARMA_PAUSED_TIP = '对方系统服务已暂停，暂无法发出新任务';

/** 筛选初值 / 重置值（kw 药厂 · status 合作状态 · source 准入来源 · authState 品种授权） */
const EMPTY_FILTERS: Record<string, string> = { kw: '', status: '', source: '', authState: '' };

function statusLabelOf(status: ProviderPharmaRelationship['status']): '合作中' | '已停止' {
  return status === 'active' ? '合作中' : '已停止';
}

export function ProviderCooperation() {
  const { principal } = usePermission();
  const providerTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const providerName = principal.realm === 'TENANT' ? principal.tenantName : '';
  const coopRev = useCooperationRevision();

  const [filters, setFilters] = useState<Record<string, string>>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Record<string, string>>(EMPTY_FILTERS);
  const [detailRelId, setDetailRelId] = useState<string | null>(null);

  const allRows = useMemo(() => {
    void coopRev;
    return providerCoopRowsOf(providerTenantId);
  }, [providerTenantId, coopRev]);

  const filteredRows = useMemo(() => {
    const kw = (applied.kw ?? '').trim().toLowerCase();
    return allRows.filter((item) => {
      if (kw && !`${item.pharmaName} ${item.uscc}`.toLowerCase().includes(kw)) return false;
      if (applied.status && item.rel.status !== applied.status) return false;
      if (applied.source && item.source !== applied.source) return false;
      if (applied.authState === 'granted' && item.varietyCount === 0) return false;
      if (applied.authState === 'missing' && item.varietyCount > 0) return false;
      return true;
    });
  }, [allRows, applied]);

  const stats = useMemo(() => ({
    total: allRows.length,
    active: allRows.filter((r) => r.rel.status === 'active').length,
    stopped: allRows.filter((r) => r.rel.status === 'stopped').length,
  }), [allRows]);

  const detailRow = detailRelId ? allRows.find((r) => r.rel.id === detailRelId) ?? null : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="合作关系"
        description={`「${providerName}」与各药厂的合作状态（合作中 / 已停止），只读。合作状态由药厂控制；品种与区域授权在「品种授权」查看。`}
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <FilterBar
          fields={[
            { id: 'kw', label: '药厂', type: 'text', placeholder: '药厂名称 / 统一社会信用代码', width: 240 },
            {
              id: 'status',
              label: '合作状态',
              type: 'select',
              options: [
                { value: '', label: '全部状态' },
                { value: 'active', label: '合作中' },
                { value: 'stopped', label: '已停止' },
              ],
            },
            {
              id: 'source',
              label: '准入来源',
              type: 'select',
              options: [
                { value: '', label: '全部来源' },
                { value: 'access', label: '平台准入' },
                { value: 'manual', label: '外部准入' },
              ],
            },
            {
              id: 'authState',
              label: '品种授权',
              type: 'select',
              options: [
                { value: '', label: '全部' },
                { value: 'granted', label: '已配置授权' },
                { value: 'missing', label: '待配置授权' },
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
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-12)', color: '#667085' }}>
              <span>共 <strong style={{ color: 'var(--color-text-1)', fontFamily: mono }}>{filteredRows.length}</strong> / {stats.total} 家</span>
              <span>合作中 <strong style={{ color: '#248A5A', fontFamily: mono }}>{stats.active}</strong></span>
              <span>已停止 <strong style={{ color: '#667085', fontFamily: mono }}>{stats.stopped}</strong></span>
            </span>
          }
        />

        <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
          {allRows.length === 0 ? (
            <EmptyState
              title="暂无合作关系"
              description="药厂通过「服务提供方准入」审核后自动建立合作，或由药厂在「合作关系」中添加本企业码直接建联；建立后合作药厂会显示在这里。"
            />
          ) : filteredRows.length === 0 ? (
            <EmptyState title="没有符合筛选条件的合作关系" description="调整搜索关键词或筛选条件后重试。" />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {[
                      '药厂名称',
                      '统一社会信用代码',
                      '准入来源',
                      '合作状态',
                      '品种授权状态',
                      '合作生效日期',
                      '操作',
                    ].map((h) => (
                      <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((item) => (
                    <CoopRow key={item.rel.id} row={item} onDetail={() => setDetailRelId(item.rel.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 合作详情弹窗（只读） */}
      {detailRow && (
        <Modal
          open
          title={`合作关系详情 · ${detailRow.pharmaName}`}
          onClose={() => setDetailRelId(null)}
          width={760}
          maxHeight="82vh"
          footer={<Button variant="primary" onClick={() => setDetailRelId(null)}>关闭</Button>}
        >
          <CoopDetailFields row={detailRow} />
        </Modal>
      )}
    </div>
  );
}

function CoopRow({ row, onDetail }: { row: ProviderCoopRow; onDetail: () => void }) {
  return (
    <tr>
      <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--color-text-1)', whiteSpace: 'nowrap' }}>
        {row.pharmaName}
      </td>
      <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', color: '#475467', whiteSpace: 'nowrap' }}>
        {row.uscc || '—'}
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        <span
          style={{
            display: 'inline-block',
            fontSize: 'var(--fs-12)',
            padding: '2px 8px',
            borderRadius: 4,
            fontWeight: 500,
            color: row.source === 'manual' ? '#2F6BCE' : '#475467',
            background: row.source === 'manual' ? '#EBF2FE' : '#F3F4F6',
            border: `1px solid ${row.source === 'manual' ? '#C9DDF7' : '#E5E7EB'}`,
          }}
        >
          {relationshipSourceLabel(row.rel.source)}
        </span>
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <StatusTag status={statusLabelOf(row.rel.status)} size="sm" />
          {!row.pharmaActive && (
            <span
              tabIndex={0}
              title={PHARMA_PAUSED_TIP}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '2px 6px',
                borderRadius: 9999,
                fontSize: 11,
                fontWeight: 500,
                lineHeight: 1,
                color: '#C73A3A',
                backgroundColor: '#FEECEC',
                border: '1px solid #F5C6C6',
                whiteSpace: 'nowrap',
              }}
            >
              异常
            </span>
          )}
        </div>
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        {row.varietyCount > 0 ? (
          <span style={{ color: '#248A5A', fontWeight: 500 }}>已授权 {row.varietyCount} 项</span>
        ) : (
          <span style={{ color: '#C77A16', fontWeight: 500 }}>待配置</span>
        )}
      </td>
      <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', whiteSpace: 'nowrap' }}>
        {row.rel.effectiveFrom}
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={onDetail}>
          详情
        </Button>
      </td>
    </tr>
  );
}

function CoopDetailFields({ row }: { row: ProviderCoopRow }) {
  const fields: Array<[string, ReactNode]> = [
    ['药厂名称', row.pharmaName],
    ['统一社会信用代码', <span style={{ fontFamily: mono }}>{row.uscc || '—'}</span>],
    ['准入来源', relationshipSourceLabel(row.rel.source)],
    [
      '当前合作状态',
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <StatusTag status={statusLabelOf(row.rel.status)} size="sm" />
        {!row.pharmaActive && <span style={{ fontSize: 'var(--fs-12)', color: '#C73A3A' }}>{PHARMA_PAUSED_TIP}</span>}
      </div>,
    ],
    ['合作生效日期', <span style={{ fontFamily: mono }}>{row.rel.effectiveFrom}</span>],
    ['有效品种授权', row.varietyCount > 0 ? `${row.varietyCount} 项` : '待配置'],
    ['最近业务使用', <span style={{ fontFamily: mono }}>{row.rel.lastUsedAt ?? '—'}</span>],
  ];
  if (row.rel.stoppedAt) {
    fields.push(['停止时间', <span style={{ fontFamily: mono }}>{row.rel.stoppedAt}{row.rel.stoppedReason ? ` · ${row.rel.stoppedReason}` : ''}</span>]);
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, padding: 14, borderRadius: 8, border: '1px solid var(--color-border)', background: '#FAFBFC', fontSize: 'var(--fs-13)' }}>
      {fields.map(([label, val]) => (
        <div key={label}>
          <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>{label}</div>
          <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{val}</div>
        </div>
      ))}
    </div>
  );
}
