import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { ToastMessage } from '../../components/Toast';

export type AddToast = (msg: Omit<ToastMessage, 'id'>) => void;

// 打开中的弹窗栈：Esc 只关最上层一个（详情之上再开编辑时，逐个关闭不连锁）
const modalStack: symbol[] = [];

interface VmModalProps {
  title: ReactNode;
  /** 标题右侧徽标（如价目配置状态），与标题同一行 */
  badges?: ReactNode;
  /** 弹窗最大宽度（px）：详情 / 编辑 720，表格导入 860 */
  width?: number;
  onClose: () => void;
  /** 之上叠了统一确认弹窗时置 true，把 Esc 让给确认框 */
  escDisabled?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

/** 品种管理内的居中弹窗壳：标题行支持徽标，遮罩点击与 Esc 关闭 */
export function VmModal({ title, badges, width = 720, onClose, escDisabled = false, footer, children }: VmModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const stackKeyRef = useRef<symbol | null>(null);
  if (stackKeyRef.current === null) stackKeyRef.current = Symbol('vm-modal');
  const stackKey = stackKeyRef.current;

  useEffect(() => {
    modalStack.push(stackKey);
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      const index = modalStack.lastIndexOf(stackKey);
      if (index >= 0) modalStack.splice(index, 1);
    };
  }, [stackKey]);

  useEffect(() => {
    if (escDisabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStack[modalStack.length - 1] !== stackKey) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [escDisabled, onClose, stackKey]);

  return <div className="vm-overlay" role="presentation">
    <div className="vm-overlay-mask" onClick={onClose} />
    <div ref={panelRef} className="vm-modal" style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <div className="vm-modal-header">
        <div className="vm-modal-title-wrap">
          <h2 className="vm-modal-title" id={titleId}>{title}</h2>
          {badges}
        </div>
        <button type="button" className="vm-icon-btn" aria-label="关闭弹窗" onClick={onClose}><X size={18} aria-hidden /></button>
      </div>
      <div className="vm-modal-body">{children}</div>
      {footer && <div className="vm-modal-footer">{footer}</div>}
    </div>
  </div>;
}
