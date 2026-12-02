import { providerDisplayText } from "../../utils/providerTerminology"
import { useMemo } from 'react';
import { FileClock } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState } from '../../components/EmptyState';
import type { ToastMessage } from '../../components/Toast';
import type { VendorAccessHistory } from '../../types';
import { useVendorAccess } from '../../context/VendorAccessContext';
import { mono } from './shared';

/**
 * 服务商侧 · 提交记录（2026-11-30 对齐《准入管理》4.8）
 * 页面只保留提交记录：本人全部任务的操作历史，倒序（时间 / 药厂 / 动作 / 操作方 / 备注）。
 * 已撤回任务不在「准入任务」列表展示，但其操作记录按文档口径保留在本流水页。
 * 工作组管理不在本次设计范围，不在本页呈现。
 */

interface Props {
  /** 纯只读流水页，当前无弹窗动作；保留签名兼容既有调用点 */
  addToast?: (msg: Omit<ToastMessage, 'id'>) => void;
}

interface HistoryRow extends VendorAccessHistory {
  pharmaName: string;
}

export function RecordsTab({ addToast: _addToast }: Props) {
  void _addToast;
  const { myTasks } = useVendorAccess();

  const rows = useMemo<HistoryRow[]>(() => {
    const all: HistoryRow[] = myTasks.flatMap((r) =>
      r.history.map((h) => ({ ...h, pharmaName: r.pharmaName })),
    );
    // 倒序（YYYY-MM-DD HH:mm 字典序即时间序）；同刻保持稳定顺序
    return all.sort((a, b) => b.time.localeCompare(a.time));
  }, [myTasks]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader
        title="提交记录"
        description="本人全部准入任务的操作历史（倒序）：发起、提交、审核结论与撤回等动作全留痕。"
        dataRange="本企业"
      />

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {rows.length === 0 ? (
          <EmptyState
            icon={FileClock}
            title="暂无提交记录"
            description="接受药厂准入任务并提交材料后，操作历史将在此留痕。"
          />
        ) : (
          <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
                <thead>
                  <tr>
                    {['时间', '药厂', '动作', '操作方', '备注'].map((h) => (
                      <th key={h} style={{ textAlign: 'left', padding: '10px 14px', fontSize: 'var(--fs-12)', fontWeight: 600, color: '#667085', background: '#F9FAFB', borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((h) => (
                    <tr key={`${h.id}-${h.time}`}>
                      <td style={{ padding: '10px 14px', fontSize: 'var(--fs-12)', fontFamily: mono, whiteSpace: 'nowrap', borderBottom: '1px solid #F3F4F6' }}>{h.time}</td>
                      <td style={{ padding: '10px 14px', fontSize: 'var(--fs-13)', fontWeight: 600, borderBottom: '1px solid #F3F4F6' }}>{h.pharmaName}</td>
                      <td style={{ padding: '10px 14px', fontSize: 'var(--fs-13)', borderBottom: '1px solid #F3F4F6', whiteSpace: 'nowrap' }}>{h.action}</td>
                      <td style={{ padding: '10px 14px', fontSize: 'var(--fs-13)', borderBottom: '1px solid #F3F4F6', whiteSpace: 'nowrap' }}>
                        {h.operator}
                        <span style={{ marginLeft: 6, fontSize: 'var(--fs-11)', color: '#98A2B3' }}>{providerDisplayText(h.role)}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: 'var(--fs-12)', color: 'var(--color-text-2)', borderBottom: '1px solid #F3F4F6' }}>{h.comment || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
