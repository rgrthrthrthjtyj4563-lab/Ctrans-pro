/**
 * 品种名称统一显示（品种管理之外的页面共用）：把业务数据里的品种名称按
 * 「完整通用名（商品名）」显示；名称歧义或档案未收录时保留原文本。
 *
 * 用于 JSX 中直接替换 `{variety}` 这类名称字符串；值本身不变（保存、筛选、关联仍用原名称）。
 * 需要在字符串拼接里使用时，改用 hooks/useProductNames 的 of()。
 */
import { useProductNames } from '../hooks/useProductNames'

export function ProductText({ name, fallback = '' }: { name?: string | null; fallback?: string }) {
  const { of } = useProductNames()
  return <>{of(name) || fallback}</>
}

/** 多个品种名，逐个转显示名后用分隔符连接（去重、去空） */
export function ProductTextList({ names, separator = '、' }: { names?: readonly (string | null | undefined)[]; separator?: string }) {
  const { ofMany } = useProductNames()
  return <>{ofMany(names ?? []).join(separator)}</>
}
