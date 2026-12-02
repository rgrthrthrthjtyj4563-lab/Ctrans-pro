// 统一价目表维护 —— 品种绑定口径（价目表按品种配置，不分规格）
//
// 绑定标识 = 品种稳定 ID（productCatalog.Product.id）：
//   · 已确认归属同一品种的多个规格 / 包装共用一个 ID → 价目表里只出现一个选项，保存一次覆盖全部规格；
//   · 两款不同的药即使商品名相同，ID 也不同 → 各自独立选择、独立占用；
//   · 旧版本按名称保存（products 里存的是名称字符串）：读取时逐条识别，唯一命中才迁移成 ID，
//     歧义或档案里没有的名称原样挪到 legacyProducts（待核对），不自动挂到任何一个品种上。
// 本文件是纯函数，controller 与单测共用。
import { matchesProductKeyword, specLabelOf, textKeyOf } from '../../domain/productName';
import type { Product, ProductCatalog } from '../../data/productCatalog';
import { varietyHoverOfProduct, varietyLineOfProduct } from '../../domain/varietyLine';

/**
 * 价目表页使用的品种视图：稳定 ID + 「通用名 规格」+ 悬浮文字（带批准文号）+ 规格明细 + 搜索关键词。
 * 品种文字与品种授权同一口径（domain/varietyLine）：不显示商品名、包装。
 */
export interface PriceProduct {
  id: string;
  /** 「通用名 规格」；同名品种附批准文号以便区分 */
  displayName: string;
  /** 「通用名 规格（批准文号）」：悬浮 / 详情用 */
  hoverName: string;
  genericName: string;
  tradeName: string;
  specs: { id: string; spec: string; package: string; approvalNo: string }[];
  /** 通用名 / 商品名 / 显示名 / 旧写法 / 规格 / 包装 / 批准文号，任一包含关键词即命中 */
  searchKeys: string[];
}

export function toPriceProducts(catalog: ProductCatalog): PriceProduct[] {
  return catalog.products.map((p) => toPriceProduct(p, catalog));
}

function toPriceProduct(p: Product, catalog: ProductCatalog): PriceProduct {
  const specs = p.specs.map((s) => ({ id: s.id, spec: s.spec ?? '', package: s.package ?? '', approvalNo: s.approvalNo ?? '' }));
  const sharedName = catalog.sharedDisplayNames.has(textKeyOf(p.displayName));
  return {
    id: p.id,
    displayName: sharedName ? varietyHoverOfProduct(p) : varietyLineOfProduct(p),
    hoverName: varietyHoverOfProduct(p),
    genericName: p.genericName,
    tradeName: p.tradeName,
    specs,
    searchKeys: [
      p.genericName,
      p.tradeName,
      p.displayName,
      ...specs.flatMap((s) => [specLabelOf(s), s.spec, s.package, s.approvalNo, `${p.genericName}(${s.spec})`]),
    ].filter(Boolean),
  };
}

export function matchPriceProduct(p: PriceProduct, keyword: string): boolean {
  return matchesProductKeyword({ genericName: p.genericName, tradeName: p.tradeName }, keyword, p.searchKeys);
}

/** 品种下各规格的可核对说明：规格（批准文号），去重 */
export function specNoteOf(p: PriceProduct): string {
  return [...new Set(p.specs.map((s) => `${s.spec || '规格未填'}${s.approvalNo ? `（${s.approvalNo}）` : ''}`))].join('、');
}

/** 选品下拉的行：一行 = 品种 × 规格 × 批准文号（只是包装不同的品规合并为一行），与品种授权下拉同一口径 */
export interface PriceProductRow {
  label: string;
  approvalNo: string;
  /** 行内搜索文本：通用名 / 商品名 / 规格 / 包装 / 批准文号 */
  searchText: string;
}

