import { Ban } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import type { ToastMessage } from '../components/Toast';
import type { NavigateFn, Role } from '../types';
import { usePermission } from '../context/PermissionContext';
import { MyTasksTab } from './vendor-access/ApplicationTab';

/**
 * 服务提供方准入 · 服务商侧页面壳（2026-09-21 药厂发起制；2026-12-01 对齐药厂侧板块结构）
 * 服务商工作空间的 vendor-access 入口：与药厂侧「合作与授权 › 服务提供方准入」同结构
 * （准入任务 / 准入模板两页签），区别只在服务商负责输入准入码、提交材料；
 * 药厂工作空间的同名入口由 App 路由分发给药厂侧任务页（PharmaAccessTasks）。
 * 服务商侧不提供药厂搜索、药厂浏览或自主发起入口（药厂是唯一发起方）。
 */

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  currentRole?: Role;
  /** 跨页跳转（保留签名兼容既有调用点） */
  navigate?: NavigateFn;
}

export function VendorAccessManage({ addToast, currentRole, navigate }: Props) {
  void currentRole;
  void navigate;
  const { principal, can, previewReadOnly } = usePermission();

  // 药厂会话误入本壳（旧链接/菜单缓存）时 EmptyState 指回药厂侧任务页
  if (principal.realm === 'TENANT' && principal.tenantKind === 'pharma') {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <EmptyState
          icon={Ban}
          title="请从药厂工作空间进入"
          description="药厂侧的准入任务与审核在「合作与授权 › 服务提供方准入」，请切换到药厂工作空间操作。"
        />
      </div>
    );
  }

  // 服务商工作空间菜单按身份固定：能进本页即可查看；只有具备「提交准入材料」权限的角色可输码与提交
  const readOnly = !can('vendor-access', 'submit') || previewReadOnly;
  return <MyTasksTab addToast={addToast} readOnly={readOnly} />;
}
