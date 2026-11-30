import { describe, expect, it } from 'vitest';
import { seedVarieties } from '../data/mockData';
import { buildProductCatalog, replaceProductNames, resolveProductName, withDemoOverlay } from '../data/productCatalog';
import { resolveScriptProduct, type ScriptProductResolver } from './scriptProduct';

// 品种话术字典（与 context/TalkScriptContext 的 SCRIPT_PRODUCTS 同值；此处不引入 React 上下文）
const DICTIONARY = [
  '阿卡波糖片', '苯磺酸氨氯地平片', '阿托伐他汀钙片', '盐酸二甲双胍缓释片',
  '硫酸氢氯吡格雷片', '缬沙坦胶囊', '恩替卡韦分散片', '甘精胰岛素注射液',
] as const;

const catalog = buildProductCatalog(withDemoOverlay(seedVarieties), seedVarieties);
const resolver: ScriptProductResolver = (name) => {
  const hit = resolveProductName(name, catalog);
  if (hit.status === 'unique') return { status: 'unique', product: { id: hit.product.id, displayName: hit.product.displayName } };
  if (hit.status === 'ambiguous') return { status: 'ambiguous', candidates: hit.candidates.map((c) => ({ id: c.id, displayName: c.displayName })) };
  return { status: 'unknown' };
};
const resolve = (text: string) => resolveScriptProduct(text, DICTIONARY, resolver);
/** 页面 / 导出文件里的「品种」列文字 */
const displayOf = (name: string) => replaceProductNames(name, catalog);

describe('品种话术：导入「品种」列识别', () => {
  it('旧模板数据（字典名）原样可用', () => {
    for (const name of DICTIONARY) expect(resolve(name), name).toEqual({ ok: true, product: name });
  });

  it('导出文件里的统一显示名可按现有导入规则识别回字典项', () => {
    for (const name of DICTIONARY) {
      const exported = displayOf(name);
      expect(resolve(exported), `${name} → ${exported}`).toEqual({ ok: true, product: name });
    }
    expect(displayOf('阿托伐他汀钙片')).toBe('阿托伐他汀钙片（立普妥）');
  });

  it('商品名、旧「通用名(规格)」写法唯一对应时归一到字典项', () => {
    expect(resolve('立普妥')).toEqual({ ok: true, product: '阿托伐他汀钙片' });
    expect(resolve('阿托伐他汀钙片(20mg)')).toEqual({ ok: true, product: '阿托伐他汀钙片' });
  });

  it('同名歧义给出具体提示，不取第一条', () => {
    const result = resolve('美林');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toBe('品种「美林」对应多个品种（布洛芬混悬液（美林）、布洛芬混悬滴剂（美林）），请填写完整通用名');
  });

  it('不在字典内的品种（即使档案里有）与完全未知的名称都按原规则拒绝', () => {
    expect(resolve('希刻劳')).toEqual({ ok: false, error: '品种不在字典内，请核对模板' });
    expect(resolve('双黄连')).toEqual({ ok: false, error: '品种不在字典内，请核对模板' });
    expect(resolve('')).toEqual({ ok: false, error: '品种不在字典内，请核对模板' });
  });
});

describe('提示文案里的品种名称替换', () => {
  it('共享层返回的错误文案里的名称换成统一显示名', () => {
    expect(displayOf('智联科技有限公司 未获得「阿托伐他汀钙片(20mg)」在「陕西」的授权'))
      .toBe('智联科技有限公司 未获得「阿托伐他汀钙片（立普妥）」在「陕西」的授权');
    expect(displayOf('奥美拉唑肠溶胶囊(20mg)、二甲双胍缓释片(500mg)')).toBe('奥美拉唑肠溶胶囊、二甲双胍缓释片');
  });

  it('更长名称里的片段、歧义名称不被替换', () => {
    expect(displayOf('苯磺酸氨氯地平片不在授权范围')).toBe('苯磺酸氨氯地平片不在授权范围');
    expect(displayOf('「美林」对应多个品种')).toBe('「美林」对应多个品种');
    expect(displayOf('与品种无关的文案')).toBe('与品种无关的文案');
  });
});
