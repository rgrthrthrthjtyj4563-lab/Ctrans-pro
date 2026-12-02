/**
 * 服务商侧「合作与授权」两页共用的行模型（纯函数，无 UI）：
 * 以药厂为行，把本服务商与各药厂的合作关系整理成「合作关系」页的一行，
 * 并给「品种授权」页提供每家药厂的授权清单与概况。
 */
import {
  activeAuthSummaryOfRelationship,
  authorizationsOfRelationship,
  businessAuthRuntimeStatus,
  latestRelationshipsOfProvider,
  tenantNameOf,
  type BusinessAuthorization as BusinessAuthRecord,
  type ProviderPharmaRelationship,
} from '../../data/cooperationModel';
import { getTenantRegistrySnapshot, tenantLoginAllowed } from '../../data/tenantRegistry';

export interface ProviderCoopRow {
  rel: ProviderPharmaRelationship;
  pharmaName: string;
  /** 药厂统一社会信用代码（租户登记未收录时为空串） */
  uscc: string;
  source: 'access' | 'manual';
  /** 有效品种授权数（去重后的品种个数） */
  varietyCount: number;
  /** 药厂租户系统服务是否正常（暂停时服务商侧仍只读展示，不提供任何操作） */
  pharmaActive: boolean;
}

function usccOfPharma(pharmaTenantId: string): string {
  return getTenantRegistrySnapshot().tenants.find((t) => t.enterpriseOrgId === pharmaTenantId)?.uscc ?? '';
}

/** 本服务商名下每家药厂的最新合作周期，一行一家（与药厂侧「合作关系」台账同口径） */
export function providerCoopRowsOf(providerTenantId: string): ProviderCoopRow[] {
  return latestRelationshipsOfProvider(providerTenantId).map((rel) => ({
    rel,
    pharmaName: tenantNameOf(rel.pharmaTenantId),
    uscc: usccOfPharma(rel.pharmaTenantId),
    source: rel.source ?? 'access',
    varietyCount: activeAuthSummaryOfRelationship(rel.id).varieties.length,
    pharmaActive: tenantLoginAllowed(rel.pharmaTenantId),
  }));
}

/** 清单只列未撤销、未失效的品种授权（与药厂侧品种授权页一致） */
export function varietyAuthsOf(relationshipId: string): BusinessAuthRecord[] {
  return authorizationsOfRelationship(relationshipId).filter((a) => {
    if (a.kind !== 'variety') return false;
    const runtime = businessAuthRuntimeStatus(a);
    return runtime === 'active' || runtime === 'pending';
  });
}

/** 品种行未指定区域时，回退该关系的区域授权（与下游任务 / 范围口径一致） */
export function fallbackRegionsOf(relationshipId: string): string[] {
  return authorizationsOfRelationship(relationshipId)
    .filter((x) => x.kind === 'region' && businessAuthRuntimeStatus(x) === 'active')
    .flatMap((x) => x.items);
}

export function regionsOfAuth(a: BusinessAuthRecord, fallback: string[]): string[] {
  return a.lineRegions && a.lineRegions.length > 0 ? a.lineRegions : fallback;
}

/** 一家药厂的授权概况：去重后的品种数与覆盖区域数（左栏一行展示） */
export function authStatsOf(relationshipId: string): { varietyCount: number; regionCount: number } {
  const fallback = fallbackRegionsOf(relationshipId);
  const auths = varietyAuthsOf(relationshipId);
  return {
    varietyCount: new Set(auths.flatMap((a) => a.items)).size,
    regionCount: new Set(auths.flatMap((a) => regionsOfAuth(a, fallback))).size,
  };
}
