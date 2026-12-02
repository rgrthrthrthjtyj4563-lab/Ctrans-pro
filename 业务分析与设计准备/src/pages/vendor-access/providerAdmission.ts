import { useMemo } from 'react';
import type { AuthPrincipal } from '../../auth/authTypes';
import type { PageId, VendorAccessRecord } from '../../types';
import { useVendorAccess } from '../../context/VendorAccessContext';
import { relationshipsOfProvider } from '../../data/cooperationModel';
import { useCooperationRevision } from '../../hooks/useServingBizScope';

/**
 * 服务商「尚未建立合作」门禁判定（以合作关系为唯一业务总闸门）：
 *
 * 建号 ≠ 可用：账号只用来登录，须通过药厂准入审核或外部建联建立合作关系后才可开展业务。
 * - 已具备合作记录（含历史归档只读查阅）：允许进入工作台与业务页（暂停/终止态由工作空间横幅约束读写）；
 * - 准入进行中：尚无合作关系，但存在在途准入任务（待服务商提交 / 审核中 / 已驳回）；
 * - 未建立合作：既无合作关系，也无在途任务。
 */

/** 未准入时被拦截的服务商业务页；服务商准入、合作与授权（只读）与企业管理不受影响 */
export const ADMISSION_GATED_PAGES: ReadonlySet<PageId> = new Set<PageId>([
  'dashboard',
  'task-dispatch',
  'hospital-visits',
  'performance-team',
  'performance-settings',
  'biz-detail-export',
]);

/** 被拦截页面的展示名（拦截面板用；与左侧菜单一致） */
export const ADMISSION_GATED_PAGE_LABELS: Partial<Record<PageId, string>> = {
  'dashboard': '业务工作台',
  'task-dispatch': '任务执行',
  'hospital-visits': '医院拜访',
  'performance-team': '团队工作质量评价',
  'performance-settings': '绩效设置',
  'biz-detail-export': '业务明细导出',
};

/** 在途任务排序：待贵司处理（待提交 / 已驳回）在前，等待药厂审核在后 */
const INFLIGHT_ORDER: Record<string, number> = { 待服务商提交: 0, 已驳回: 1, 审核中: 2 };
const INFLIGHT_STATUSES = ['待服务商提交', '审核中', '已驳回'];

export type ProviderAdmissionPhase = 'admitted' | 'pending' | 'none';

export interface ProviderAdmissionState {
  phase: ProviderAdmissionPhase;
  /** 在途准入任务（按处理紧迫度排序） */
  inflight: VendorAccessRecord[];
  /** 已被药厂撤回的历史任务数（不在列表展示；仅用于提示「需由药厂重新发起」） */
  withdrawn: number;
}

export function providerAdmissionStateOf(providerTenantId: string, records: VendorAccessRecord[]): ProviderAdmissionState {
  const mine = records.filter((r) => r.providerTenantId === providerTenantId);
  const inflight = mine
    .filter((r) => INFLIGHT_STATUSES.includes(r.status))
    .slice()
    .sort((a, b) => (INFLIGHT_ORDER[a.status] ?? 9) - (INFLIGHT_ORDER[b.status] ?? 9));
  const admitted = relationshipsOfProvider(providerTenantId).length > 0;
  return {
    phase: admitted ? 'admitted' : inflight.length > 0 ? 'pending' : 'none',
    inflight,
    withdrawn: mine.filter((r) => r.status === '已撤回').length,
  };
}

export interface ProviderAdmissionView {
  /** 是否处于「未建立合作」：服务商会话且尚无合作关系（工作台常驻横幅据此显示） */
  blocked: boolean;
  /** 仅服务商会话有值 */
  state: ProviderAdmissionState | null;
  /** 当前页是否被拦截（未建立合作且属于业务页） */
  gated: boolean;
}

/**
 * 服务商会话的准入与合作门禁状态（实时）：准入通过自动建立合作关系后经合作数据修订号即时解除拦截。
 */
export function useProviderAdmission(principal: AuthPrincipal, currentPage: PageId): ProviderAdmissionView {
  const { records } = useVendorAccess();
  const coopRev = useCooperationRevision();
  const providerTenantId =
    principal.realm === 'TENANT' && principal.tenantKind === 'provider' ? principal.tenantId : null;
  return useMemo(() => {
    // 合作数据修订号进入依赖：准入通过或外部建联建立合作关系后立即刷新合作概况提醒
    void coopRev;
    const state = providerTenantId ? providerAdmissionStateOf(providerTenantId, records) : null;
    const blocked = Boolean(providerTenantId && state && state.phase !== 'admitted');
    // 2026-12-01 登录解耦与合作关系变化改版：服务商登录直接进入本企业工作台，
    // 药厂业务页统一由 PharmaScopedGuard 空态承接，不再由旧版全页门禁双重拦截
    return { blocked, state, gated: false };
  }, [providerTenantId, records, coopRev, currentPage]);
}

// ─── 跨页定位在途任务：工作台引导页的「提交材料 / 修改后重新提交」直达任务工作台 ──

const OPEN_TASK_KEY = 'va-open-task';

/** 跳转「准入任务」页并定位到指定任务（一次性意图，由准入任务页挂载时消费） */
export function openAccessTask(taskId: string, onNavigate: (page: PageId) => void): void {
  try {
    sessionStorage.setItem(OPEN_TASK_KEY, taskId);
  } catch {
    /* 存储不可用时退化为仅跳转列表页 */
  }
  onNavigate('vendor-access');
}

/** 准入任务页挂载时读取并清除待打开任务 id（无则返回 null） */
export function consumeOpenAccessTask(): string | null {
  try {
    const id = sessionStorage.getItem(OPEN_TASK_KEY);
    if (id) sessionStorage.removeItem(OPEN_TASK_KEY);
    return id;
  } catch {
    return null;
  }
}

const OPEN_CLAIM_KEY = 'va-open-claim';

/** 跳转「准入任务」页并直接弹出输码框（落地页「输入准入码」按钮：一步到位） */
export function openAccessClaim(onNavigate: (page: PageId) => void): void {
  try {
    sessionStorage.setItem(OPEN_CLAIM_KEY, '1');
  } catch {
    /* 存储不可用时退化为仅跳转列表页 */
  }
  onNavigate('vendor-access');
}

/** 准入任务页挂载时读取并清除「直接输码」意图 */
export function consumeOpenAccessClaim(): boolean {
  try {
    const flag = sessionStorage.getItem(OPEN_CLAIM_KEY);
    if (flag) sessionStorage.removeItem(OPEN_CLAIM_KEY);
    return Boolean(flag);
  } catch {
    return false;
  }
}
