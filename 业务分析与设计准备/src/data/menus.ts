/**
 * 菜单事实源（多租户权限架构重构版）。
 *
 * 三棵工作空间菜单树（软件服务方 / 药厂 / 服务商）互不串台：菜单项以 workspace 标注
 * 归属工作空间；软件服务方菜单不出现在药厂/服务商后台，反之亦然。可见性判定为
 *   workspace 命中当前身份权限域 ∧ 角色功能权限（pagePerms 含该页 view）
 * 不再依赖旧「三类视角」或角色名兼容逻辑（App 统一计算）。
 * 例外（2026-12-01 服务商菜单统一规范）：服务商工作空间的菜单按身份固定——所有能登录的
 * 服务商账号看到同一套菜单，角色只决定页面内的操作权限；规则落在 App.tsx。
 */
import {
  Building2,
  LayoutDashboard,
  Sparkles,
  ClipboardList,
  FileText,
  Award,
  Users,
  UserCheck,
  Database,
  Table2,
  Shield,
  Folder,
  BarChart3,
  MessageSquare,
  Blocks,
  Handshake,
  type LucideIcon,
} from 'lucide-react';
import type { MenuItem } from '../types';

/** 菜单项归属工作空间：软件服务方/药厂/服务商/全共享 */
export type MenuWorkspace = 'platform' | 'pharma' | 'provider' | 'any';

export const MENU_ICONS: Record<string, LucideIcon> = {
  'building-2': Building2,
  'layout-dashboard': LayoutDashboard,
  sparkles: Sparkles,
  'clipboard-list': ClipboardList,
  'file-text': FileText,
  award: Award,
  users: Users,
  'user-check': UserCheck,
  database: Database,
  'table-2': Table2,
  shield: Shield,
  folder: Folder,
  'bar-chart-3': BarChart3,
  'message-square': MessageSquare,
  blocks: Blocks,
  handshake: Handshake,
};

/** 菜单种子项（扩展 workspace：驱动三工作空间过滤） */
export type MenuSeedItem = MenuItem & { workspace: MenuWorkspace };

const STAMP = '2026-09-15 10:00';
const ACTOR = '贝医系统管理员';

function item(
  partial: Omit<MenuSeedItem, 'updatedAt' | 'updatedBy' | 'enabled'> & { enabled?: boolean },
): MenuSeedItem {
  return {
    enabled: true,
    updatedAt: STAMP,
    updatedBy: ACTOR,
    ...partial,
  };
}

