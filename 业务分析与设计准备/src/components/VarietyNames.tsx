/**
 * 品种清单的统一展示（品种授权清单等列表单元格用）：
 * - 外显单行：「通用名 规格」，超过 maxVisible 个折叠为「等 N 个」；
 * - 鼠标移入：锚定浮层列出全部品种的「通用名 规格（批准文号）」。
 * 文字口径见 domain/varietyLine。
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnchoredPopover } from './AnchoredPopover';
import { useProductNames } from '../hooks/useProductNames';
import { varietyHoverOfName, varietyLineOfName } from '../domain/varietyLine';

interface Props {
  /** 业务数据里的品种名称 */
  names: readonly (string | null | undefined)[];
  /** 名称对应的品规档案 ID（如授权记录勾选的品规）；缺省 = 名称对应的全部品规 */
  specIdsOf?: (name: string) => string[] | undefined;
  /** 外显最多几个，其余折叠 */
  maxVisible?: number;
  style?: CSSProperties;
}

const nowrap: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export function VarietyNames({ names, specIdsOf, maxVisible = 4, style }: Props) {
  const { catalog } = useProductNames();
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const entries = useMemo(
    () =>
      [...new Set(names.map((n) => (n ?? '').trim()).filter(Boolean))].map((name) => {
        const specIds = specIdsOf?.(name);
        return { name, line: varietyLineOfName(name, catalog, specIds), hover: varietyHoverOfName(name, catalog, specIds) };
      }),
    [names, catalog, specIdsOf],
  );
  const labels = entries.map((e) => e.line);
  const foldable = labels.length > maxVisible;

  return (
    <>
      <div
        ref={anchorRef}
        style={{ ...nowrap, cursor: 'pointer', ...style }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        {foldable ? (
          <>
            {labels.slice(0, maxVisible).join('、')}
            <span style={{ color: 'var(--color-text-3)' }}> 等 {labels.length} 个</span>
          </>
        ) : (
          labels.join('、')
        )}
      </div>
      {open && entries.length > 0 && (
        <AnchoredPopover anchorRef={anchorRef} onClose={() => setOpen(false)} maxHeight={360}>
          <div style={{ padding: '8px 12px', maxWidth: 480, fontSize: 'var(--fs-12)', lineHeight: 1.8, overflow: 'auto' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-1)', marginBottom: 2 }}>共 {entries.length} 个品种</div>
            {entries.map((e) => (
              <div key={e.name} style={{ color: 'var(--color-text-2)' }}>{e.hover}</div>
            ))}
          </div>
        </AnchoredPopover>
      )}
    </>
  );
}
