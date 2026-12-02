// ===== 合同归档持久化（2026-11-26 合同管理与品种/价目解耦，自 ContractContext 抽出）=====
// 合同只做合作留档：localStorage 里仅保存归档记录 contracts。旧版同一存储键下还并存过
// aiJobs（合同 AI 价目整理任务），读取时忽略——存量归档原样保留，下一次写入即把旧任务
// 自然清掉；键名与版本号沿用，存量归档不做键迁移。
import type { ProviderContractRecord } from '../types';

export const CONTRACT_ARCHIVE_STORAGE_KEY = 'baiyee-provider-contract-v2';

/** 持久化形态：v3 = 补充合作关系删除演示合同（安康合众 / 嘉和盛世），v2 存量平滑补入 */
interface ContractArchivePersisted {
  v: 3;
  contracts: ProviderContractRecord[];
}

const DEMO_DELETE_CONTRACTS: ProviderContractRecord[] = [
  {
    id: 'PC-003',
    pharmaTenantId: 'org-pharma',
    providerTenantId: 'org-provider-ankang',
    archiveStatus: '已归档',
    contractFileName: '2026年度推广框架合作协议-安康合众.pdf',
    contractFileRef: 'mock://contract/pc-003',
    uploadedBy: '王敏',
    uploadedAt: '2026-10-12 09:40',
  },
  {
    id: 'PC-004',
    pharmaTenantId: 'org-pharma',
    providerTenantId: 'org-provider-jiahe',
    archiveStatus: '已归档',
    contractFileName: '2026年度市场学术推广协议-嘉和盛世.pdf',
    contractFileRef: 'mock://contract/pc-004',
    uploadedBy: '王敏',
    uploadedAt: '2026-10-18 16:15',
  },
];

export function persistContractArchives(contracts: ProviderContractRecord[]): void {
  try {
    window.localStorage.setItem(CONTRACT_ARCHIVE_STORAGE_KEY, JSON.stringify({ v: 3, contracts }));
  } catch {
    /* 忽略配额异常（原型数据量小） */
  }
}

/** 读取归档记录：无存储 / 版本不符 / 结构损坏返回 null（由调用方落演示种子） */
export function loadContractArchives(): ProviderContractRecord[] | null {
  try {
    const raw = window.localStorage.getItem(CONTRACT_ARCHIVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: number; contracts?: ProviderContractRecord[] };
    if (!Array.isArray(parsed.contracts)) return null;
    if (parsed.v === 3) return parsed.contracts;
    // 兼容迁移 v2 → v3：保留存量归档，增量补入删除场景演示合同
    if (parsed.v === 2) {
      const existingIds = new Set(parsed.contracts.map((c) => c.id));
      return [...parsed.contracts, ...DEMO_DELETE_CONTRACTS.filter((c) => !existingIds.has(c.id))];
    }
    return null;
  } catch {
    return null;
  }
}

// ─── 种子（百益制药视角：2 条已归档演示记录）──────────────────────────────────
// 待上传行由准入已准入记录派生（泰合 VA-008 / 康晟云服 VA-010 / 永泰汇通 VA-011，
// 见 VendorAccessContext v6 种子）；这里只落两条已归档记录。

export function seedContractArchives(): ProviderContractRecord[] {
  return [
    {
      id: 'PC-001',
      pharmaTenantId: 'org-pharma',
      providerTenantId: 'org-provider-east',
      vendorAccessRecordId: 'VA-009',
      archiveStatus: '已归档',
      contractFileName: '2026年度市场推广服务协议-东方恒业.pdf',
      contractFileRef: 'mock://contract/pc-001',
      uploadedBy: '王敏',
      uploadedAt: '2026-03-15 10:26',
    },
    {
      id: 'PC-002',
      pharmaTenantId: 'org-pharma',
      providerTenantId: 'org-provider-smart',
      vendorAccessRecordId: 'VA-003',
      archiveStatus: '已归档',
      contractFileName: '2026年市场综合服务协议.pdf',
      contractFileRef: 'mock://contract/pc-002',
      uploadedBy: '王敏',
      uploadedAt: '2026-09-21 11:42',
    },
    ...DEMO_DELETE_CONTRACTS,
  ];
}
