/**
 * 服务商侧「服务提供方准入 › 准入模板」页签（只读）：
 * 列出药厂发给本企业的准入任务所采用的材料模板（任务创建时点的版本，同药厂同版本合并一行）。
 * 模板由药厂维护，服务商按模板提交材料，本页不提供任何维护动作。
 */
import { useMemo } from 'react';
import { Inbox } from 'lucide-react';
import { EmptyState } from '../../components/EmptyState';
import type { VendorAccessRecord } from '../../types';
import { tdStyle, thStyle } from '../permUi';
import { mono } from './shared';

interface TemplateRow {
  key: string;
  pharmaName: string;
  templateName: string;
  version: string;
  itemCount: number;
  requiredCount: number;
  /** 采用该模板版本的任务数 */
  taskCount: number;
}

export function ProviderTemplatesTab({ tasks }: { tasks: VendorAccessRecord[] }) {
  const rows = useMemo<TemplateRow[]>(() => {
    const byKey = new Map<string, TemplateRow>();
    for (const t of tasks) {
      const version = t.templateVersion || '—';
      const key = `${t.pharmaTenantId}:${t.requirementSnapshot.templateName}:${version}`;
      const hit = byKey.get(key);
      if (hit) {
        hit.taskCount += 1;
        continue;
      }
      byKey.set(key, {
        key,
        pharmaName: t.pharmaName,
        templateName: t.requirementSnapshot.templateName,
        version,
        itemCount: t.requirementSnapshot.items.length,
        requiredCount: t.requirementSnapshot.items.filter((i) => i.required).length,
        taskCount: 1,
      });
    }
    return [...byKey.values()];
  }, [tasks]);

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
      <div style={{ background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
        {rows.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="暂无准入模板"
            description="收到药厂发起的准入任务后，该任务要求提交的材料模板会显示在这里；模板由药厂维护，本企业按模板提交材料。"
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
              <thead>
                <tr>
                  {['药厂', '材料模板', '版本', '材料项数', '其中必交', '关联任务'].map((h) => (
                    <th key={h} style={{ ...thStyle, whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td style={{ ...tdStyle, fontWeight: 600, color: 'var(--color-text-1)' }}>{r.pharmaName}</td>
                    <td style={tdStyle}>{r.templateName}</td>
                    <td style={{ ...tdStyle, fontFamily: mono, fontSize: 'var(--fs-12)' }}>{r.version}</td>
                    <td style={{ ...tdStyle, fontFamily: mono }}>{r.itemCount}</td>
                    <td style={{ ...tdStyle, fontFamily: mono }}>{r.requiredCount}</td>
                    <td style={{ ...tdStyle, fontFamily: mono }}>{r.taskCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div style={{ marginTop: 10, fontSize: 'var(--fs-12)', color: '#667085', lineHeight: 1.7 }}>
        材料模板由药厂在「服务提供方准入 › 准入模板」维护；任务创建时固化模板版本，在途任务不受模板后续调整影响。
      </div>
    </div>
  );
}
