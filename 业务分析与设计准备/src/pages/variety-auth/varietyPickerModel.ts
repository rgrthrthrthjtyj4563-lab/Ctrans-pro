/**
 * 品种授权选择器（新建 / 编辑授权的「授权品种」）的选项模型 —— 纯逻辑，只服务品种授权页。
 *
 * - 一行 = 一个品种的一个规格：同品种、同规格、同批准文号的品规归为一行（只是包装不同的合并、不拆开），
 *   主行「通用名 规格」，副行批准文号；不同规格各占一行，可以单独勾选；
 * - 两个独立品种即使同名也各占一行，靠副行的批准文号区分；
 * - 保存值仍是现行按名称登记的品种键（legacyAuthKeyOf），勾选到规格的部分记在授权记录的
 *   itemSpecs（品种键 → 品规档案 ID）；两条独立品种对应同一个旧登记名时按名称无法分别保存 ——
 *   保持禁用并写明原因，不代选。
 *
 * 交接（正式实现时再做，原型不实现）：授权按稳定的品种 / 品规 ID 保存；下游任务范围、
 * 价目 / 结算等同步按品规收窄；历史按名称登记的记录只在能唯一匹配时迁移，匹配到多条的标记待核对。
 */
import type { Variety } from '../../types';
import { legacyAuthKeyOf, type ProductCatalog } from '../../data/productCatalog';
import { textKeyOf } from '../../domain/productName';

export interface VarietyPickerOption {
  /** 行 ID：品种稳定 ID + 规格 + 批准文号 */
  id: string;
  /** 保存值：品种的名称登记键（任务链按它匹配） */
  value: string;
  /** 主行：通用名 规格 */
  label: string;
  /** 副行：批准文号（档案未维护为空串） */
  approvalNo: string;
  /** 不可选原因 / 补充说明 */
  note?: string;
  disabled: boolean;
  /** 归入这一行的品规档案 ID */
  specIds: string[];
  /** 额外搜索关键词：规格、包装、批准文号 */
  keywords: string[];
}

/** 同品种的品规按（规格, 批准文号）归行：包装不同不拆行 */
function groupKeyOf(spec: Pick<Variety, 'spec' | 'approvalNo'>): string {
  return `${textKeyOf(spec.spec)}\u0000${textKeyOf(spec.approvalNo)}`;
}

/**
 * 由品种目录构建选择器选项：一个品种的一个规格一行，按目录顺序。
 * 未进入授权 / 任务链档案的品种（仅演示叠加、没有名称登记键）不在授权下拉里出现，避免和正式档案混淆；
 * 两条独立品种对应同一个登记名的仍然列出，但禁用并写明原因。
 */
export function buildVarietyPickerOptions(catalog: ProductCatalog, baseIds: ReadonlySet<string>): VarietyPickerOption[] {
  const keys = catalog.products.map((product) => legacyAuthKeyOf(product, baseIds));
  const keyCount = new Map<string, number>();
  keys.forEach((key) => key && keyCount.set(key, (keyCount.get(key) ?? 0) + 1));
  const options: VarietyPickerOption[] = [];
  catalog.products.forEach((product, index) => {
    const key = keys[index]
    if (!key) return
    const keyDup = (keyCount.get(key) ?? 0) > 1
    const note = keyDup ? `与另一款药登记同名「${key}」，按名称登记无法区分，暂不可单独授权` : undefined
    const groups = new Map<string, Variety[]>();
    for (const spec of product.specs) {
      const groupKey = groupKeyOf(spec);
      groups.set(groupKey, [...(groups.get(groupKey) ?? []), spec]);
    }
    for (const members of groups.values()) {
      const specText = (members[0].spec ?? '').trim();
      const approvalNo = (members[0].approvalNo ?? '').trim();
      options.push({
        id: `${product.id}|${groupKeyOf(members[0])}`,
        value: key ?? product.id,
        label: specText ? `${product.genericName} ${specText}` : product.genericName,
        approvalNo,
        note,
        disabled: keyDup,
        specIds: members.map((m) => m.id),
        keywords: [...new Set(members.flatMap((m) => [m.spec ?? '', m.package ?? '', m.approvalNo ?? '']).map((v) => v.trim()).filter(Boolean))],
      });
    }
  });
  return options;
}

/**
 * 授权记录里一个品种的规格文字（如「20mg、10mg」）：按勾选的品规档案 ID 取规格去重；
 * 同一规格对应多个批准文号时附上文号以便区分；未指定品规（整品种）或档案里查不到返回空串。
 */
export function specTextOf(specIds: readonly string[] | undefined, catalog: ProductCatalog): string {
  if (!specIds?.length) return '';
  const bySpec = new Map<string, Set<string>>();
  for (const id of specIds) {
    const record = catalog.specById.get(id);
    if (!record) continue;
    const spec = (record.spec ?? '').trim();
    if (!spec) continue;
    bySpec.set(spec, (bySpec.get(spec) ?? new Set()).add((record.approvalNo ?? '').trim()));
  }
  return [...bySpec]
    .flatMap(([spec, approvals]) =>
      approvals.size > 1 ? [...approvals].map((no) => (no ? `${spec}（${no}）` : spec)) : [spec],
    )
    .join('、');
}

/** 品种文字 + 规格：清单、详情、提示统一用它，能看出授权到了哪个规格 */
export function varietySpecText(name: string, displayName: string, specIds: readonly string[] | undefined, catalog: ProductCatalog): string {
  const spec = specTextOf(specIds, catalog);
  return spec ? `${displayName} ${spec}` : displayName;
}

/** 勾选的行 → 表单值：品种键去重，每个品种记下勾选的品规档案 ID */
export function selectionToForm(selectedIds: readonly string[], options: readonly VarietyPickerOption[]): { items: string[]; itemSpecs: Record<string, string[]> } {
  const items: string[] = [];
  const itemSpecs: Record<string, string[]> = {};
  for (const option of options) {
    if (!selectedIds.includes(option.id)) continue;
    if (!items.includes(option.value)) items.push(option.value);
    itemSpecs[option.value] = [...(itemSpecs[option.value] ?? []), ...option.specIds];
  }
  return { items, itemSpecs };
}

/**
 * 表单值 → 勾选的行：按勾选的品规找回对应的行；记录里没记品规的品种（整品种授权的历史记录），
 * 它的全部行都算勾选。
 */
export function selectionFrom(
  items: readonly string[],
  itemSpecs: Record<string, string[]> | undefined,
  options: readonly VarietyPickerOption[],
): string[] {
  return options
    .filter((option) => {
      if (!items.includes(option.value)) return false;
      const picked = itemSpecs?.[option.value];
      return !picked?.length || option.specIds.some((id) => picked.includes(id));
    })
    .map((option) => option.id);
}
