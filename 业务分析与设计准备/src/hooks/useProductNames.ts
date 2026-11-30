/**
 * 品种名称统一口径的 React 入口（品种管理之外的页面共用）。
 *
 * - catalog：档案 + 隔离演示数据构建的品种目录（稳定 ID + 确认归属）；
 * - archive：任务链 / 授权链实际认识的档案品规（不含演示叠加）——选项取值仍用它，
 *   保证传给 TaskDataContext / cooperationModel 的键与既有数据一致；
 * - of(name)：业务数据里的品种名称 → 统一显示文本。唯一命中用品种显示名，
 *   歧义或档案里没有的保留原值（只能按旧文本显示的历史记录不臆改）。
 *
 * 页面内任意层级的组件都可直接调用（须在 TaskDataProvider 之下）；目录按档案引用缓存，
 * 多处调用共享同一份。
 */
import { useCallback, useMemo } from 'react'
import type { Variety } from '../types'
import { specLabelOf } from '../domain/productName'
import { useTaskData } from '../context/TaskDataContext'
import {
  buildProductCatalog,
  displayNameOfName,
  productMatchesKeyword,
  replaceProductNames,
  resolveProductName,
  withDemoOverlay,
  type NameResolution,
  type ProductCatalog,
} from '../data/productCatalog'

export interface ProductNames {
  catalog: ProductCatalog
  archive: Variety[]
  /** 名称 → 统一显示文本 */
  of: (name: string | null | undefined) => string
  /** 多个名称去重后逐个转显示文本 */
  ofMany: (names: readonly (string | null | undefined)[]) => string[]
  /** 名称 → 品种（唯一命中 / 歧义 / 未知） */
  resolve: (name: string) => NameResolution
  /** 名称的关键词匹配：唯一命中按 通用名 / 商品名 / 显示名 / 规格 / 批准文号；其余按原文本包含 */
  match: (name: string, keyword: string) => boolean
  /**
   * 文本里的品种名称替换为统一显示名（用于共享层返回的提示 / 错误文案，如
   * 「XX 未获得「阿托伐他汀钙片(20mg)」的授权」）。只替换独立出现的名称：前后紧邻汉字、
   * 字母数字或左括号的不算（避免改到「苯磺酸氨氯地平片」这类更长的名称）；歧义名称不替换。
   */
  inText: (text: string) => string
  /**
   * 名称对应的具体品规（规格 · 包装），供需要追溯实际品规的页面在显示名后补充；
   * 名称唯一命中且只对应一个品规时才有值（如「阿托伐他汀钙片(20mg)」→「20mg · 7片/板×2板/盒」），
   * 只对应到品种、或有歧义时返回空串，不猜规格。
   */
  specOf: (name: string) => string
}

const catalogCache = new WeakMap<readonly Variety[], ProductCatalog>()
function catalogOf(varieties: readonly Variety[]): ProductCatalog {
  let catalog = catalogCache.get(varieties)
  if (!catalog) {
    catalog = buildProductCatalog(withDemoOverlay(varieties), varieties)
    catalogCache.set(varieties, catalog)
  }
  return catalog
}

/**
 * 按名称存储的筛选下拉选项：值仍是业务数据里的品种名称（档案 tradeName），
 * 文字用统一显示名；同一名称对应多条档案时合并为一项（同名键在当前数据口径下本就无法区分）。
 */
export function varietyNameOptions(records: readonly Variety[], names: ProductNames): { value: string; label: string }[] {
  const byValue = new Map<string, { value: string; label: string }>()
  for (const v of records) {
    const value = (v.tradeName ?? '').trim()
    if (!value || byValue.has(value)) continue
    byValue.set(value, { value, label: names.of(value) })
  }
  return [...byValue.values()]
}

export function useProductNames(): ProductNames {
  const { varieties } = useTaskData()
  const catalog = catalogOf(varieties)
  const of = useCallback(
    (name: string | null | undefined) => displayNameOfName(name ?? '', catalog),
    [catalog],
  )
  const ofMany = useCallback(
    (names: readonly (string | null | undefined)[]) =>
      [...new Set(names.map((n) => displayNameOfName(n ?? '', catalog)).filter(Boolean))],
    [catalog],
  )
  const resolve = useCallback((name: string) => resolveProductName(name, catalog), [catalog])
  const match = useCallback(
    (name: string, keyword: string) => {
      const kw = keyword.trim()
      if (!kw) return true
      const hit = resolveProductName(name, catalog)
      return hit.status === 'unique' ? productMatchesKeyword(hit.product, kw) : name.toLowerCase().includes(kw.toLowerCase())
    },
    [catalog],
  )
  const inText = useCallback((text: string) => replaceProductNames(text, catalog), [catalog])
  const specOf = useCallback(
    (name: string) => {
      const hit = resolveProductName(name, catalog)
      return hit.status === 'unique' && hit.specs.length === 1 ? specLabelOf(hit.specs[0]) : ''
    },
    [catalog],
  )
  return useMemo(() => ({ catalog, archive: varieties, of, ofMany, resolve, match, inText, specOf }), [catalog, varieties, of, ofMany, resolve, match, inText, specOf])
}
