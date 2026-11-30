/**
 * 代表维护管理（服务商侧 · 演示原型自闭环数据模型与工具函数）
 */

export type BatchStatus = '邀请中' | '已关闭' | '已过期';
export type ApplicationState = '待审核' | '已通过' | '已驳回';

export interface InviteBatch {
  code: string;
  name: string;
  phones: string[];
  createdAt: number;
  expiresAt: number;
  closed: boolean;
  createdBy: string;
}

export interface RepApplication {
  id: string;
  phone: string;
  name: string;
  batchCode: string;
  state: ApplicationState;
  submittedAt: number;
  reviewedAt?: number;
  rejectReason?: string;
}

export const DEMO_INVITE_PHONES = ['13900000001', '13900000002', '13900000003'];
export const DEMO_OUTSIDE_PHONE = '13800009999';
export const DEMO_OTP_CODE = '123456';

export const DURATION_OPTIONS = [
  { value: 72, label: '3 天（72 小时）' },
  { value: 24, label: '24 小时' },
  { value: 2, label: '2 小时' },
] as const;

export function isBatchAvailable(batch: InviteBatch | null | undefined, now = Date.now()): boolean {
  return Boolean(batch && !batch.closed && now < batch.expiresAt);
}

export function getBatchStatus(batch: InviteBatch, now = Date.now()): BatchStatus {
  if (batch.closed) return '已关闭';
  if (now >= batch.expiresAt) return '已过期';
  return '邀请中';
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return phone;
  return `${phone.slice(0, 3)} **** ${phone.slice(-4)}`;
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export interface ParsedPhoneResult {
  validPhones: string[];
  invalidPhones: string[];
  duplicateCount: number;
}

/** 解析批量粘贴的手机号：按换行、空格、中英文逗号/分号拆分，校验 11 位格式并去重 */
export function parsePhonesInput(raw: string): ParsedPhoneResult {
  const tokens = raw
    .trim()
    .split(/[\s,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const validPhones: string[] = [];
  const invalidPhones: string[] = [];
  let duplicateCount = 0;

  for (const token of tokens) {
    if (!/^1\d{10}$/.test(token)) {
      invalidPhones.push(token);
      continue;
    }
    if (seen.has(token)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(token);
    validPhones.push(token);
  }

  return { validPhones, invalidPhones, duplicateCount };
}

/** 生成初始演示数据（预置历史批次与已在册代表，确保一级页面默认有数据可看且不与演示名单冲突） */
export function createSeedState(operatorName: string): {
  batches: InviteBatch[];
  applications: RepApplication[];
} {
  const now = Date.now();
  const hour = 3600 * 1000;
  const day = 24 * hour;

  const batches: InviteBatch[] = [
    {
      code: 'HD6102',
      name: '华东区十二月培训',
      phones: ['13900000011', '13900000012'],
      createdAt: now - 6 * hour,
      expiresAt: now + 66 * hour,
      closed: false,
      createdBy: operatorName,
    },
    {
      code: 'HD6101',
      name: '华东区十一月培训',
      phones: ['13900000021', '13900000022', '13900000023'],
      createdAt: now - 18 * day,
      expiresAt: now - 15 * day,
      closed: true,
      createdBy: operatorName,
    },
  ];

  const applications: RepApplication[] = [
    {
      id: 'app-seed-1',
      phone: '13900000021',
      name: '陈明远',
      batchCode: 'HD6101',
      state: '已通过',
      submittedAt: now - 17 * day,
      reviewedAt: now - 17 * day + 2 * hour,
    },
    {
      id: 'app-seed-2',
      phone: '13900000022',
      name: '周晓琳',
      batchCode: 'HD6101',
      state: '已通过',
      submittedAt: now - 16 * day,
      reviewedAt: now - 16 * day + hour,
    },
  ];

  return { batches, applications };
}
