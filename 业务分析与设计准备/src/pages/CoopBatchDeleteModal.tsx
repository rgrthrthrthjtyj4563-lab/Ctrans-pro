/**
 * 删除合作关系弹窗 · 批量（2026-12-01 合作关系删除规则）：
 * 列表勾选后进入。系统按单条删除规则逐条检查，分别列出可删除 / 不可删除的数量，
 * 并说明每条不可删除的原因；确认按钮显示实际可删数量（「删除 N 条合作关系」），
 * 全部不可删除时禁用。提交时由页面再次校验，仅删除仍符合条件的记录，并反馈实际删除数量及保留原因。
 */
import { useState } from 'react';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import type { ProviderContractRecord } from '../types';
import type { RelationshipDeletionVerdict } from '../data/cooperationDeleteRules';
import { cascadeDeleteSummary } from './CoopDeleteModal';
import { InfoBanner, tdStyle, thStyle } from './permUi';

const mono = "'JetBrains Mono', monospace";

export interface BatchDeleteRow {
  relId: string;
  providerName: string;
  uscc: string;
  verdict: RelationshipDeletionVerdict;
  /** 当前有效品种授权项数：可删除的行将连同品种授权一并删除 */
  varietyCount: number;
  /** 归档合同：可删除的行将连同合同记录一并删除 */
  contract?: ProviderContractRecord;
}

/** 提交结果：实际删除与保留（含原因），用于弹窗内反馈 */
export interface BatchDeleteOutcome {
  deleted: Array<{ providerName: string; varietyCount: number; contractDeleted: boolean }>;
  retained: Array<{ providerName: string; reason: string }>;
}

export function CoopBatchDeleteModal({
  rows,
  onClose,
  onSubmit,
}: {
  rows: BatchDeleteRow[];
  onClose: () => void;
  /** 页面侧执行：再次校验 → 仅删除仍符合条件的记录 → 返回实际结果 */
  onSubmit: () => BatchDeleteOutcome;
}) {
  const [outcome, setOutcome] = useState<BatchDeleteOutcome | null>(null);

  const deletableRows = rows.filter((r) => r.verdict.deletable);
  const blockedRows = rows.filter((r) => !r.verdict.deletable);
  const authCount = deletableRows.filter((r) => r.varietyCount > 0).length;
  const contractCount = deletableRows.filter((r) => r.contract).length;
  const deletedMap = new Map((outcome?.deleted ?? []).map((d) => [d.providerName, d] as const));
  const retainedMap = new Map((outcome?.retained ?? []).map((x) => [x.providerName, x] as const));

  const preCascadeParts: string[] = [];
  if (authCount > 0) preCascadeParts.push(`${authCount} 条含品种授权`);
  if (contractCount > 0) preCascadeParts.push(`${contractCount} 条有归档合同`);

  const outcomeAuthDeleted = outcome?.deleted.some((d) => d.varietyCount > 0) ?? false;
  const outcomeContractDeleted = outcome?.deleted.some((d) => d.contractDeleted) ?? false;
  const outcomeCascadeParts: string[] = [];
  if (outcomeAuthDeleted) outcomeCascadeParts.push('品种授权');
  if (outcomeContractDeleted) outcomeCascadeParts.push('归档合同');

  /** 每行的判定 / 结果：ok + 说明文字 */
  function rowResult(r: BatchDeleteRow): { ok: boolean; text: string } {
    if (outcome) {
      const done = deletedMap.get(r.providerName);
      if (done) {
        const extras: string[] = [];
        if (done.varietyCount > 0) extras.push(`${done.varietyCount} 项品种授权`);
        if (done.contractDeleted) extras.push('合同记录');
        return { ok: true, text: `已删除${extras.length > 0 ? `（含${extras.join('、')}）` : ''}` };
      }
      return { ok: false, text: retainedMap.get(r.providerName)?.reason ?? '已保留' };
    }
    if (r.verdict.deletable) {
      const cascade = cascadeDeleteSummary(r.varietyCount, r.contract);
      return { ok: true, text: cascade ? `可删除 · 将一并删除${cascade}` : '可删除' };
    }
    return { ok: false, text: r.verdict.reason };
  }

  function handleSubmit() {
    setOutcome(onSubmit());
  }

  return (
    <Modal
      open
      title={outcome ? '批量删除结果' : '批量删除合作关系'}
      onClose={onClose}
      width={820}
      maxHeight="82vh"
      footer={
        outcome ? (
          <Button variant="primary" onClick={onClose}>完成</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button variant="danger" disabled={deletableRows.length === 0} onClick={handleSubmit}>
              删除 {deletableRows.length} 条合作关系
            </Button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {outcome ? (
          <InfoBanner tone={outcome.retained.length > 0 ? 'warning' : 'brand'}>
            实际删除 <strong>{outcome.deleted.length}</strong> 条合作关系
            {outcome.retained.length > 0 ? `，${outcome.retained.length} 条因已有任务记录未删除` : ''}
            {outcomeCascadeParts.length > 0 ? `；对应的${outcomeCascadeParts.join('与')}也已一并删除` : ''}。
          </InfoBanner>
        ) : (
          <InfoBanner>
            已选 <strong>{rows.length}</strong> 条：可删除 <strong style={{ color: '#248A5A' }}>{deletableRows.length}</strong> 条 · 不可删除{' '}
            <strong style={{ color: blockedRows.length > 0 ? '#C73A3A' : undefined }}>{blockedRows.length}</strong> 条
            {preCascadeParts.length > 0 ? `；其中 ${preCascadeParts.join('、')}，将随合作关系一并删除` : ''}。
            {deletableRows.length === 0 ? ' 全部不可删除，无法提交。' : ''}
          </InfoBanner>
        )}

        <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
              <thead>
                <tr>
                  {['服务提供方名称', '统一社会信用代码', outcome ? '结果' : '判定', '说明'].map((h) => (
                    <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const { ok, text } = rowResult(r);
                  return (
                    <tr key={r.relId} style={{ background: ok ? undefined : '#FFF7F7' }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--color-text-1)', whiteSpace: 'nowrap' }}>{r.providerName}</td>
                      <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)', color: '#475467', whiteSpace: 'nowrap' }}>{r.uscc || '—'}</td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                        <span style={{ color: ok ? '#248A5A' : '#C73A3A', fontWeight: 600 }}>{ok ? '✓' : '✕'}</span>
                      </td>
                      <td style={{ ...tdStyle, fontSize: 'var(--fs-12)', color: ok ? '#475467' : '#C73A3A' }}>{text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {outcome && outcome.deleted.length > 0 && (
          <div style={{ fontSize: 'var(--fs-12)', color: '#667085' }}>
            删除的合作关系不算「已停止合作」；对方的账号、成员登录、历史准入记录及与其他药厂的合作都不受影响。
          </div>
        )}
      </div>
    </Modal>
  );
}
