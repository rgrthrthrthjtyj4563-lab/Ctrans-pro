/**
 * 品种授权的「授权品种」多选下拉（只服务品种授权页的新建 / 编辑弹窗）。
 * 一行 = 一个品种的一个规格：复选框 + 主行「通用名 规格」+ 副行批准文号（小灰字），
 * 每行可以单独勾选；搜索覆盖名称、规格、包装、批准文号。
 * 面板定位与键盘行为沿用 MultiSelect 的做法：Portal、与触发器等宽、Tab 关闭并离开、
 * Escape 只关下拉（不冒泡到外层弹窗）。
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { AnchoredPopover } from '../../components/AnchoredPopover';
import '../../components/MultiSelect.css';
import './VarietyPicker.css';
import type { VarietyPickerOption } from './varietyPickerModel';

interface Props {
  /** 无障碍名称（字段名） */
  label: string;
  options: VarietyPickerOption[];
  /** 已勾选的行（选项 id） */
  value: string[];
  onChange: (nextIds: string[]) => void;
  placeholder?: string;
  /** 触发器内最多展示的已选标签数，其余折叠为「+N」 */
  maxChips?: number;
}

/** 比较用归一：去空白、忽略大小写 */
const textKey = (value: unknown): string => String(value ?? '').replace(/\s+/g, '').toLowerCase();

function PickerRow({ option, checked, onToggle }: { option: VarietyPickerOption; checked: boolean; onToggle: () => void }) {
  const noteId = useId();
  return (
    <div className={`va-row${checked ? ' is-selected' : ''}`}>
      <label className={`va-choice${option.disabled ? ' is-disabled' : ''}`}>
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          disabled={option.disabled}
          aria-describedby={option.note ? noteId : undefined}
        />
        <span className="ms-option-label">
          {option.label}
          {option.approvalNo && <span className="va-sub">{option.approvalNo}</span>}
          {option.note && <span id={noteId} className="va-sub">{option.note}</span>}
        </span>
      </label>
    </div>
  );
}

export function VarietyPicker({ label, options, value, onChange, placeholder = '请选择品种', maxChips = 6 }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(
    () => value.map((id) => options.find((o) => o.id === id)).filter((o): o is VarietyPickerOption => Boolean(o)),
    [options, value],
  );
  const keyword = textKey(query.trim());
  // 搜索：名称 / 批准文号 / 规格 / 包装
  const visible = keyword
    ? options.filter((o) => [o.label, o.approvalNo, ...o.keywords].some((text) => textKey(text).includes(keyword)))
    : options;
  const hiddenCount = selected.length - maxChips;

  function toggleOpen() {
    if (open) {
      setOpen(false);
    } else {
      setQuery('');
      setOpen(true);
    }
  }

  function close() {
    // 焦点在面板里（键盘选择中）时关回触发器；点击外部关闭则不动焦点
    const focusWasInPanel = Boolean(panelRef.current?.contains(document.activeElement));
    setOpen(false);
    if (focusWasInPanel) toggleRef.current?.focus();
  }

  function toggle(option: VarietyPickerOption) {
    if (option.disabled) return;
    onChange(value.includes(option.id) ? value.filter((id) => id !== option.id) : [...value, option.id]);
  }

  function clearAll() {
    onChange([]);
    // 页脚随已选清空而移除：先把焦点挪到首个可勾选项（无匹配项则落搜索框），避免焦点掉回 body
    panelRef.current?.querySelector<HTMLElement>('.va-choice input:not(:disabled), .ms-search input')?.focus();
  }

  // 打开时聚焦搜索框（上下键即可继续选择）
  useLayoutEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [open]);

  function onPanelKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Tab') {
      // 不阻止默认：焦点先回到触发器，浏览器再沿 Tab 顺序前进
      setOpen(false);
      toggleRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const checks = Array.from(panelRef.current?.querySelectorAll<HTMLInputElement>('.va-choice input:not(:disabled)') ?? []);
    if (checks.length === 0) return;
    const index = checks.findIndex((c) => c === document.activeElement);
    const inSearch = (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'checkbox';
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? (inSearch ? 0 : index + 1) : inSearch ? checks.length - 1 : index - 1;
    checks[Math.min(checks.length - 1, Math.max(0, next))]?.focus();
  }

  return (
    <>
      <div
        ref={rootRef}
        className={`ms-field va-field${open ? ' is-open' : ''}`}
        onClick={toggleOpen}
      >
        {selected.length === 0 && <span className="ms-placeholder">{placeholder}</span>}
        {selected.slice(0, maxChips).map((o) => (
          <span key={o.id} className="ms-chip">
            <span className="ms-chip-label" title={o.label}>{o.label}</span>
            <button
              type="button"
              className="ms-chip-remove"
              aria-label={`移除「${o.label}」`}
              onClick={(e) => {
                e.stopPropagation();
                // 标签连同 × 一起移除会让焦点掉回 body：先挪到下一个标签的 ×（没有则回展开按钮）
                const removes = Array.from(e.currentTarget.closest('.ms-field')?.querySelectorAll<HTMLButtonElement>('.ms-chip-remove') ?? []);
                (removes[removes.indexOf(e.currentTarget) + 1] ?? toggleRef.current)?.focus();
                onChange(value.filter((id) => id !== o.id));
              }}
            >
              <X size={12} aria-hidden />
            </button>
          </span>
        ))}
        {hiddenCount > 0 && <span className="ms-more">+{hiddenCount}</span>}

        <button
          ref={toggleRef}
          type="button"
          className="ms-toggle"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={(e) => {
            e.stopPropagation();
            toggleOpen();
          }}
        >
          <ChevronDown size={15} className="ms-toggle-chevron" aria-hidden />
        </button>
      </div>

      {open && (
        <AnchoredPopover
          anchorRef={rootRef}
          onClose={close}
          onKeyDown={onPanelKeyDown}
          panelRef={panelRef}
          matchWidth
          maxHeight={360}
        >
          <div className="ms-search">
            <Search size={14} className="ms-search-icon" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索品种、规格、包装或批准文号"
              aria-label={`搜索${label}`}
              data-autofocus=""
            />
          </div>

          <div id={listId} className="ms-list" role="group" aria-label={label}>
            {visible.length === 0 ? (
              <div className="ms-empty">没有匹配的品种</div>
            ) : (
              visible.map((o) => (
                <PickerRow
                  key={o.id}
                  option={o}
                  checked={!o.disabled && value.includes(o.id)}
                  onToggle={() => toggle(o)}
                />
              ))
            )}
          </div>

          {value.length > 0 && (
            <div className="ms-footer">
              <span>已选 {value.length} 项</span>
              <button type="button" className="ms-clear" onClick={clearAll}>
                清空
              </button>
            </div>
          )}
        </AnchoredPopover>
      )}
    </>
  );
}
