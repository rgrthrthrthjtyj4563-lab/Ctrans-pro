/**
 * 悬停看全部（品种授权清单用）：名称默认只显示前 4 个，其余折叠为「等 N 个」；
 * 鼠标移入时以锚定浮层（Portal，不被表格裁切）展示全部名称。
 */
import { useRef, useState, type CSSProperties } from 'react';
import { AnchoredPopover } from '../../components/AnchoredPopover';

const MAX_VISIBLE = 4;
const nowrap: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export function HoverNames({ label, names }: { label: string; names: string[] }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const foldable = names.length > MAX_VISIBLE;

  return (
    <>
      <div
        ref={anchorRef}
        style={{ ...nowrap, cursor: foldable ? 'pointer' : undefined }}
        title={foldable ? undefined : names.join('、')}
        onMouseEnter={() => { if (foldable) setOpen(true); }}
        onMouseLeave={() => setOpen(false)}
      >
        {foldable ? (
          <>
            {names.slice(0, MAX_VISIBLE).join('、')}
            <span style={{ color: 'var(--color-text-3)' }}> 等 {names.length} 个</span>
          </>
        ) : (
          names.join('、')
        )}
      </div>
      {open && foldable && (
        <AnchoredPopover anchorRef={anchorRef} onClose={() => setOpen(false)} maxHeight={360}>
          <div style={{ padding: '8px 12px', maxWidth: 420, fontSize: 'var(--fs-12)', lineHeight: 1.7, overflow: 'auto' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-1)', marginBottom: 2 }}>
              {label} · 共 {names.length} 个
            </div>
            <div style={{ color: 'var(--color-text-2)' }}>{names.join('、')}</div>
          </div>
        </AnchoredPopover>
      )}
    </>
  );
}