export function specRowsOf(p: PriceProduct): PriceProductRow[] {
  const groups = new Map<string, { spec: string; approvalNo: string; packages: string[] }>();
  for (const s of p.specs) {
    const spec = s.spec.trim();
    const approvalNo = s.approvalNo.trim();
    const key = `${textKeyOf(spec)}\u0000${textKeyOf(approvalNo)}`;
    const group = groups.get(key) ?? { spec, approvalNo, packages: [] };
    if (s.package.trim()) group.packages.push(s.package.trim());
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({
    label: [p.genericName.trim(), g.spec].filter(Boolean).join(' '),
    approvalNo: g.approvalNo,
    searchText: [p.genericName, p.tradeName, g.spec, g.approvalNo, ...g.packages].filter(Boolean).join(' '),
  }));
}

/** 把一条已存记录的品种字段拆成「稳定 ID」与「待核对的旧名称」 */
export function migrateProductRefs(
  refs: readonly string[],
  products: readonly PriceProduct[],
  /** 名称 → 稳定 ID；歧义 / 未知返回 null（由调用方传入唯一命中口径的实现） */
  stableIdOfName: (name: string) => string | null,
): { productIds: string[]; legacy: string[] } {
  const known = new Set(products.map((p) => p.id));
  const productIds: string[] = [];
  const legacy: string[] = [];
  for (const ref of refs ?? []) {
    const value = String(ref ?? '').trim();
    if (!value) continue;
    if (known.has(value)) {
      if (!productIds.includes(value)) productIds.push(value);
      continue;
    }
    const id = stableIdOfName(value);
    if (id && !productIds.includes(id)) productIds.push(id);
    else if (!legacy.includes(value)) legacy.push(value);
  }
  return { productIds, legacy };
}

/** 品种 ID → 适用价目表名（专用价目表占用；同一 ID 被多张表引用时以先出现者为准并保留后者，便于核对） */
export function occupiedProductIds(
  lists: ReadonlyArray<{ name: string; scope: string; products?: string[]; legacyProducts?: string[] }>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const pl of lists) {
    if (pl.scope !== 'products') continue;
    for (const id of pl.products ?? []) if (id && !map.has(id)) map.set(id, pl.name);
  }
  return map;
}

/** 通用价目表当前兜底覆盖的品种 = 全部品种里未被专用价目表占用的 */
export function generalCoveredProductIds(
  products: readonly PriceProduct[],
  lists: ReadonlyArray<{ name: string; scope: string; products?: string[] }>,
): string[] {
  const occupied = occupiedProductIds(lists);
  return products.map((p) => p.id).filter((id) => !occupied.has(id));
}

/** 某价目表当前适用的品种 ID（专用 = 显式绑定；通用 = 未被占用的全部品种） */
export function coveredProductIds(
  pl: { scope: string; products?: string[] } | null,
  products: readonly PriceProduct[],
  lists: ReadonlyArray<{ name: string; scope: string; products?: string[] }>,
): string[] {
  if (!pl) return [];
  if (pl.scope === 'products') return [...(pl.products ?? [])];
  return generalCoveredProductIds(products, lists);
}

/**
 * 按品种 ID 查适用价目表：专用优先，否则通用；都没有返回 null。
 * 同一品种的任一规格（品规档案 ID）查到的都是这一张。
 */
export function priceListForProduct(
  productId: string,
  lists: ReadonlyArray<{ id: string; name: string; scope: string; products?: string[] }>,
): { id: string; name: string; via: 'dedicated' | 'general' } | null {
  const dedicated = lists.find((pl) => pl.scope === 'products' && (pl.products ?? []).includes(productId));
  if (dedicated) return { id: dedicated.id, name: dedicated.name, via: 'dedicated' };
  const general = lists.find((pl) => pl.scope === 'general');
  return general ? { id: general.id, name: general.name, via: 'general' } : null;
}

/** 按品规档案 ID 查适用价目表（先归到品种，再按品种查） */
export function priceListForSpec(
  specId: string,
  catalog: ProductCatalog,
  lists: ReadonlyArray<{ id: string; name: string; scope: string; products?: string[] }>,
): { id: string; name: string; via: 'dedicated' | 'general' } | null {
  const product = catalog.productOfSpec.get(specId);
  return product ? priceListForProduct(product.id, lists) : null;
}
