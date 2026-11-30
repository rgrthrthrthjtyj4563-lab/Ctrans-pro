/**
 * 合作药厂与业务授权（服务商侧 · 只读）：2026-09-15 拍板将服务商侧
 * 原先分列的两个合作/授权菜单合并为本页。
 *
 * - 以药厂为主列表，一家药厂一行；合作状态与业务授权均由药厂控制，本页只读；
 * - 点击药厂打开详情，分「合作状态」「授权品种」「内部使用范围」三区；
 * - 授权品种展示：批准文号、适用科室、通用名、商品名、包装规格、单位、剂型、
 *   药品上市许可持有人（MAH）、授权区域（由药厂品种授权派生，只读）、授权状态、
 *   撤销/失效原因（仅对外标准文案）；
 * - 「内部使用范围」只读展示当前哪些成员/角色正在使用该药厂品种；配置入口在
 *   「角色与数据范围 · 已授权成员」。
 */
import { useEffect, useMemo, useState } from 'react';
import { Building2, ChevronRight } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';
import { StatusTag } from '../components/StatusTag';
import { usePermission } from '../context/PermissionContext';
import {
  activeAuthSummaryOfRelationship,
  authorizationsOfRelationship,
  businessAuthKindLabel,
  businessAuthRuntimeStatus,
  businessAuthStatusLabel,
  latestRelationshipsOfProvider,
  subscribeCooperation,
  tenantNameOf,
  type ProviderPharmaRelationship,
} from '../data/cooperationModel';
import { specLabelOf } from '../domain/productName';
import type { Variety } from '../types';
import { useProductNames } from '../hooks/useProductNames';
import type { ToastMessage } from '../components/Toast';
import { InfoBanner, tdStyle, thStyle } from './permUi';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
}

interface VarietyMeta {
  /** 品种显示名：完整通用名（商品名） */
  displayName: string
  /** 真正的商品名（旧数据混入的「通用名(规格)」不算）；无商品名为 — */
  tradeName: string
  approvalNo: string
  applicableDept: string
  packSpec: string
  unit: string
  dosageForm: string
  holder: string
}

function specMeta(productName: string, brand: string, spec: Variety): VarietyMeta {
  return {
    displayName: productName,
    // 商品名取品种级登记（确认归属组统一一个商品名）；无商品名为 —
    tradeName: brand || '—',
    approvalNo: spec.approvalNo || '—',
    // 适用科室为正式展示名称；历史「通用科室」字段仅做兼容映射
    applicableDept: spec.applicableDept || '—',
    packSpec: specLabelOf(spec) || '—',
    unit: spec.unit || '—',
    dosageForm: spec.dosageForm || '—',
    holder: spec.holder || '—',
  }
}

/** 品种档案未收录的历史登记名称：只能按原文本显示，占位并注明 */
function unknownMeta(name: string): VarietyMeta {
  return {
    displayName: name, tradeName: '—', approvalNo: '—', applicableDept: '—',
    packSpec: '—', unit: '—', dosageForm: '—', holder: '—',
  }
}