const SEED_MENU_ITEMS: MenuSeedItem[] = [
  // ── 系统管理后台（固定四项：租户管理 / 租户套餐管理 / 菜单管理 / 系统审计日志）
  // 2026-09-18 系统工作台移除（暂无实际意义）；同批新增租户套餐管理（移植 RuoYi 套餐模型）
  item({ id: 'menu-tenant-management', name: '租户管理', type: 'page', parentId: null, pageId: 'tenant-management', section: '', iconKey: 'building-2', sort: 1, workspace: 'platform' }),
  item({ id: 'menu-tenant-package', name: '租户套餐管理', type: 'page', parentId: null, pageId: 'tenant-package', section: '', iconKey: 'award', sort: 2, workspace: 'platform' }),
  item({ id: 'menu-menus-sys', name: '菜单管理', type: 'page', parentId: null, pageId: 'menus', section: '', iconKey: 'shield', sort: 3, workspace: 'platform' }),
  item({ id: 'menu-platform-audit', name: '系统审计日志', type: 'page', parentId: null, pageId: 'platform-audit', section: '', iconKey: 'file-text', sort: 4, workspace: 'platform' }),

  // ── 药厂 / 服务商共享：业务工作台 ──────────────────────────────────────────
  // 业务工作台分属两个租户工作空间（软件服务方侧已无工作台首页，两树互不串台）
  item({ id: 'menu-dashboard', name: '业务工作台', type: 'page', parentId: null, pageId: 'dashboard', section: '', iconKey: 'layout-dashboard', sort: 1, badge: 8, workspace: 'pharma' }),
  item({ id: 'menu-p-dashboard', name: '业务工作台', type: 'page', parentId: null, pageId: 'dashboard', section: '', iconKey: 'layout-dashboard', sort: 1, workspace: 'provider' }),

  // ── 药厂业务管理 ───────────────────────────────────────────────────────────
  item({ id: 'group-biz', name: '业务管理', type: 'group', parentId: null, section: '', iconKey: 'clipboard-list', sort: 2, workspace: 'pharma' }),
  item({ id: 'menu-budget-plan', name: '预算计划', type: 'page', parentId: 'group-biz', pageId: 'budget-plan', sort: 1, workspace: 'pharma' }),
  item({ id: 'menu-task-dispatch', name: '任务执行', type: 'page', parentId: 'group-biz', pageId: 'task-dispatch', sort: 2, workspace: 'pharma' }),
  // 医院拜访（hospital-visits）药厂侧入口已移除（2026-10-30）：拜访数据统一走「业务数据管理」的拜访管理审核工作台；
  // 服务商工作空间的「医院拜访」归入其「业务数据管理」目录（填报与初审视角）
  // 结算明细（settlement）独立页已移除（2026-11-06）：与「任务执行」内结算流程重复；发起/确认/统计统一走任务执行
  item({ id: 'menu-biz-detail-export', name: '业务明细导出', type: 'page', parentId: 'group-biz', pageId: 'biz-detail-export', sort: 5, workspace: 'pharma' }),
  item({ id: 'menu-talk-script-variety', name: '话术管理', type: 'page', parentId: 'group-biz', pageId: 'talk-script-variety', sort: 6, workspace: 'pharma' }),
  item({ id: 'menu-baiyee-ai', name: 'baiyee-AI', type: 'page', parentId: 'group-biz', pageId: 'baiyee-ai', sort: 7, workspace: 'pharma' }),

  // ── 药厂：业务数据管理（拜访管理审核工作台，2026-10-30 自独立设计稿移植）────
  item({ id: 'group-visit-data', name: '业务数据管理', type: 'group', parentId: null, section: '', iconKey: 'table-2', sort: 3, workspace: 'pharma' }),
  item({ id: 'menu-visit-audit-hospital', name: '医院拜访管理', type: 'page', parentId: 'group-visit-data', pageId: 'visit-audit-hospital', sort: 1, workspace: 'pharma' }),
  item({ id: 'menu-visit-audit-commercial', name: '商业拜访管理', type: 'page', parentId: 'group-visit-data', pageId: 'visit-audit-commercial', sort: 2, workspace: 'pharma' }),
  item({ id: 'menu-visit-audit-pharmacy', name: '药房拜访管理', type: 'page', parentId: 'group-visit-data', pageId: 'visit-audit-pharmacy', sort: 3, workspace: 'pharma' }),

  // ── 药厂：合作与授权 ───────────────────────────────────────────────────────
  // 2026-10-20 还原两页版：「服务商准入」（准入任务/审核）与「合作关系」（台账/导入）分列。
  item({ id: 'group-coop', name: '合作与授权', type: 'group', parentId: null, section: '', iconKey: 'handshake', sort: 4, workspace: 'pharma' }),
  item({ id: 'menu-vendor-access', name: '服务提供方准入', type: 'page', parentId: 'group-coop', pageId: 'vendor-access', sort: 1, workspace: 'pharma' }),
  item({ id: 'menu-pharma-cooperation', name: '合作关系', type: 'page', parentId: 'group-coop', pageId: 'pharma-cooperation', sort: 2, workspace: 'pharma' }),
  item({ id: 'menu-variety-auth', name: '品种授权', type: 'page', parentId: 'group-coop', pageId: 'variety-auth', sort: 3, workspace: 'pharma' }),
  item({ id: 'menu-rep-filing', name: '服务人员备案', type: 'page', parentId: 'group-coop', pageId: 'rep-filing', sort: 4, workspace: 'pharma' }),
  item({ id: 'menu-contract-management', name: '合同管理', type: 'page', parentId: 'group-coop', pageId: 'contract-management', sort: 5, workspace: 'pharma' }),

  // ── 药厂：基础数据 ─────────────────────────────────────────────────────────
  item({ id: 'group-basedata', name: '基础数据', type: 'group', parentId: null, section: '', iconKey: 'database', sort: 5, workspace: 'pharma' }),
  item({ id: 'menu-varieties', name: '品种管理', type: 'page', parentId: 'group-basedata', pageId: 'varieties', sort: 1, workspace: 'pharma' }),
  item({ id: 'menu-doctors', name: '医生主数据', type: 'page', parentId: 'group-basedata', pageId: 'doctors', sort: 2, workspace: 'pharma' }),
  // 问卷配置（2026-11-09）：问卷库主数据，被价目「适用问卷」与任务「调查问卷服务项目」引用；放在价目表配置之前，先有内容再定价
  item({ id: 'menu-questionnaire-config', name: '问卷配置', type: 'page', parentId: 'group-basedata', pageId: 'questionnaire-config', sort: 3, workspace: 'pharma' }),
  item({ id: 'menu-price-config', name: '价目表配置', type: 'page', parentId: 'group-basedata', pageId: 'price-config', sort: 4, workspace: 'pharma' }),
  item({ id: 'menu-execution-chain', name: '执行链路配置', type: 'page', parentId: 'group-basedata', pageId: 'execution-chain', sort: 5, workspace: 'pharma' }),
  item({ id: 'menu-business-switch', name: '药厂配置开关', type: 'page', parentId: 'group-basedata', pageId: 'business-switch', sort: 6, workspace: 'pharma' }),

  // ── 药厂：扩展能力 ─────────────────────────────────────────────────────────
  item({ id: 'menu-scenario-center', name: '业务搭建中心', type: 'page', parentId: null, pageId: 'scenario-center', section: '', iconKey: 'blocks', sort: 6, workspace: 'pharma' }),

  // ── 服务商工作空间（2026-12-01 统一规范：所有能登录的服务商账号菜单一致，
  //    差异只在页面内的操作权限；目录名与药厂侧同名页对齐）──────────────────
  item({ id: 'menu-p-task', name: '任务执行', type: 'page', parentId: null, pageId: 'task-dispatch', section: '', iconKey: 'clipboard-list', sort: 2, workspace: 'provider' }),
  item({ id: 'menu-p-biz-export', name: '业务明细导出', type: 'page', parentId: null, pageId: 'biz-detail-export', section: '', iconKey: 'file-text', sort: 3, workspace: 'provider' }),

  item({ id: 'group-provider-data', name: '业务数据管理', type: 'group', parentId: null, section: '', iconKey: 'table-2', sort: 4, workspace: 'provider' }),
  // 服务商工作空间保留「医院拜访」菜单（填报与初审视角）；药厂侧入口已移除（2026-10-30）
  item({ id: 'menu-p-visits', name: '医院拜访', type: 'page', parentId: 'group-provider-data', pageId: 'hospital-visits', sort: 1, workspace: 'provider' }),

  // 服务商「合作与授权」与药厂同名同序：服务提供方准入（提交材料）/ 合作关系（只读）/ 品种授权（只读）。
  // 两张只读页用服务商专用 pageId（药厂侧同名页在 RESOURCE_PAGES 限定为药厂专属，冻结区不改）；
  // 服务商工作空间菜单按身份固定、不按角色裁剪，可见性规则见 App.tsx。
  item({ id: 'group-provider-coop', name: '合作与授权', type: 'group', parentId: null, section: '', iconKey: 'handshake', sort: 5, workspace: 'provider' }),
  item({ id: 'menu-p-vendor-access', name: '服务提供方准入', type: 'page', parentId: 'group-provider-coop', pageId: 'vendor-access', sort: 1, workspace: 'provider' }),
  item({ id: 'menu-p-cooperation', name: '合作关系', type: 'page', parentId: 'group-provider-coop', pageId: 'provider-cooperation', sort: 2, workspace: 'provider' }),
  item({ id: 'menu-p-variety-auth', name: '品种授权', type: 'page', parentId: 'group-provider-coop', pageId: 'provider-variety-auth', sort: 3, workspace: 'provider' }),

  item({ id: 'menu-rep-maintenance', name: '代表维护管理', type: 'page', parentId: null, pageId: 'rep-maintenance', section: '', iconKey: 'user-check', sort: 6, workspace: 'provider' }),

  // ── 企业管理（药厂 + 服务商共有；2026-11 起工作组管理菜单彻底下线，
  //    服务商组织统一走「组织架构」多级部门树） ─────────────────────────────
  item({ id: 'group-enterprise', name: '企业管理', type: 'group', parentId: null, section: '', iconKey: 'users', sort: 7, workspace: 'any' }),
  item({ id: 'menu-org-structure', name: '组织架构', type: 'page', parentId: 'group-enterprise', pageId: 'org-structure', sort: 1, workspace: 'any' }),
  item({ id: 'menu-user-manage', name: '用户管理', type: 'page', parentId: 'group-enterprise', pageId: 'user-manage', sort: 2, workspace: 'any' }),
  item({ id: 'menu-roles', name: '角色与数据范围', type: 'page', parentId: 'group-enterprise', pageId: 'roles', sort: 4, workspace: 'any' }),
  item({ id: 'menu-audit-log', name: '企业审计日志', type: 'page', parentId: 'group-enterprise', pageId: 'audit-log', sort: 5, workspace: 'any' }),

  // ── 服务商：绩效（一级菜单）─────────────────────────────────────────────
  item({ id: 'menu-performance-team', name: '团队工作质量评价', type: 'page', parentId: null, pageId: 'performance-team', section: '', iconKey: 'award', sort: 8, workspace: 'provider' }),
  item({ id: 'menu-performance-settings', name: '绩效设置', type: 'page', parentId: null, pageId: 'performance-settings', section: '', iconKey: 'bar-chart-3', sort: 9, workspace: 'provider' }),
];

