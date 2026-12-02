/**
 * 品种文字统一口径（2026-12-01）：「通用名 规格」。
 * - 列表外显：通用名 + 规格（规格去重，多个用「、」连接；档案没填规格时只有通用名）；
 * - 悬浮 / 详情：再加批准文号 ——「通用名 规格（国药准字…）」；
 * - 不显示商品名、包装（包装仍可作为搜索关键词）。
 *
 * 业务数据里存的多是品种名称：名称唯一命中档案时，取它对应品规的规格（药品都有规格，
 * 档案里每条品规都带规格字段，不需要另造）；名称只到品种、没到规格的，列该品种全部规格；
 * 歧义或档案未收录的保留原文本，不猜。
 */
import { resolveProductName, type Product, type ProductCatalog } from '../data/productCatalog';

type SpecLike = { spec?: string | null; approvalNo?: string | null };

/** 品规 → 规格文字：规格去重；同一规格对应多个批准文号时附上文号以便区分 */
export function specTextOf(specs: readonly SpecLike[]): string {
  const bySpec = new Map<string, Set<string>>();
  for (const s of specs) {
    const spec = (s.spec ?? '').trim();
    if (!spec) continue;
    bySpec.set(spec, (bySpec.get(spec) ?? new Set<string>()).add((s.approvalNo ?? '').trim()));
  }
  return [...bySpec]
    .flatMap(([spec, approvals]) => (approvals.size > 1 ? [...approvals].map((no) => (no ? `${spec}（${no}）` : spec)) : [spec]))
    .join('、');
}

/** 品规 → 批准文号文字（去重、去空） */
export function approvalTextOf(specs: readonly SpecLike[]): string {
  return [...new Set(specs.map((s) => (s.approvalNo ?? '').trim()).filter(Boolean))].join('、');
}

/** 「通用名 规格」 */
export function lineOf(genericName: string, specs: readonly SpecLike[]): string {
  const spec = specTextOf(specs);
  return [genericName.trim(), spec].filter(Boolean).join(' ') || '—';
}

/** 「通用名 规格（批准文号）」：悬浮 / 详情用 */
export function hoverLineOf(genericName: string, specs: readonly SpecLike[]): string {
  const approvals = approvalTextOf(specs);
  return approvals ? `${lineOf(genericName, specs)}（${approvals}）` : lineOf(genericName, specs);
}

/** 名称唯一命中时对应的品规；传了 specIds（授权记录勾选的品规）就只看这些 */
function specsOfName(name: string, catalog: ProductCatalog, specIds?: readonly string[]): { product: Product; specs: SpecLike[] } | null {
  const hit = resolveProductName(name, catalog);
  if (hit.status !== 'unique') return null;
  const picked = specIds?.length ? hit.product.specs.filter((s) => specIds.includes(s.id)) : hit.specs;
  return { product: hit.product, specs: picked.length ? picked : hit.product.specs };
}

/** 品种名称 → 「通用名 规格」；歧义 / 档案未收录保留原文本 */
export function varietyLineOfName(name: string, catalog: ProductCatalog, specIds?: readonly string[]): string {
  const hit = specsOfName(name, catalog, specIds);
  return hit ? lineOf(hit.product.genericName, hit.specs) : (name ?? '');
}

/** 品种名称 → 「通用名 规格（批准文号）」 */
export function varietyHoverOfName(name: string, catalog: ProductCatalog, specIds?: readonly string[]): string {
  const hit = specsOfName(name, catalog, specIds);
  return hit ? hoverLineOf(hit.product.genericName, hit.specs) : (name ?? '');
}

/** 品种（全部品规）→ 「通用名 规格」 */
export function varietyLineOfProduct(product: Product): string {
  return lineOf(product.genericName, product.specs);
}

/** 品种（全部品规）→ 「通用名 规格（批准文号）」 */
export function varietyHoverOfProduct(product: Product): string {
  return hoverLineOf(product.genericName, product.specs);
}