export function ProviderPartners({ addToast }: Props) {
  void addToast;
  const store = usePermission();
  const names = useProductNames();
  const { principal, users, assignments, roles } = store;
  const providerTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  const providerName = principal.realm === 'TENANT' ? principal.tenantName : '';

  const [coopRev, bump] = useState(0);
  useEffect(() => subscribeCooperation(() => bump(x => x + 1)), []);
  const rows = useMemo(() => {
    void coopRev;
    return latestRelationshipsOfProvider(providerTenantId);
  }, [providerTenantId, coopRev]);

  const [detailRelId, setDetailRelId] = useState<string | null>(null);
  const detailRel = rows.find(r => r.id === detailRelId) ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="合作药厂与业务授权"
        description={`「${providerName}」与各药厂的合作状态、授权品种与内部使用范围（只读）。合作生效、暂停、终止与品种授权的授予/撤销均由药厂控制。`}
      />
      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <div style={{ marginBottom: 12 }}>
          <InfoBanner>
            一家药厂一行，点击查看合作状态、授权品种（批准文号 / 适用科室 / MAH / 派生授权区域等）与内部使用范围。
            员工可处理的药厂与品种，须在药厂授权范围内由「角色与数据范围 · 已授权成员」授予；授权被药厂撤销后对应业务全员即时不可操作。
          </InfoBanner>
        </div>
        <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
          {rows.length === 0 ? (
            <EmptyState title="暂无合作药厂" description="通过「准入申请」被药厂审核通过后，合作关系会自动建立并进入本清单。" />
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>{['合作药厂', '合作状态', '合作生效', '有效品种', '最近使用', ''].map(h => <th key={h} style={thStyle}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map(rel => {
                  const sum = activeAuthSummaryOfRelationship(rel.id);
                  return (
                    <tr key={rel.id} style={{ cursor: 'pointer' }} onClick={() => setDetailRelId(rel.id)}>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Building2 size={14} aria-hidden style={{ color: '#9CA3AF' }} />
                          <div>
                            <div style={{ fontWeight: 600 }}>{tenantNameOf(rel.pharmaTenantId)}</div>
                            <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF', marginTop: 1 }}>点击查看授权品种与内部使用范围</div>
                          </div>
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <StatusTag
                          status={rel.status === 'active' ? '合作中' : rel.status === 'paused' ? '已暂停' : '已终止'}
                          size="sm"
                        />
                      </td>
                      <td style={{ ...tdStyle, fontFamily: "'JetBrains Mono', monospace" }}>{rel.effectiveFrom}</td>
                      <td style={tdStyle}>
                        {rel.status === 'terminated' ? (
                          <span style={{ color: '#9CA3AF' }}>—</span>
                        ) : sum.varieties.length === 0 ? (
                          <span style={{ color: '#C77A16' }}>无有效品种授权</span>
                        ) : (
                          <span style={{ color: '#248A5A' }}>{sum.varieties.map(names.of).join('、')}</span>
                        )}
                      </td>
                      <td style={{ ...tdStyle, color: '#667085' }}>{rel.lastUsedAt ?? '—'}</td>
                      <td style={{ ...tdStyle, color: '#9CA3AF' }}><ChevronRight size={14} aria-hidden /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {detailRel && (
        <PharmaAuthDetail
          rel={detailRel}
          providerTenantId={providerTenantId}
          onClose={() => setDetailRelId(null)}
          users={users}
          assignments={assignments}
          roles={roles}
        />
      )}
    </div>
  );
}

function PharmaAuthDetail({
  rel, providerTenantId, onClose, users, assignments, roles,
}: {
  rel: ProviderPharmaRelationship;
  providerTenantId: string;
  onClose: () => void;
  users: ReturnType<typeof usePermission>['users'];
  assignments: ReturnType<typeof usePermission>['assignments'];
  roles: ReturnType<typeof usePermission>['roles'];
}) {
  const auths = authorizationsOfRelationship(rel.id);
  const varietyAuths = auths.filter(a => a.kind === 'variety');
  const otherAuths = auths.filter(a => a.kind !== 'variety');
  const pharmaName = tenantNameOf(rel.pharmaTenantId);
  const names = useProductNames();

  /** 授权品种行 → 品规明细行：名称唯一对应到品种时按其已确认归属的规格逐行列出（批准文号可核对）；对不上的按原文本占位 */
  const metaRowsOf = (name: string): VarietyMeta[] => {
    const hit = names.resolve(name);
    return hit.status === 'unique' ? hit.product.specs.map((spec) => specMeta(hit.product.displayName, hit.product.tradeName, spec)) : [unknownMeta(name)];
  };

  /** 内部使用范围：本服务商名下被授予该药厂的成员授权（只读；配置在「角色与数据范围」） */
  const internalUses = assignments.filter(
    a => a.tenantId === providerTenantId && (a.pharmaTenantIds ?? []).includes(rel.pharmaTenantId),
  );

  return (
    <Modal open title={`合作药厂与业务授权 · ${pharmaName}`} onClose={onClose} width={880} maxHeight="82vh"
      footer={<Button variant="primary" onClick={onClose}>关闭</Button>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* 一、合作状态 */}
        <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>① 合作状态（药厂控制 · 本服务商只读）</h4>
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, padding: 12, display: 'grid', gap: 6, fontSize: 'var(--fs-13)' }}>
            <div>
              <span style={{ color: '#9CA3AF' }}>合作状态 </span>
              <StatusTag status={rel.status === 'active' ? '合作中' : rel.status === 'paused' ? '已暂停' : '已终止'} size="sm" />
            </div>
            <div><span style={{ color: '#9CA3AF' }}>合作生效日 </span>{rel.effectiveFrom}</div>
            <div><span style={{ color: '#9CA3AF' }}>关系来源 </span>{rel.source === 'manual' ? '药厂线下准入导入（资质审查线下完成）' : '服务商准入审核通过'}</div>
            {rel.pausedAt && <div><span style={{ color: '#9CA3AF' }}>暂停时间 </span>{rel.pausedAt}{rel.pausedReason ? ` · ${rel.pausedReason}` : ''}</div>}
            {rel.terminatedAt && <div><span style={{ color: '#9CA3AF' }}>终止时间 </span>{rel.terminatedAt}{rel.terminatedReason ? ` · ${rel.terminatedReason}` : ''}</div>}
            <div><span style={{ color: '#9CA3AF' }}>最近使用 </span>{rel.lastUsedAt ?? '—'}</div>
            {rel.status === 'paused' && (
              <div style={{ color: '#C77A16', fontSize: 'var(--fs-12)' }}>
                合作已暂停期间：不可承接新任务或新增拜访，药厂不可新增业务授权；在途任务可正常推进收尾与结算，历史数据可正常查阅导出。
              </div>
            )}
            {rel.status === 'terminated' && (
              <div style={{ color: '#475569', fontSize: 'var(--fs-12)' }}>
                合作已终止：业务授权已全部撤销，禁止一切新增与收尾写操作；可正常进入该药厂查阅与导出历史业务数据（只读归档模式）。
              </div>
            )}
          </div>
        </section>

        {/* 二、授权品种 */}
        <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>② 授权品种（含已撤销记录）</h4>
          {varietyAuths.length === 0 ? (
            <div style={{ fontSize: 'var(--fs-13)', color: '#9CA3AF', border: '1px solid var(--color-border)', borderRadius: 8, padding: 12 }}>
              药厂尚未授予品种业务授权（合作生效后由药厂在「业务授权」页授予）。
            </div>
          ) : (
            <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 800 }}>
                  <thead>
                    <tr>
                      {['品种', '商品名', '批准文号', '适用科室', '剂型', '包装规格', '单位', '上市许可持有人', '授权区域（派生·只读）', '授权状态', '撤销/失效原因'].map(h => (
                        <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {varietyAuths.flatMap(auth => {
                      const rt = businessAuthRuntimeStatus(auth);
                      return auth.items.flatMap((name, i) =>
                        metaRowsOf(name).map((meta, j) => {
                        const regions = auth.lineRegions && auth.lineRegions.length > 0
                          ? auth.lineRegions
                          : activeAuthSummaryOfRelationship(rel.id).regions;
                        return (
                          <tr key={`${auth.id}-${i}-${j}`}>
                            <td style={tdStyle}>
                              <div style={{ fontWeight: 600 }}>{meta.displayName}</div>
                            </td>
                            <td style={{ ...tdStyle, color: '#9CA3AF' }}>{meta.tradeName}</td>
                            <td style={{ ...tdStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: 'var(--fs-12)' }}>{meta.approvalNo}</td>
                            <td style={tdStyle}>{meta.applicableDept}</td>
                            <td style={tdStyle}>{meta.dosageForm}</td>
                            <td style={{ ...tdStyle, fontSize: 'var(--fs-12)' }}>{meta.packSpec}</td>
                            <td style={tdStyle}>{meta.unit}</td>
                            <td style={{ ...tdStyle, fontSize: 'var(--fs-12)' }}>{meta.holder}</td>
                            <td style={{ ...tdStyle, fontSize: 'var(--fs-12)' }}>{regions.length > 0 ? regions.join('、') : '—'}</td>
                            <td style={tdStyle}><StatusTag status={businessAuthStatusLabel(rt)} size="sm" /></td>
                            <td style={{ ...tdStyle, fontSize: 'var(--fs-12)', color: rt === 'active' || rt === 'pending' ? '#9CA3AF' : '#C73A3A', maxWidth: 220 }}>
                              {rt === 'active' || rt === 'pending'
                                ? '—'
                                : rt === 'revoked' && auth.revokedAt
                                  ? `${auth.revokedBy ?? '药厂'} 于 ${auth.revokedAt}${auth.reason ? `：${auth.reason}` : ''}`
                                  : rt === 'expired' && auth.effectiveTo
                                    ? `已过有效期（${auth.effectiveTo}）`
                                    : auth.reason || '已失效'}
                            </td>
                          </tr>
                        );
                      }));
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {otherAuths.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 'var(--fs-12)', color: '#667085' }}>
              其他资格：{otherAuths.map(a => `${businessAuthKindLabel(a.kind)}（${a.items.join('、')}）· ${businessAuthStatusLabel(businessAuthRuntimeStatus(a))}`).join('；')}
            </div>
          )}
        </section>

        {/* 三、内部使用范围 */}
        <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 'var(--fs-13)', fontWeight: 700, color: 'var(--color-text-1)' }}>③ 内部使用范围（只读 · 配置在「角色与数据范围」）</h4>
          {internalUses.length === 0 ? (
            <div style={{ fontSize: 'var(--fs-13)', color: '#9CA3AF', border: '1px solid var(--color-border)', borderRadius: 8, padding: 12 }}>
              暂无成员被授予该药厂；服务商管理员可在「角色与数据范围 · 已授权成员」中，在药厂授权范围内为成员配置。
            </div>
          ) : (
            <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>{['成员', '角色', '可处理品种', '授权状态'].map(h => <th key={h} style={thStyle}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {internalUses.map(a => {
                    const user = users.find(u => u.id === a.userId);
                    const roleName = roles.find(r => r.id === a.roleId)?.name ?? '（已删除角色）';
                    const allVarieties = activeAuthSummaryOfRelationship(rel.id).varieties;
                    const scoped = a.varietyNames && a.varietyNames.length > 0 ? a.varietyNames : allVarieties;
                    return (
                      <tr key={a.id}>
                        <td style={tdStyle}>
                          <div style={{ fontWeight: 600 }}>{user?.name ?? a.userId}</div>
                          <div style={{ fontSize: 'var(--fs-12)', color: '#9CA3AF' }}>{user?.account}</div>
                        </td>
                        <td style={tdStyle}>{roleName}</td>
                        <td style={{ ...tdStyle, fontSize: 'var(--fs-12)' }}>{scoped.length > 0 ? scoped.map(names.of).join('、') : '—'}</td>
                        <td style={tdStyle}><StatusTag status={a.status === 'active' ? '生效' : a.status === 'revoked' ? '已回收' : a.status === 'expired' ? '已过期' : '待复核'} size="sm" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
