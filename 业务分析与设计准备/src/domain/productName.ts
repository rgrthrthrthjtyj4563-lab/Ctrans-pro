/**
 * 品种显示口径与名称识别（品种管理之外的页面共用）。
 *
 * 口径：界面显示某一个具体药品时统一用「完整通用名（商品名）」；
 * 没有商品名、商品名为空、或商品名与通用名相同时只显示完整通用名。
 *
 * 两条硬规则：
 * 1. 显示名由档案的独立字段生成。旧数据的商品名字段里可能存着「阿托伐他汀钙片(20mg)」
 *    这种带规格的字符串——只有当括号内文本与档案的规格字段完全一致（= 可以从档案确认
 *    其中是规格）时才把它当作规格、不当作商品名。不做通用的「删括号」处理，
 *    通用名自身的括号（如「复方氨基酸注射液(18AA)」）原样保留。
 * 2. 显示名只用于展示、搜索和回显，不能充当唯一键。名称字符串 → 品种的识别在
 *    productCatalog.ts 里按「唯一命中才算数」处理，这里只负责字段 → 文本的纯函数。
 */

/** 生成显示名所需的档案字段（Variety 的子集，便于价目表等页面传入局部档案） */
export interface ProductNameFields {
  genericName?: string | null
  tradeName?: string | null
  spec?: string | null
}

/**
 * 商品名字段相对通用名的实际含义：
 * - none：没有商品名
 * - same：商品名与通用名相同
 * - spec：商品名字段 = 通用名 + (规格)，且括号内文本与规格字段一致（已从档案确认是规格）
 * - unconfirmed：商品名字段形如「通用名 + (括号内容)」，但括号内容与规格字段对不上（待核对，不当商品名展示）
 * - brand：真正的商品名
 */
export type TradeNameKind = 'none' | 'same' | 'spec' | 'unconfirmed' | 'brand'

/** 比较用归一：去空白、忽略大小写（显示仍用原文） */
export const textKeyOf = (value: unknown): string =>
  String(value ?? '').replace(/\s+/g, '').toLowerCase()

const sameText = (a: unknown, b: unknown): boolean => {
  const key = textKeyOf(a)
  return key !== '' && key === textKeyOf(b)
}

/** 「前缀 + (括号内容)」形态拆解；不是这种形态返回 null（不处理嵌套括号） */
function trailingParenthetical(text: string): { head: string; inner: string } | null {
  const match = /^(.*?)[(（]([^()（）]*)[)）]$/.exec(text.trim())
  return match ? { head: match[1], inner: match[2] } : null
}

export function classifyTradeName(fields: ProductNameFields): TradeNameKind {
  const generic = (fields.genericName ?? '').trim()
  const trade = (fields.tradeName ?? '').trim()
  if (!trade) return 'none'
  if (sameText(trade, generic)) return 'same'
  const tail = trailingParenthetical(trade)
  if (tail && sameText(tail.head, generic) && tail.inner.trim()) {
    return sameText(tail.inner, fields.spec) ? 'spec' : 'unconfirmed'
  }
  return 'brand'
}

/** 真正的商品名：none / same / spec 视为「没有可展示的商品名」 */
export function brandNameOf(fields: ProductNameFields): string {
  return classifyTradeName(fields) === 'brand' ? (fields.tradeName ?? '').trim() : ''
}

/** 品种显示名：「完整通用名（商品名）」；无商品名或与通用名相同时只显示完整通用名 */
export function productDisplayName(fields: ProductNameFields): string {
  const generic = (fields.genericName ?? '').trim()
  const trade = (fields.tradeName ?? '').trim()
  if (!generic && !trade) return '—'
  // 没有通用名时只能按已有文本显示，不臆造
  if (!generic) return trade
  return classifyTradeName(fields) === 'brand' ? `${generic}（${trade}）` : generic
}

/** 名称待核对原因：商品名字段混入了与规格字段对不上的内容；正常档案返回空串 */
export function productNameReview(fields: ProductNameFields): string {
  if (classifyTradeName(fields) !== 'unconfirmed') return ''
  return `商品名「${(fields.tradeName ?? '').trim()}」含与规格字段（${(fields.spec ?? '').trim() || '空'}）不一致的括号内容，需在品种档案核对`
}

/** 旧名称字符串里的规格尾注：「阿托伐他汀钙片(20mg)」→ { base, note }；不是该形态返回 null */
export function splitLegacySpecName(name: string): { base: string; note: string } | null {
  const tail = trailingParenthetical(name)
  return tail && tail.head.trim() && tail.inner.trim() ? { base: tail.head.trim(), note: tail.inner.trim() } : null
}

/** 旧数据常用的「通用名(规格)」写法（仅用于识别旧名称，不作显示、不作键） */
export const legacySpecNameOf = (fields: ProductNameFields): string => {
  const generic = (fields.genericName ?? '').trim()
  const spec = (fields.spec ?? '').trim()
  return generic && spec ? `${generic}(${spec})` : ''
}

/**
 * 可被搜索命中的名称：通用名、商品名、显示名、旧「通用名(规格)」写法。
 * 调用方可按需追加批准文号等可核对信息（同名品种区分用）。
 */
export function productSearchKeys(fields: ProductNameFields, extra: string[] = []): string[] {
  const keys = [
    fields.genericName,
    fields.tradeName,
    productDisplayName(fields),
    legacySpecNameOf(fields),
    ...extra,
  ]
  return [...new Set(keys.map((k) => (k ?? '').trim()).filter(Boolean))]
}

/** 关键词是否命中该品种（通用名 / 商品名等任一名称包含关键词，忽略大小写与空格） */
export function matchesProductKeyword(fields: ProductNameFields, keyword: string, extra: string[] = []): boolean {
  const kw = keyword.trim()
  if (!kw) return true
  const kwKey = textKeyOf(kw)
  return productSearchKeys(fields, extra).some((key) => textKeyOf(key).includes(kwKey))
}

/** 需要追溯实际品规的页面用：规格 · 包装（任一为空则只显示有的那项） */
export function specLabelOf(fields: { spec?: string | null; package?: string | null }): string {
  return [fields.spec, fields.package].map((v) => (v ?? '').trim()).filter(Boolean).join(' · ')
}
