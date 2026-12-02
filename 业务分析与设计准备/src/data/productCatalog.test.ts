import { describe, expect, it } from 'vitest';
import { seedVarieties } from './mockData';
import {
  ambiguityNoteOf,
  buildProductCatalog,
  displayNameOfName,
  productOptionLabel,
  resolveProductName,
  stableIdOfName,
  withDemoOverlay,
} from './productCatalog';
import {
  classifyTradeName,
  matchesProductKeyword,
  productDisplayName,
  productNameReview,
  productSearchKeys,
  specLabelOf,
} from '../domain/productName';

/** 档案原值（任务链 / 授权链认识的 22 条品规） */
const base = seedVarieties;
/** 档案 + 隔离演示数据 */
const catalog = buildProductCatalog(withDemoOverlay(base), base);
const product = (id: string) => catalog.products.find((p) => p.id === id)!;

describe('显示名：完整通用名（商品名）', () => {
  it('没有商品名 / 商品名为空 → 只显示完整通用名', () => {
    expect(productDisplayName({ genericName: '阿托伐他汀钙片', tradeName: '' })).toBe('阿托伐他汀钙片');
    expect(productDisplayName({ genericName: '阿托伐他汀钙片', tradeName: '   ' })).toBe('阿托伐他汀钙片');
    expect(classifyTradeName({ genericName: '阿托伐他汀钙片', tradeName: '' })).toBe('none');
  });

  it('商品名与通用名相同 → 只显示完整通用名', () => {
    expect(productDisplayName({ genericName: '希刻劳', tradeName: '希刻劳' })).toBe('希刻劳');
    expect(classifyTradeName({ genericName: '希刻劳', tradeName: '希刻劳' })).toBe('same');
  });

  it('旧数据商品名 = 通用名(规格)，且与档案规格字段一致 → 确认是规格，不当作商品名', () => {
    const v001 = base.find((v) => v.id === 'V-001')!;
    expect(v001.tradeName).toBe('阿托伐他汀钙片(20mg)');
    expect(classifyTradeName(v001)).toBe('spec');
    expect(productDisplayName(v001)).toBe('阿托伐他汀钙片');
    // 全角括号、空格差异同样能确认
    expect(classifyTradeName({ genericName: '阿托伐他汀钙片', tradeName: '阿托伐他汀钙片（20 mg）', spec: '20mg' })).toBe('spec');
  });

  it('括号内容与规格字段对不上 → 不删括号也不当商品名，标记待核对', () => {
    const dirty = { genericName: '阿托伐他汀钙片', tradeName: '阿托伐他汀钙片(10mg)', spec: '20mg' };
    expect(classifyTradeName(dirty)).toBe('unconfirmed');
    expect(productDisplayName(dirty)).toBe('阿托伐他汀钙片');
    expect(productNameReview(dirty)).toContain('需在品种档案核对');
    expect(productNameReview({ genericName: '阿托伐他汀钙片', tradeName: '立普妥', spec: '20mg' })).toBe('');
  });

  it('真正的商品名 → 通用名（商品名）；通用名自身的括号原样保留', () => {
    expect(productDisplayName({ genericName: '布洛芬混悬液', tradeName: '美林' })).toBe('布洛芬混悬液（美林）');
    expect(productDisplayName({ genericName: '复方氨基酸注射液(18AA)', tradeName: '' })).toBe('复方氨基酸注射液(18AA)');
    expect(productDisplayName({ genericName: '复方氨基酸注射液(18AA)', tradeName: '复方氨基酸注射液(18AA)' })).toBe('复方氨基酸注射液(18AA)');
  });

  it('搜索同时支持通用名、商品名、显示名与旧「通用名(规格)」写法', () => {
    const fields = { genericName: '布洛芬混悬液', tradeName: '美林' };
    for (const kw of ['美林', '布洛芬', '混悬液', '布洛芬混悬液（美林）']) {
      expect(matchesProductKeyword(fields, kw)).toBe(true);
    }
    expect(matchesProductKeyword(fields, '滴剂')).toBe(false);
    expect(matchesProductKeyword(fields, '   ')).toBe(true);
    const v001 = base.find((v) => v.id === 'V-001')!;
    expect(productSearchKeys(v001, [v001.approvalNo])).toEqual(['阿托伐他汀钙片', '阿托伐他汀钙片(20mg)', '国药准字H20051408']);
    expect(matchesProductKeyword(v001, 'H20051408', [v001.approvalNo])).toBe(true);
  });

  it('追溯品规的页面保留规格与包装', () => {
    expect(specLabelOf({ spec: '10mg', package: '7片/盒' })).toBe('10mg · 7片/盒');
    expect(specLabelOf({ spec: '10mg', package: '' })).toBe('10mg');
  });
});

