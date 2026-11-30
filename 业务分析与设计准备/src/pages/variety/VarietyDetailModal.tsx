import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { CheckCircle2, Download, Eye, FileText, PencilLine, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Tag } from '../../components/StatusTag';
import type { Variety } from '../../types';
import { VmModal } from './varietyParts';

export interface VarietyAttachment { id: string; name: string; type: string; size: string; uploader: string; uploadedAt: string; }

type DetailTab = 'basic' | 'attachments';

interface Props {
  variety: Variety;
  canWrite: boolean;
  attachments: VarietyAttachment[];
  onAddAttachment: (file: File) => void;
  onDeleteAttachment: (attachmentId: string) => void;
  onEdit: () => void;
  onGoToPriceConfig: () => void;
  onClose: () => void;
}

export function varietyDisplayName(variety: Variety) { return [variety.genericName, variety.spec, variety.package].filter(Boolean).join(' '); }

/** 品种详情弹窗：基础识别信息 / 资料附件两个页签，保留「去配置价目」引导 */
export function VarietyDetailModal({ variety, canWrite, attachments, onAddAttachment, onDeleteAttachment, onEdit, onGoToPriceConfig, onClose }: Props) {
  const [tab, setTab] = useState<DetailTab>('basic');
  const [guideDismissed, setGuideDismissed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const configured = Boolean(variety.activePriceBookId);
  // 尚未配置价目的品种给出引导，可「稍后处理」在本次查看内收起
  const showGuide = !configured && !guideDismissed;

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onAddAttachment(file);
    event.target.value = '';
  }
  const openFilePicker = () => fileInputRef.current?.click();

  return <VmModal
    title={varietyDisplayName(variety)}
    badges={<Tag color={configured ? 'success' : 'warning'} label={configured ? '价目已配置' : '价目未配置'} />}
    onClose={onClose}
    footer={<>
      <Button variant="outline" onClick={onClose}>关闭</Button>
      {canWrite && <Button variant="primary" icon={<PencilLine size={15} />} onClick={onEdit}>编辑品种</Button>}
    </>}
  >
    <input ref={fileInputRef} onChange={selectFile} type="file" style={{ display: 'none' }} />
    <div className="vm-tabs" role="tablist" aria-label="品种详情">
      <DetailTabButton active={tab === 'basic'} onClick={() => setTab('basic')}>基础识别信息</DetailTabButton>
      <DetailTabButton active={tab === 'attachments'} onClick={() => setTab('attachments')}>资料附件</DetailTabButton>
    </div>

    {tab === 'basic' ? <div role="tabpanel" aria-label="基础识别信息">
      {showGuide && <section className="vm-guide">
        <div className="vm-guide-icon"><CheckCircle2 size={19} /></div>
        <div style={{ flex: 1 }}>
          <div className="vm-guide-title">该品种尚未配置价目</div>
          <p className="vm-guide-desc">可前往价目表配置，为该品种补充服务价目。</p>
          <div className="vm-guide-actions">
            <Button variant="primary" size="sm" onClick={onGoToPriceConfig}>去配置价目</Button>
            <Button variant="ghost" size="sm" style={{ color: '#277351' }} onClick={() => setGuideDismissed(true)}>稍后处理</Button>
          </div>
        </div>
      </section>}
      <section>
        <h3 className="vm-detail-title">基础识别信息</h3>
        <DetailGrid values={[
          ['通用名', variety.genericName], ['商品名', variety.tradeName], ['批准文号', variety.approvalNo],
          ['剂型', variety.dosageForm], ['规格', variety.spec], ['包装', variety.package],
          ['药品上市许可持有人', variety.holder], ['生产企业', variety.manufacturer],
        ]} />
        <div className="vm-detail-divider" />
        <h3 className="vm-detail-title">补充信息</h3>
        <DetailGrid values={[['适用科室', variety.applicableDept], ['有效期 / 停用说明', variety.validUntil]]} />
      </section>
    </div> : <div role="tabpanel" aria-label="资料附件">
      <section>
        <div className="vm-attach-head">
          <div>
            <h3 className="vm-detail-title" style={{ marginBottom: 4 }}>资料附件</h3>
            <p>上传与该品种相关的说明书、批准证明文件或其他资料，仅对当前品种生效。</p>
          </div>
          {canWrite && <Button variant="primary" size="sm" icon={<Upload size={14} />} onClick={openFilePicker}>上传资料</Button>}
        </div>
        {attachments.length === 0
          ? <EmptyState title="暂未上传品种资料" description="说明书、批准证明文件等资料会保存在当前品种档案内。" action={canWrite ? { label: '上传资料', onClick: openFilePicker } : undefined} />
          : <div className="vm-attach-scroll"><table className="vm-attach-table" aria-label="资料附件列表">
            <thead><tr>{['文件名称', '资料类型', '文件大小', '上传人', '上传时间', '操作'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{attachments.map((attachment) => <tr key={attachment.id}>
              <td><span className="vm-attach-name"><FileText size={16} aria-hidden />{attachment.name}</span></td>
              <td>{attachment.type}</td>
              <td>{attachment.size}</td>
              <td>{attachment.uploader}</td>
              <td>{attachment.uploadedAt}</td>
              <td><div className="vm-attach-actions">
                <button type="button" title="预览" aria-label={`预览 ${attachment.name}`} className="vm-attach-btn"><Eye size={15} /></button>
                <button type="button" title="下载" aria-label={`下载 ${attachment.name}`} className="vm-attach-btn"><Download size={15} /></button>
                {canWrite && <button type="button" title="删除" aria-label={`删除 ${attachment.name}`} className="vm-attach-btn vm-attach-btn-danger" onClick={() => onDeleteAttachment(attachment.id)}><Trash2 size={15} /></button>}
              </div></td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </div>}
  </VmModal>;
}

function DetailTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" role="tab" aria-selected={active} className={`vm-tab${active ? ' vm-tab-active' : ''}`} onClick={onClick}>{children}</button>;
}

function DetailGrid({ values }: { values: Array<[string, string]> }) {
  return <div className="vm-detail-grid">{values.map(([label, value]) => <div key={label}>
    <div className="vm-detail-label">{label}</div>
    <div className="vm-detail-value">{value || '—'}</div>
  </div>)}</div>;
}
