import { useEffect, useMemo, useRef } from 'react';
import type { Role } from '../types';
import type { ToastMessage } from '../components/Toast';
import { markPriceConfigStarted } from '../components/StartupGuide';
import { stableIdOfName } from '../data/productCatalog';
import { useProductNames } from '../hooks/useProductNames';
import { mountPriceTableV2 } from './price-table/controller';
import { toPriceProducts } from './price-table/productBinding';
import './price-table/priceTableV2.css';

interface Props {
  addToast: (msg: Omit<ToastMessage, 'id'>) => void;
  currentRole?: Role;
}

/**
 * 价目表配置页（完整复刻「统一价目表维护原型 · 强兜底方案A版」）
 * 保持与宿主 App.tsx 一致的导出签名，页面内自闭环、样式严格作用域隔离在 .pt-v2-root 内。
 * 适用品种取品种档案的统一口径（稳定 ID + 完整通用名（商品名）），不再使用页面自带的名称清单。
 */
export function PriceTableConfig(_props: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { catalog } = useProductNames();
  const products = useMemo(() => toPriceProducts(catalog), [catalog]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const instance = mountPriceTableV2(el, {
      products,
      // 旧版按名称保存的绑定：唯一命中才迁移成稳定 ID，歧义 / 未知保留原值待核对
      stableIdOfName: (name) => stableIdOfName(name, catalog),
      onConfigMutated: () => {
        markPriceConfigStarted();
      },
    });
    return () => {
      instance.destroy();
    };
  }, [products, catalog]);

  return (
    <div ref={rootRef} className="pt-v2-root">
      <div id="pt-v2-main" className="pt-v2-main" />

      {/* 规则编辑 / 地域编辑 / 试算弹窗 */}
      <dialog id="pt-v2-dialog" aria-labelledby="pt-v2-dialog-title">
        <form id="pt-v2-form" className="dlg-shell">
          <div className="dlg-head">
            <h2 id="pt-v2-dialog-title" />
            <button type="button" className="dlg-close" data-close="" aria-label="关闭">
              ×
            </button>
          </div>
          <div className="dlg-body" id="pt-v2-dialog-body" />
          <div className="dlg-foot">
            <button type="button" data-close="">
              取消
            </button>
            <button type="submit" className="primary" id="pt-v2-submit-btn">
              保存
            </button>
          </div>
        </form>
      </dialog>

      {/* 独立公式编辑器弹窗 */}
      <dialog id="pt-v2-fxDialog" className="wide" aria-labelledby="pt-v2-fx-title">
        <div className="dlg-shell">
          <div className="dlg-head">
            <div>
              <div className="inline" style={{ gap: 8 }}>
                <h2 id="pt-v2-fx-title">编辑公式</h2>
                <span className="tag solid" id="pt-v2-fx-target-tag">
                  对公金额
                </span>
              </div>
              <div className="dlg-sub" id="pt-v2-fx-sub" />
            </div>
            <button type="button" className="dlg-close" id="pt-v2-fxClose" aria-label="关闭">
              ×
            </button>
          </div>
          <div className="dlg-body" id="pt-v2-fx-body" />
          <div className="dlg-foot">
            <span className="foot-note" id="pt-v2-fxFootNote">
              公式完整且试算通过后可确认采用
            </span>
            <button type="button" id="pt-v2-fxCancel">
              取消
            </button>
            <button type="button" className="primary" id="pt-v2-fxConfirm">
              确定采用此公式
            </button>
          </div>
        </div>
      </dialog>

      <div className="notice" id="pt-v2-notice" role="status" />
    </div>
  );
}