describe('品种目录：稳定标识与确认归属', () => {
  it('同厂两款「美林」是两个稳定 ID 不同的品种，显示名各自完整', () => {
    const suspension = product('DEMO-V-101');
    const drops = product('DEMO-V-102');
    expect(suspension.id).not.toBe(drops.id);
    expect(suspension.displayName).toBe('布洛芬混悬液（美林）');
    expect(drops.displayName).toBe('布洛芬混悬滴剂（美林）');
    expect(suspension.tradeName).toBe('美林');
    expect(drops.tradeName).toBe('美林');
  });

  it('已确认归属的 10mg / 20mg 归为同一品种，只占一个稳定 ID，规格各自保留', () => {
    const lipitor = product('PD-ATORVA-LIPITOR');
    expect(lipitor.displayName).toBe('阿托伐他汀钙片（立普妥）');
    expect(lipitor.specIds.sort()).toEqual(['DEMO-V-103', 'DEMO-V-104', 'V-001']);
    expect(lipitor.specs.map((s) => s.spec).sort()).toEqual(['10mg', '20mg', '20mg']);
    // 20mg 的两种包装（档案原值 14片/盒、演示品规 28片/盒）同批准文号，归同一品种
    expect(lipitor.specs.filter((s) => s.spec === '20mg').map((s) => s.package).sort()).toEqual(['7片/板×2板/盒', '7片/板×4板/盒']);
    // 两个品规都指向同一个品种
    expect(catalog.productOfSpec.get('V-001')!.id).toBe('PD-ATORVA-LIPITOR');
    expect(catalog.productOfSpec.get('DEMO-V-103')!.id).toBe('PD-ATORVA-LIPITOR');
    // 没有确认归属的品规各自成品种，ID = 档案 ID，不按名称合并
    expect(catalog.products.filter((p) => p.displayName === '希刻劳').map((p) => p.id)).toEqual(['V-021']);
    expect(product('V-002').grouped).toBe(false);
  });

  it('只用档案原值时没有演示品规，V-001 仍是独立品种（展示为通用名）', () => {
    const pure = buildProductCatalog(base, base);
    expect(pure.products.some((p) => p.demoOnly)).toBe(false);
    expect(pure.productOfSpec.get('V-001')!.displayName).toBe('阿托伐他汀钙片');
    expect(pure.products.some((p) => p.displayName.includes('美林'))).toBe(false);
  });

  it('同名品种的选项文字补充批准文号', () => {
    const dup = buildProductCatalog([
      { ...base[0], id: 'X-1', genericName: '某药片', tradeName: '', approvalNo: '国药准字H00000001' },
      { ...base[0], id: 'X-2', genericName: '某药片', tradeName: '', approvalNo: '国药准字H00000002' },
    ]);
    expect(dup.products.map((p) => productOptionLabel(p, dup)).sort()).toEqual(['某药片（国药准字H00000001）', '某药片（国药准字H00000002）']);
  });
});