export function seedMenuItems(): MenuSeedItem[] {
  return SEED_MENU_ITEMS.map((m) => ({ ...m }));
}

/** MenuItem 列表（供 MenuManage 等按 MenuItem 形状消费的旧接口） */
export function seedMenuItemsAsMenuItems(): MenuItem[] {
  return SEED_MENU_ITEMS.map((m) => {
    const { workspace: _workspace, ...rest } = m;
    return rest;
  });
}

/** 按当前身份工作空间过滤：软件服务方只见 platform/any；药厂只见 pharma/any；服务商只见 provider/any */
export function workspaceOfPrincipal(realm: 'PLATFORM' | 'TENANT', tenantKind: 'pharma' | 'provider' | null): MenuWorkspace[] {
  if (realm === 'PLATFORM') return ['platform', 'any'];
  return [tenantKind ?? 'any', 'any'];
}

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  disabled?: boolean;
  children?: { id: string; label: string; badge?: number; disabled?: boolean }[];
}

function toNavItem(item: MenuItem, all: MenuItem[]): NavItem {
  const icon = MENU_ICONS[item.iconKey ?? ''] ?? Folder;
  if (item.type === 'page') {
    return {
      id: item.pageId ?? item.id,
      label: item.name,
      icon,
      badge: item.badge,
      disabled: item.displayDisabled || undefined,
    };
  }
  const children = all
    .filter((c) => c.parentId === item.id)
    .slice()
    .sort((a, b) => a.sort - b.sort)
    .map((c) => ({
      id: c.pageId ?? c.id,
      label: c.name,
      badge: c.badge,
      disabled: c.displayDisabled || undefined,
    }));
  return {
    id: item.id,
    label: item.name,
    icon,
    disabled: item.displayDisabled || undefined,
    children,
  };
}

export function buildNavGroups(items: MenuItem[]): { label?: string; items: NavItem[] }[] {
  const tops = items
    .filter((i) => i.parentId === null)
    .slice()
    .sort((a, b) => a.sort - b.sort);

  const groups: { label?: string; items: NavItem[] }[] = [];
  let current: { label?: string; items: NavItem[] } | null = null;

  for (const top of tops) {
    const section = top.section ?? '';
    if (!current || (current.label ?? '') !== section) {
      current = section ? { label: section, items: [] } : { items: [] };
      groups.push(current);
    }
    current.items.push(toNavItem(top, items));
  }
  return groups;
}

// 保留 BarChart3/MessageSquare 的导入以免被 tree-shake 判定为未使用图标注册缺口（扩展位）
void BarChart3;
void MessageSquare;
