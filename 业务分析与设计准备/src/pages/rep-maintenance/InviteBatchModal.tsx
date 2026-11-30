import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, QrCode, Smartphone, Sparkles } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import {
  DEMO_INVITE_PHONES,
  DURATION_OPTIONS,
  formatDateTime,
  parsePhonesInput,
  type InviteBatch,
} from './repMaintenanceData';

interface InviteBatchModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: { name: string; phones: string[]; durationHours: number }) => InviteBatch;
  onSimulateScan: (batch: InviteBatch) => void;
  onCopyCode: (code: string) => void;
}

export function InviteBatchModal({
  open,
  onClose,
  onCreate,
  onSimulateScan,
  onCopyCode,
}: InviteBatchModalProps) {
  const [name, setName] = useState('');
  const [phonesRaw, setPhonesRaw] = useState('');
  const [durationHours, setDurationHours] = useState<number>(72);
  const [error, setError] = useState('');
  const [createdBatch, setCreatedBatch] = useState<InviteBatch | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setPhonesRaw('');
      setDurationHours(72);
      setError('');
      setCreatedBatch(null);
      setCopied(false);
    }
  }, [open]);

  const parsed = useMemo(() => parsePhonesInput(phonesRaw), [phonesRaw]);

  function handleFillDemo() {
    if (!name.trim()) {
      setName('华东区新专员培训');
    }
    setPhonesRaw(DEMO_INVITE_PHONES.join('\n'));
    setError('');
  }

  function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请填写批次名称。');
      return;
    }
    if (parsed.invalidPhones.length > 0) {
      setError(`存在 ${parsed.invalidPhones.length} 个格式无效的手机号（如 ${parsed.invalidPhones[0]}），请修正为 11 位大陆手机号。`);
      return;
    }
    if (parsed.validPhones.length === 0) {
      setError('请至少输入 1 个有效的 11 位受邀手机号。');
      return;
    }

    const batch = onCreate({
      name: trimmedName,
      phones: parsed.validPhones,
      durationHours,
    });
    setCreatedBatch(batch);
    setError('');
  }

  function handleCopy() {
    if (!createdBatch) return;
    onCopyCode(createdBatch.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={createdBatch ? '批次邀请已生成' : '邀请代表（名单邀请）'}
      titleNote={
        createdBatch
          ? '已为整批名单生成共用邀请码，可复制发给专员或直接模拟扫码演示'
          : '当前仅支持名单邀请，整批人员共用一个邀请码，仅名单内手机号可申请加入'
      }
      width={540}
      footer={
        createdBatch ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <Button variant="secondary" onClick={onClose}>
              完成并返回
            </Button>
            <Button
              variant="primary"
              icon={<Smartphone size={14} />}
              onClick={() => {
                onSimulateScan(createdBatch);
                onClose();
              }}
            >
              模拟专员扫码
            </Button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSubmit}>
              生成批次邀请
            </Button>
          </div>
        )
      }
    >
      {createdBatch ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              border: '1px dashed var(--color-border-strong)',
              borderRadius: 10,
              background: '#F8FAFC',
              padding: 18,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 10,
                  background: 'var(--color-brand-subtle)',
                  color: 'var(--color-brand)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <QrCode size={28} aria-hidden />
              </div>
              <div>
                <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>本批共用邀请码</div>
                <div
                  className="font-mono-nums"
                  style={{
                    fontSize: 24,
                    fontWeight: 700,
                    letterSpacing: 2,
                    color: 'var(--color-text-1)',
                    lineHeight: 1.3,
                  }}
                >
                  {createdBatch.code}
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

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 10,
              padding: 12,
              borderRadius: 8,
              background: '#FFFFFF',
              border: '1px solid var(--color-border)',
              fontSize: 'var(--fs-13)',
            }}
          >
            <div>
              <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>批次名称</div>
              <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{createdBatch.name}</div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>受邀名单</div>
              <div className="font-mono-nums" style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>
                {createdBatch.phones.length} 人
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginBottom: 4 }}>有效截止</div>
              <div className="font-mono-nums" style={{ fontWeight: 500, color: 'var(--color-text-1)' }}>
                {formatDateTime(createdBatch.expiresAt)}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', lineHeight: 1.6 }}>
            专员在小程序扫码或输入邀请码 <span className="font-mono-nums" style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{createdBatch.code}</span> 后，使用名单内手机号验证并提交资料，即可在「申请审核」中批量通过。
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label
              htmlFor="rep-batch-name"
              style={{ display: 'block', fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', marginBottom: 6 }}
            >
              批次名称 <span style={{ color: '#C73A3A' }}>*</span>
            </label>
            <input
              id="rep-batch-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="例如：华东区新专员培训"
              style={{
                width: '100%',
                height: 36,
                padding: '0 10px',
                borderRadius: 6,
                border: '1px solid var(--color-border-strong)',
                fontSize: 'var(--fs-13)',
                color: 'var(--color-text-1)',
              }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <label
                htmlFor="rep-batch-phones"
                style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)' }}
              >
                受邀手机号 <span style={{ color: '#C73A3A' }}>*</span>
                <span style={{ fontWeight: 400, color: 'var(--color-text-3)', marginLeft: 6, fontSize: 'var(--fs-12)' }}>
                  每行一个，支持整列粘贴，自动校验并去重
                </span>
              </label>
              <Button variant="ghost" size="sm" icon={<Sparkles size={13} />} onClick={handleFillDemo}>
                填入演示名单
              </Button>
            </div>
            <textarea
              id="rep-batch-phones"
              rows={4}
              value={phonesRaw}
              onChange={(e) => {
                setPhonesRaw(e.target.value);
                if (error) setError('');
              }}
              placeholder={'13900000001\n13900000002\n13900000003'}
              className="font-mono-nums"
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 6,
                border: '1px solid var(--color-border-strong)',
                fontSize: 'var(--fs-13)',
                lineHeight: 1.6,
                color: 'var(--color-text-1)',
                resize: 'vertical',
              }}
            />
            {phonesRaw.trim().length > 0 && (
              <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 'var(--fs-12)', flexWrap: 'wrap' }}>
                <span style={{ color: '#248A5A' }}>有效号码：{parsed.validPhones.length} 个</span>
                {parsed.duplicateCount > 0 && (
                  <span style={{ color: '#667085' }}>已自动去重：{parsed.duplicateCount} 个</span>
                )}
                {parsed.invalidPhones.length > 0 && (
                  <span style={{ color: '#C73A3A' }}>
                    格式有误：{parsed.invalidPhones.length} 个（{parsed.invalidPhones.slice(0, 2).join('、')}）
                  </span>
                )}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="rep-batch-duration"
              style={{ display: 'block', fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', marginBottom: 6 }}
            >
              邀请有效期 <span style={{ color: '#C73A3A' }}>*</span>
            </label>
            <select
              id="rep-batch-duration"
              value={durationHours}
              onChange={(e) => setDurationHours(Number(e.target.value))}
              style={{
                width: '100%',
                height: 36,
                padding: '0 10px',
                borderRadius: 6,
                border: '1px solid var(--color-border-strong)',
                fontSize: 'var(--fs-13)',
                background: '#FFFFFF',
                color: 'var(--color-text-1)',
              }}
            >
              {DURATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: '8px 12px',
                borderRadius: 6,
                background: '#FEECEC',
                color: '#C73A3A',
                fontSize: 'var(--fs-12)',
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
