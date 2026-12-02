/**
 * 删除合作关系弹窗 · 单条（2026-12-01 简化规则）：
 * 点击「删除」后展示服务商全称与统一社会信用代码供操作人核对；
 * 该服务商没有任务记录 →「确认删除」生效；有任务记录 → 提示一句原因，确认按钮禁用。
 * 存在已配置品种授权或归档合同时，额外提示连带删除项（品种授权随合作关系由 model 同步移除，合同由页面侧连带删除）。
 */
import type { ReactNode } from 'react';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import type { ProviderContractRecord } from '../types';
import { relationshipSourceLabel, type ProviderPharmaRelationship } from '../data/cooperationModel';
import type { RelationshipDeletionVerdict } from '../data/cooperationDeleteRules';
import { InfoBanner } from './permUi';

const mono = "'JetBrains Mono', monospace";

/** 服务商身份核对卡：全称 + 统一社会信用代码 + 来源 / 生效日期 */
export function ProviderIdentityCard({
  providerName,
  uscc,
  rel,
}: {
  providerName: string;
  uscc: string;
  rel: ProviderPharmaRelationship;
}) {
  const cells: Array<[string, ReactNode]> = [
    ['服务提供方全称', providerName],
    ['统一社会信用代码', <span style={{ fontFamily: mono }}>{uscc || '—'}</span>],
    ['准入来源', relationshipSourceLabel(rel.source)],
    ['合作生效日期', <span style={{ fontFamily: mono }}>{rel.effectiveFrom}</span>],
  ];
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 10,
        padding: '10px 12px',
        borderRadius: 8,
        background: '#F9FAFB',
        border: '1px solid var(--color-border)',
        fontSize: 'var(--fs-13)',
      }}
    >
      {cells.map(([label, val]) => (
        <div key={label}>
          <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>{label}</div>
          <strong style={{ color: 'var(--color-text-1)' }}>{val}</strong>
        </div>
      ))}
    </div>
  );
}

/** 品种授权 / 归档合同的连带删除说明（单条 / 批量共用同一口径） */
export function cascadeDeleteSummary(varietyCount: number, contract?: ProviderContractRecord): string {
  const parts: string[] = [];
  if (varietyCount > 0) parts.push(`${varietyCount} 项品种授权`);
  if (contract) {
    parts.push(
      `归档合同《${contract.contractFileName ?? '未命名文件'}》${
        contract.uploadedAt ? `（归档于 ${contract.uploadedAt}）` : ''
      }`,
    );
  }
  return parts.join('、');
}

export function CoopDeleteModal({
  providerName,
  uscc,
  rel,
  verdict,
  varietyCount,
  contract,
  error,
  onClose,
  onConfirm,
}: {
  providerName: string;
  uscc: string;
  rel: ProviderPharmaRelationship;
  verdict: RelationshipDeletionVerdict;
  /** 当前有效品种授权项数；大于 0 时提示将随合作关系一并删除 */
  varietyCount: number;
  /** 当前药厂 × 该服务商的归档合同；有则提示并随关系一并删除 */
  contract?: ProviderContractRecord;
  /** 提交失败时在弹窗内显示的错误 */
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { deletable } = verdict;
  const hasAuth = varietyCount > 0;
  const hasContract = Boolean(contract);
  return (
    <Modal
      open
      title="删除合作关系"
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button variant="danger" disabled={!deletable} onClick={onConfirm}>
            确认删除
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <ProviderIdentityCard providerName={providerName} uscc={uscc} rel={rel} />

        {error && <div style={{ color: '#C73A3A', fontSize: 'var(--fs-13)' }}>{error}</div>}

        {deletable ? (
          <>
            <InfoBanner>
              删除后，这家服务提供方会从双方的合作列表中移除，不算「已停止合作」。对方的账号、成员登录、历史准入记录及与其他药厂的合作都不受影响。
            </InfoBanner>
            {(hasAuth || hasContract) && (
              <InfoBanner tone="warning">
                删除合作关系将同步一并删除：{cascadeDeleteSummary(varietyCount, contract)}
                {hasAuth ? '（含该关系下的全部授权记录，后续重新合作需重新配置）' : ''}。
              </InfoBanner>
            )}
          </>
        ) : (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: '#FFF7F7', border: '1px solid #F5C6C6', fontSize: 'var(--fs-13)', fontWeight: 600, color: '#C73A3A' }}>
            {verdict.reason}
          </div>
        )}
      </div>
    </Modal>
  );
}
