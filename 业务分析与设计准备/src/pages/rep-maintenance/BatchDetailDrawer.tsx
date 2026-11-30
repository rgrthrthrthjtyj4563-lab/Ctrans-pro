import { useState } from 'react';
import { Check, ClipboardList, Copy, QrCode, Smartphone, XCircle } from 'lucide-react';
import { DetailDrawer } from '../../components/DetailDrawer';
import { Button } from '../../components/Button';
import { StatusTag, Tag } from '../../components/StatusTag';
import { tdStyle, thStyle } from '../permUi';
import {
  formatDateTime,
  getBatchStatus,
  isBatchAvailable,
  maskPhone,
  type InviteBatch,
  type RepApplication,
} from './repMaintenanceData';

interface BatchDetailDrawerProps {
  batch: InviteBatch | null;
  applications: RepApplication[];
  onClose: () => void;
  onSimulateScan: (batch: InviteBatch) => void;
  onGoReview: (batchCode: string) => void;
  onRequestCloseBatch: (batch: InviteBatch) => void;
  onCopyCode: (code: string) => void;
}

export function BatchDetailDrawer({
  batch,
  applications,
  onClose,
  onSimulateScan,
  onGoReview,
  onRequestCloseBatch,
  onCopyCode,
}: BatchDetailDrawerProps) {
  const [copied, setCopied] = useState(false);

  if (!batch) return null;

  const status = getBatchStatus(batch);
  const available = isBatchAvailable(batch);
  const batchApps = applications.filter((a) => a.batchCode === batch.code);
  const pendingCount = batchApps.filter((a) => a.state === '待审核').length;

  function handleCopy() {
    if (!batch) return;
    onCopyCode(batch.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <DetailDrawer
      open={Boolean(batch)}
      title={batch.name}
      subtitle={`名单邀请 · 批次码 ${batch.code}`}
      width={620}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 8 }}>
          <div>
            {available && (
              <Button
                variant="ghost"
                size="sm"
                icon={<XCircle size={14} />}
                style={{ color: '#C73A3A' }}
                onClick={() => onRequestCloseBatch(batch)}
              >
                关闭本批邀请
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button
              variant="secondary"
              icon={<ClipboardList size={14} />}
              onClick={() => {
                onGoReview(batch.code);
                onClose();
              }}
            >
              查看本批申请{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </Button>
            <Button
              variant="primary"
              disabled={!available}
              icon={<Smartphone size={14} />}
              onClick={() => {
                onSimulateScan(batch);
                onClose();
              }}
            >
              模拟专员扫码
            </Button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* 邀请码凭证卡片 */}
        <div
          style={{
            border: '1px dashed var(--color-border-strong)',
            borderRadius: 10,
            background: '#F8FAFC',
            padding: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 8,
                background: available ? 'var(--color-brand-subtle)' : '#F3F4F6',
                color: available ? 'var(--color-brand)' : '#9CA3AF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <QrCode size={24} aria-hidden />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>本批共用邀请码</span>
                <Tag
                  label={status}
                  color={status === '邀请中' ? 'brand' : 'default'}
                />
              </div>
              <div
                className="font-mono-nums"
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  letterSpacing: 2,
                  color: 'var(--color-text-1)',
                  marginTop: 2,
                }}
              >
                {batch.code}
              </div>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            icon={copied ? <Check size={14} /> : <Copy size={14} />}
            onClick={handleCopy}
          >
            {copied ? '已复制' : '复制邀请码'}
          </Button>
        </div>

        {/* 批次基础信息 */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 12,
            padding: 12,
            borderRadius: 8,
            border: '1px solid var(--color-border)',
            fontSize: 'var(--fs-13)',
          }}
        >
          <div>
            <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>受邀人数</div>
            <div className="font-mono-nums" style={{ fontWeight: 600 }}>{batch.phones.length} 人</div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>有效期至</div>
            <div className="font-mono-nums" style={{ fontWeight: 500 }}>{formatDateTime(batch.expiresAt)}</div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>创建人</div>
            <div>{batch.createdBy}</div>
          </div>
        </div>

        {/* 受邀名单与进度对照 */}
        <div>
          <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', marginBottom: 8 }}>
            受邀名单进度（{batchApps.length}/{batch.phones.length} 已提交）
          </div>
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>受邀手机号</th>
                  <th style={thStyle}>专员姓名</th>
                  <th style={thStyle}>申请状态</th>
                </tr>
              </thead>
              <tbody>
                {batch.phones.map((phone) => {
                  const app = applications.find((a) => a.phone === phone);
                  return (
                    <tr key={phone}>
                      <td style={{ ...tdStyle, fontFamily: 'var(--font-mono)' }} className="font-mono-nums">
                        {maskPhone(phone)}
                      </td>
                      <td style={tdStyle}>{app ? app.name : <span style={{ color: '#9CA3AF' }}>尚未提交</span>}</td>
                      <td style={tdStyle}>
                        {app ? (
                          <StatusTag status={app.state} size="sm" />
                        ) : (
                          <Tag label="未申请" color="default" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DetailDrawer>
  );
}
