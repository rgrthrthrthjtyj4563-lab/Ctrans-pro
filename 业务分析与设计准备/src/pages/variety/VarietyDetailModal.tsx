import { PencilLine } from 'lucide-react';
import { Button } from '../../components/Button';
import type { Variety } from '../../types';
import { VmModal } from './varietyParts';

interface Props {
  variety: Variety;
  canWrite: boolean;
  onEdit: () => void;
  onClose: () => void;
}

export function varietyDisplayName(variety: Variety) { return [variety.genericName, variety.spec, variety.package].filter(Boolean).join(' '); }

/** 品种详情弹窗：基础信息同页展示 */
export function VarietyDetailModal({ variety, canWrite, onEdit, onClose }: Props) {
  return <VmModal
    title={varietyDisplayName(variety)}
    onClose={onClose}
    footer={<>
      <Button variant="outline" onClick={onClose}>关闭</Button>
      {canWrite && <Button variant="primary" icon={<PencilLine size={15} />} onClick={onEdit}>编辑品种</Button>}
    </>}
  >
    <section>
      <h3 className="vm-detail-title">基础信息</h3>
      <DetailGrid values={[
        ['通用名', variety.genericName], ['商品名', variety.tradeName], ['批准文号', variety.approvalNo],
        ['剂型', variety.dosageForm], ['规格', variety.spec], ['包装', variety.package],
        ['药品上市许可持有人', variety.holder], ['生产企业', variety.manufacturer],
      ]} />
    </section>
  </VmModal>;
}

function DetailGrid({ values }: { values: Array<[string, string]> }) {
  return <div className="vm-detail-grid">{values.map(([label, value]) => <div key={label}>
    <div className="vm-detail-label">{label}</div>
    <div className="vm-detail-value">{value || '—'}</div>
  </div>)}</div>;
}
