import { useState } from 'react';
import { ArrowLeft, FilePlus2, Pencil, Plus } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusTag } from '../../components/StatusTag';
import type { PharmaAccessTemplate } from '../../types';

/**
 * 模板编辑器 · 对象头部卡（药厂侧 · 准入模板配置）
 * 两层：眉行（返回 + 规则提示）→ 名称 / 状态 / 操作。
 * 宿主页已有 h1 与页签，这里不再叠第二个泛标题页头；模板名回到第一视觉层级，
 * 导航、身份与操作各归其层。
 */

export function TemplateEditorHeader({
  template,
  canEdit,
  description,
  onBack,
  onRename,
  onAddDefault,
  onAddItem,
}: {
  template: PharmaAccessTemplate;
  canEdit: boolean;
  /** 眉行右侧的规则提示 */
  description: string;
  onBack: () => void;
  onRename: (name: string) => void;
  onAddDefault: () => void;
  onAddItem: () => void;
}) {
  // 名称框 hover 露出铅笔；聚焦时显示主色边框（可改名）
  const [nameHovered, setNameHovered] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);
  const nameActive = nameHovered || nameFocused;

  return (
    <section
      aria-label="当前模板"
      style={{
        display: 'flex', flexDirection: 'column', gap: 6,
        padding: '8px 16px 10px', marginBottom: 18,
        background: '#fff', border: '1px solid var(--color-border)', borderRadius: 8,
      }}
    >
      {/* 眉行：返回导航（左）+ 规则提示（右）——最轻的一层 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: 0, border: 'none', background: 'none', cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 'var(--fs-12)', fontWeight: 500, lineHeight: 1.5,
            color: 'var(--color-text-2)',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--color-brand)')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--color-text-2)')}
        >
          <ArrowLeft size={13} />
          返回模板列表
        </button>
        <span style={{ fontSize: 'var(--fs-12)', lineHeight: 1.6, color: 'var(--color-text-2)' }}>{description}</span>
      </div>

      {/* 标题行：模板名（可改名）+ 状态 | 操作 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span
          style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
          onMouseEnter={() => setNameHovered(true)}
          onMouseLeave={() => setNameHovered(false)}
        >
          <input
            value={template.name}
            disabled={!canEdit}
            aria-label="模板名称"
            title={canEdit ? '点击修改模板名称' : undefined}
            onChange={(e) => onRename(e.target.value)}
            onFocus={() => setNameFocused(true)}
            onBlur={() => setNameFocused(false)}
            style={{
              fontSize: 'var(--fs-18)', fontWeight: 600, lineHeight: 1.4,
              color: 'var(--color-text-1)', fontFamily: 'inherit',
              width: `${Math.max(template.name.length, 6) + 1}em`, minWidth: 120, maxWidth: 420,
              padding: '2px 28px 2px 8px', marginLeft: -9,
              border: `1px solid ${nameFocused ? 'var(--color-brand)' : 'transparent'}`, borderRadius: 6,
              background: 'transparent', outline: 'none',
              textOverflow: 'ellipsis', transition: 'border-color 150ms ease',
            }}
          />
          {canEdit && (
            <Pencil
              size={13}
              aria-hidden
              style={{
                position: 'absolute', right: 8, pointerEvents: 'none',
                color: 'var(--color-text-3)',
                opacity: nameActive ? 1 : 0, transition: 'opacity 150ms ease',
              }}
            />
          )}
        </span>
        {template.enabled ? <StatusTag status="启用" /> : <StatusTag status="停用" />}
        {canEdit && (
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexShrink: 0 }}>
            <Button variant="outline" icon={<FilePlus2 size={14} />} onClick={onAddDefault}>
              添加默认模板项
            </Button>
            <Button variant="primary" icon={<Plus size={14} />} onClick={onAddItem}>
              新增项
            </Button>
          </span>
        )}
      </div>
    </section>
  );
}
