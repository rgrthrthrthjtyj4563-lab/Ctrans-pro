/**
 * 品种话术：导入 / 导出时「品种」列与字典项的对应（纯函数，页面与单测共用）。
 *
 * - 保存值始终是字典里的品种名称（SCRIPT_PRODUCTS），不存显示名；
 * - 页面与导出文件显示「完整通用名（商品名）」；
 * - 导入识别：先按字典精确匹配（旧模板数据原样可用）；否则按品种档案识别
 *   （通用名 / 商品名 / 显示名 / 旧「通用名(规格)」写法），只有唯一落到一个字典项时才归一，
 *   对应多个品种时返回具体提示，不取第一个。
 */

export type ScriptProductResolver = (name: string) =>
  | { status: 'unique'; product: { id: string; displayName: string } }
  | { status: 'ambiguous'; candidates: { id: string; displayName: string }[] }
  | { status: 'unknown' };

export type ScriptProductResolution = { ok: true; product: string } | { ok: false; error: string }

export function resolveScriptProduct(
  text: string,
  dictionary: readonly string[],
  resolve: ScriptProductResolver,
): ScriptProductResolution {
  const value = (text ?? '').trim();
  if (dictionary.includes(value)) return { ok: true, product: value };
  const hit = resolve(value);
  if (hit.status === 'ambiguous') {
    return {
      ok: false,
      error: `品种「${value}」对应多个品种（${hit.candidates.map((c) => c.displayName).join('、')}），请填写完整通用名`,
    };
  }
  if (hit.status === 'unique') {
    const matched = dictionary.filter((p) => {
      const h = resolve(p);
      return h.status === 'unique' && h.product.id === hit.product.id;
    });
    if (matched.length === 1) return { ok: true, product: matched[0] };
  }
  return { ok: false, error: '品种不在字典内，请核对模板' };
}
