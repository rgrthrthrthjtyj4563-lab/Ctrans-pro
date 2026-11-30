import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { Tag } from '../../components/StatusTag';
import {
  DEMO_OTP_CODE,
  DEMO_OUTSIDE_PHONE,
  isBatchAvailable,
  maskPhone,
  type InviteBatch,
  type RepApplication,
} from './repMaintenanceData';

type PhoneScreenMode = 'entry' | 'form' | 'status' | 'space';

export interface MiniProgramLaunchTarget {
  batchCode?: string;
  applicationPhone?: string;
  openSpace?: boolean;
  seq: number;
}

interface MiniProgramSimulatorProps {
  open: boolean;
  providerName: string;
  batches: InviteBatch[];
  applications: RepApplication[];
  launchTarget: MiniProgramLaunchTarget | null;
  onClose: () => void;
  onSubmitApplication: (payload: {
    batchCode: string;
    phone: string;
    name: string;
  }) => { application: RepApplication; existed: boolean };
  onGoReviewBatch: (batchCode: string) => void;
}

export function MiniProgramSimulator({
  open,
  providerName,
  batches,
  applications,
  launchTarget,
  onClose,
  onSubmitApplication,
  onGoReviewBatch,
}: MiniProgramSimulatorProps) {
  const [mode, setMode] = useState<PhoneScreenMode>('entry');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [scannedBatchCode, setScannedBatchCode] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [verifiedForPhone, setVerifiedForPhone] = useState('');
  const [smsHint, setSmsHint] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [currentAppPhone, setCurrentAppPhone] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState('');
  const [error, setError] = useState('');

  const scannedBatch = scannedBatchCode ? batches.find((b) => b.code === scannedBatchCode) ?? null : null;
  const currentApp = currentAppPhone ? applications.find((a) => a.phone === currentAppPhone) ?? null : null;
  const activeBatches = batches.filter((b) => isBatchAvailable(b));

  /** 响应外部快捷唤起（如点击某批次「模拟专员扫码」或名册「打开空间」） */
  useEffect(() => {
    if (!open || !launchTarget) return;
    setError('');
    setNoticeText('');

    if (launchTarget.applicationPhone) {
      const hit = applications.find((a) => a.phone === launchTarget.applicationPhone);
      if (hit) {
        setScannedBatchCode(hit.batchCode);
        setCurrentAppPhone(hit.phone);
        setMode(launchTarget.openSpace && hit.state === '已通过' ? 'space' : 'status');
        return;
      }
    }

    if (launchTarget.batchCode) {
      const targetBatch = batches.find((b) => b.code === launchTarget.batchCode);
      if (targetBatch && isBatchAvailable(targetBatch)) {
        enterBatchForm(targetBatch);
        return;
      }
    }

    setMode('entry');
  }, [open, launchTarget?.seq]);

  function enterBatchForm(batch: InviteBatch) {
    setScannedBatchCode(batch.code);
    setCurrentAppPhone(null);
    setVerifiedForPhone('');
    setOtpInput('');
    setSmsHint('');
    setNameInput('');
    setError('');
    setNoticeText('');
    const nextUnapplied = batch.phones.find((p) => !applications.some((a) => a.phone === p));
    setPhoneInput(nextUnapplied ?? batch.phones[0] ?? '');
    setMode('form');
  }

  function handleVerifyInviteCode() {
    const code = inviteCodeInput.trim().toUpperCase();
    if (!code) {
      setError('请输入企业提供的批次邀请码。');
      return;
    }
    const target = batches.find((b) => b.code.toUpperCase() === code);
    if (!target || !isBatchAvailable(target)) {
      setError('邀请码无效或已结束，请核对后重试。');
      return;
    }
    enterBatchForm(target);
  }

  function validateCanApply(): boolean {
    if (!scannedBatch || !isBatchAvailable(scannedBatch)) {
      setError('本批邀请已关闭或过期，请联系企业管理员领取新的邀请。');
      return false;
    }
    const p = phoneInput.trim();
    if (!/^1\d{10}$/.test(p)) {
      setError('请输入有效的 11 位手机号。');
      return false;
    }
    if (!scannedBatch.phones.includes(p)) {
      setError('该手机号不在本批名单内，请核对号码或联系企业管理员。');
      return false;
    }
    return true;
  }

  function handleGetSmsCode() {
    setError('');
    setSmsHint('');
    if (!validateCanApply()) return;
    const p = phoneInput.trim();
    setVerifiedForPhone(p);
    setSmsHint(`演示短信验证码：${DEMO_OTP_CODE}`);
  }

  function handleSubmitForm() {
    setError('');
    if (!validateCanApply() || !scannedBatch) return;
    const p = phoneInput.trim();
    if (verifiedForPhone !== p || otpInput.trim() !== DEMO_OTP_CODE) {
      setError(`请先获取并输入当前手机号的演示验证码（${DEMO_OTP_CODE}）。`);
      return;
    }
    const repName = nameInput.trim();
    if (!repName) {
      setError('请填写服务专员姓名。');
      return;
    }
    const { application, existed } = onSubmitApplication({
      batchCode: scannedBatch.code,
      phone: p,
      name: repName,
    });
    setCurrentAppPhone(application.phone);
    setNoticeText(existed ? '检测到你已向该企业提交过申请，已为你返回已有申请进度。' : '');
    setMode('status');
  }

  function handleSwitchAnotherRep() {
    setError('');
    setNoticeText('');
    setCurrentAppPhone(null);
    setVerifiedForPhone('');
    setOtpInput('');
    setSmsHint('');
    setNameInput('');
    if (scannedBatch && isBatchAvailable(scannedBatch)) {
      enterBatchForm(scannedBatch);
    } else {
      setScannedBatchCode(null);
      setInviteCodeInput('');
      setMode('entry');
    }
  }

  if (!open) return null;

  const stepIndex =
    mode === 'space'
      ? 3
      : currentApp
        ? currentApp.state === '已通过'
          ? 3
          : 2
        : scannedBatch
          ? 1
          : 0;

  return (
    <aside
      aria-label="服务专员小程序演示端"
      style={{
        position: 'fixed',
        top: 64,
        right: 16,
        bottom: 16,
        width: 380,
        maxWidth: 'calc(100vw - 32px)',
        zIndex: 180,
        background: '#FFFFFF',
        border: '1px solid var(--color-border-strong)',
        borderRadius: 14,
        boxShadow: '0 18px 42px rgba(15, 23, 42, 0.18)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* 顶部标题栏 */}
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid var(--color-border)',
          background: '#F8FAFC',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Smartphone size={16} style={{ color: 'var(--color-brand)' }} aria-hidden />
          <div>
            <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)' }}>
              专员小程序 · 演示端
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-3)' }}>
              可与左侧企业后台联动操作
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收起小程序模拟端"
          aria-label="收起小程序模拟端"
          style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            border: 'none',
            background: 'transparent',
            color: '#6B7280',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={16} />
        </button>
      </div>

      {/* 四步迷你进度条 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          borderBottom: '1px solid var(--color-border)',
          background: '#FFFFFF',
          fontSize: '11px',
        }}
      >
        {['发邀请', '填资料', '等审核', '进空间'].map((label, idx) => {
          const active = idx === stepIndex;
          const done = idx < stepIndex;
          return (
            <div
              key={label}
              style={{
                padding: '7px 4px',
                textAlign: 'center',
                color: active ? 'var(--color-brand)' : done ? '#248A5A' : '#9CA3AF',
                fontWeight: active ? 600 : 500,
                background: active ? 'var(--color-brand-subtle)' : 'transparent',
                borderRight: idx < 3 ? '1px solid #F3F4F6' : 'none',
              }}
            >
              {idx + 1}. {label}
            </div>
          );
        })}
      </div>

      {/* 手机内容区 */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 16, background: '#F3F4F6' }}>
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            border: '1px solid #D1D5DB',
            overflow: 'hidden',
            minHeight: 420,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* 小程序顶栏 */}
          <div
            style={{
              padding: '10px 14px',
              background: '#F9FAFB',
              borderBottom: '1px solid #E5E7EB',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
            }}
          >
            <strong style={{ color: 'var(--color-text-1)' }}>药友料</strong>
            <span style={{ color: '#6B7280' }}>服务专员端</span>
          </div>

          <div style={{ padding: 16, flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {mode === 'entry' && (
              <>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 10,
                    background: 'var(--color-brand-subtle)',
                    color: 'var(--color-brand)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <QrCode size={22} aria-hidden />
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--color-text-1)' }}>
                    受邀加入企业
                  </h4>
                  <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', lineHeight: 1.5 }}>
                    扫描企业发来的批次邀请二维码，或直接输入邀请码。
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="mp-invite-code"
                    style={{ display: 'block', fontSize: 'var(--fs-12)', fontWeight: 600, marginBottom: 6 }}
                  >
                    邀请码
                  </label>
                  <input
                    id="mp-invite-code"
                    type="text"
                    maxLength={12}
                    value={inviteCodeInput}
                    onChange={(e) => {
                      setInviteCodeInput(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="例如：HD6103"
                    className="font-mono-nums"
                    style={{
                      width: '100%',
                      height: 36,
                      padding: '0 10px',
                      borderRadius: 6,
                      border: '1px solid var(--color-border-strong)',
                      fontSize: 'var(--fs-14)',
                      textTransform: 'uppercase',
                    }}
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    style={{
                      padding: '8px 10px',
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

                <Button variant="primary" style={{ width: '100%', justifyContent: 'center' }} onClick={handleVerifyInviteCode}>
                  验证邀请码
                </Button>

                {activeBatches.length > 0 && (
                  <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 12 }}>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: 8 }}>
                      快捷模拟扫码（当前有效批次）：
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {activeBatches.map((b) => (
                        <button
                          key={b.code}
                          type="button"
                          onClick={() => enterBatchForm(b)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            borderRadius: 6,
                            border: '1px solid var(--color-border)',
                            background: '#F9FAFB',
                            cursor: 'pointer',
                            textAlign: 'left',
                            fontSize: 'var(--fs-12)',
                          }}
                        >
                          <span>
                            <strong style={{ color: 'var(--color-text-1)' }}>{b.name}</strong>
                            <span className="font-mono-nums" style={{ color: '#6B7280', marginLeft: 6 }}>
                              {b.code}
                            </span>
                          </span>
                          <ArrowRight size={13} style={{ color: 'var(--color-brand)' }} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {mode === 'form' && scannedBatch && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Tag label="名单邀请" color="brand" />
                  <span className="font-mono-nums" style={{ fontSize: '12px', color: '#6B7280' }}>
                    码：{scannedBatch.code}
                  </span>
                </div>

                <div>
                  <h4 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--color-text-1)' }}>
                    申请加入企业
                  </h4>
                  <div style={{ fontSize: 'var(--fs-13)', fontWeight: 600, color: 'var(--color-text-1)', marginTop: 4 }}>
                    {providerName}
                  </div>
                  <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)' }}>
                    批次：{scannedBatch.name}
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <label htmlFor="mp-phone" style={{ fontSize: 'var(--fs-12)', fontWeight: 600 }}>
                      手机号
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneInput(DEMO_OUTSIDE_PHONE);
                        setVerifiedForPhone('');
                        setOtpInput('');
                        setSmsHint('');
                        setError('');
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#C77A16',
                        fontSize: '11px',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      填入名单外号码测试拦截
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      id="mp-phone"
                      type="tel"
                      maxLength={11}
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        setVerifiedForPhone('');
                        setOtpInput('');
                        setSmsHint('');
                        if (error) setError('');
                      }}
                      className="font-mono-nums"
                      placeholder="11 位手机号"
                      style={{
                        flex: 1,
                        height: 34,
                        padding: '0 10px',
                        borderRadius: 6,
                        border: '1px solid var(--color-border-strong)',
                        fontSize: 'var(--fs-13)',
                      }}
                    />
                    <Button variant="outline" size="sm" onClick={handleGetSmsCode}>
                      获取验证码
                    </Button>
                  </div>
                  {smsHint && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                      <span style={{ fontSize: '12px', color: '#248A5A' }}>{smsHint}</span>
                      <button
                        type="button"
                        onClick={() => setOtpInput(DEMO_OTP_CODE)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--color-brand)',
                          fontSize: '12px',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        一键填入
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="mp-otp" style={{ display: 'block', fontSize: 'var(--fs-12)', fontWeight: 600, marginBottom: 4 }}>
                    短信验证码
                  </label>
                  <input
                    id="mp-otp"
                    type="text"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => {
                      setOtpInput(e.target.value);
                      if (error) setError('');
                    }}
                    className="font-mono-nums"
                    placeholder="输入 6 位演示验证码"
                    style={{
                      width: '100%',
                      height: 34,
                      padding: '0 10px',
                      borderRadius: 6,
                      border: '1px solid var(--color-border-strong)',
                      fontSize: 'var(--fs-13)',
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="mp-name" style={{ display: 'block', fontSize: 'var(--fs-12)', fontWeight: 600, marginBottom: 4 }}>
                    服务专员姓名
                  </label>
                  <input
                    id="mp-name"
                    type="text"
                    maxLength={30}
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="例如：张敏 / 李明"
                    style={{
                      width: '100%',
                      height: 34,
                      padding: '0 10px',
                      borderRadius: 6,
                      border: '1px solid var(--color-border-strong)',
                      fontSize: 'var(--fs-13)',
                    }}
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: '#FEECEC',
                      color: '#C73A3A',
                      fontSize: 'var(--fs-12)',
                      lineHeight: 1.5,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 6,
                    }}
                  >
                    <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{error}</span>
                  </div>
                )}

                <Button variant="primary" style={{ width: '100%', justifyContent: 'center' }} onClick={handleSubmitForm}>
                  提交加入申请
                </Button>
              </>
            )}

            {mode === 'status' && currentApp && (
              <>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background:
                      currentApp.state === '已通过'
                        ? '#E6F5ED'
                        : currentApp.state === '已驳回'
                          ? '#FEECEC'
                          : '#FEF3E2',
                    color:
                      currentApp.state === '已通过'
                        ? '#248A5A'
                        : currentApp.state === '已驳回'
                          ? '#C73A3A'
                          : '#C77A16',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {currentApp.state === '已通过' ? (
                    <CheckCircle2 size={24} />
                  ) : currentApp.state === '已驳回' ? (
                    <XCircle size={24} />
                  ) : (
                    <Clock size={24} />
                  )}
                </div>

                <div>
                  <h4 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--color-text-1)' }}>
                    {currentApp.state === '已通过'
                      ? '申请已通过'
                      : currentApp.state === '已驳回'
                        ? '申请已驳回'
                        : '等待企业审核'}
                  </h4>
                  <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginTop: 4 }}>
                    {providerName} · {currentApp.name}（<span className="font-mono-nums">{maskPhone(currentApp.phone)}</span>）
                  </div>
                </div>

                {noticeText && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: '#EBF2FE',
                      color: '#2F6BCE',
                      fontSize: 'var(--fs-12)',
                      lineHeight: 1.5,
                    }}
                  >
                    {noticeText}
                  </div>
                )}

                {currentApp.state === '待审核' && (
                  <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 12 }}>
                    <p style={{ margin: '0 0 12px', fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', lineHeight: 1.6 }}>
                      加入申请已送达企业管理员。审核通过后，此处将自动开放企业空间入口（当前暂不可进入）。
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onGoReviewBatch(currentApp.batchCode)}
                    >
                      定位到后台「申请审核」
                    </Button>
                  </div>
                )}

                {currentApp.state === '已驳回' && (
                  <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 12 }}>
                    <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, color: '#C73A3A', marginBottom: 6 }}>
                      驳回原因（企业管理员填写）
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: '#FEECEC',
                        color: '#7F1D1D',
                        fontSize: 'var(--fs-13)',
                        lineHeight: 1.5,
                      }}
                    >
                      {currentApp.rejectReason || '未填写具体原因'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: 10 }}>
                      未通过审核，暂不开放企业空间入口。
                    </div>
                  </div>
                )}

                {currentApp.state === '已通过' && (
                  <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 12 }}>
                    <p style={{ margin: '0 0 12px', fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', lineHeight: 1.6 }}>
                      你已正式加入「{providerName}」代表名册，现可进入企业空间开展业务。
                    </p>
                    <Button
                      variant="primary"
                      style={{ width: '100%', justifyContent: 'center' }}
                      iconAfter={<ArrowRight size={14} />}
                      onClick={() => setMode('space')}
                    >
                      进入企业空间
                    </Button>
                  </div>
                )}
              </>
            )}

            {mode === 'space' && currentApp && currentApp.state === '已通过' && (
              <>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--color-brand-subtle)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-12)', fontWeight: 600, color: 'var(--color-brand)' }}>
                      <Building2 size={14} />
                      企业工作台
                    </span>
                    <Tag label="空间已开通" color="success" />
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text-1)' }}>{providerName}</div>
                  <div style={{ fontSize: 'var(--fs-12)', color: 'var(--color-text-3)', marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <UserCheck size={13} />
                    <span>
                      {currentApp.name} · <span className="font-mono-nums">{maskPhone(currentApp.phone)}</span>
                    </span>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {['我的任务', '医院拜访', '学术会议', '企业公告'].map((item) => (
                    <div
                      key={item}
                      style={{
                        padding: '12px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--color-border)',
                        background: '#F9FAFB',
                        fontSize: 'var(--fs-12)',
                        fontWeight: 500,
                        color: 'var(--color-text-1)',
                        textAlign: 'center',
                      }}
                    >
                      {item}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* 底部快捷切换 */}
          {mode !== 'entry' && (
            <div
              style={{
                padding: '10px 14px',
                borderTop: '1px solid #E5E7EB',
                background: '#F9FAFB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={handleSwitchAnotherRep}>
                模拟另一位专员
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setScannedBatchCode(null);
                  setCurrentAppPhone(null);
                  setInviteCodeInput('');
                  setError('');
                  setMode('entry');
                }}
              >
                输入其他邀请码
              </Button>
            </div>
          )}
        </div>
        <div style={{ textAlign: 'center', fontSize: '11px', color: '#9CA3AF', marginTop: 8 }}>
          扫码、短信验证码与企业空间均为本地演示模拟
        </div>
      </div>
    </aside>
  );
}