describe('名称识别：唯一命中才算数，歧义不取第一条', () => {
  it('搜完整通用名 / 商品名 / 显示名 / 旧写法都能对应到同一款药', () => {
    for (const name of ['阿托伐他汀钙片(20mg)', '阿托伐他汀钙片', '阿托伐他汀钙片（立普妥）', '立普妥']) {
      const hit = resolveProductName(name, catalog);
      expect(hit.status, name).toBe('unique');
      expect(hit.status === 'unique' && hit.product.id).toBe('PD-ATORVA-LIPITOR');
    }
    // 旧写法带规格 → 能定位到具体品规（追溯实际规格）
    const specHit = resolveProductName('阿托伐他汀钙片（10mg）', catalog);
    expect(specHit.status === 'unique' && specHit.specs.map((s) => s.id)).toEqual(['DEMO-V-103']);
    expect(specHit.status === 'unique' && specHit.specs[0].spec).toBe('10mg');
    const legacy = resolveProductName('阿托伐他汀钙片(20mg)', catalog);
    expect(legacy.status === 'unique' && legacy.specs.map((s) => s.spec)).toEqual(['20mg']);
  });

  it('「美林」命中两款 → 歧义；完整通用名各自唯一', () => {
    const both = resolveProductName('美林', catalog);
    expect(both.status).toBe('ambiguous');
    expect(both.status === 'ambiguous' && both.candidates.map((p) => p.id).sort()).toEqual(['DEMO-V-101', 'DEMO-V-102']);
    expect(ambiguityNoteOf('美林', catalog)).toContain('对应 2 个品种');
    expect(stableIdOfName('美林', catalog)).toBeNull();
    expect(displayNameOfName('美林', catalog)).toBe('美林');
    for (const [name, id] of [['布洛芬混悬液', 'DEMO-V-101'], ['布洛芬混悬滴剂', 'DEMO-V-102'], ['布洛芬混悬液（美林）', 'DEMO-V-101']] as const) {
      const hit = resolveProductName(name, catalog);
      expect(hit.status, name).toBe('unique');
      expect(hit.status === 'unique' && hit.product.id).toBe(id);
      expect(stableIdOfName(name, catalog)).toBe(id);
    }
  });

  it('不做前缀、去括号或包含匹配', () => {
    for (const name of ['阿托', '阿托伐他汀钙片20mg', '托伐他汀', '希刻']) {
      expect(resolveProductName(name, catalog).status, name).toBe('unknown');
    }
  });

  it('只能按旧文本显示的历史记录：原值保留，不自动挂到任何品种', () => {
    for (const name of ['双黄连', '格华止', '酒石酸美托洛尔片', '瑞舒伐他汀钙片 10mg×7片', '']) {
      expect(resolveProductName(name, catalog).status, name).toBe('unknown');
      expect(displayNameOfName(name, catalog), name).toBe(name);
    }
  });

  it('任务 / 授权 / 拜访里的现有名称字符串全部能唯一对应（已有有效绑定不丢失）', () => {
    const names = [
      '阿托伐他汀钙片(20mg)', '二甲双胍缓释片(500mg)', '奥美拉唑肠溶胶囊(20mg)', '氨氯地平片(5mg)',
      '瑞舒伐他汀钙片(10mg)', '辛伐他汀片(20mg)', '希刻劳', '泰诺林',
      '阿托伐他汀钙片', '氨氯地平片', '奥美拉唑肠溶胶囊', '缬沙坦胶囊', '恩替卡韦分散片',
    ];
    for (const name of names) {
      expect(resolveProductName(name, catalog).status, name).toBe('unique');
    }
    expect(displayNamesOf(['阿托伐他汀钙片(20mg)', '希刻劳'], catalog)).toEqual(['阿托伐他汀钙片（立普妥）', '希刻劳']);
  });
});

function displayNamesOf(names: string[], cat: typeof catalog): string[] {
  return [...new Set(names.map((n) => displayNameOfName(n, cat)))];
}
