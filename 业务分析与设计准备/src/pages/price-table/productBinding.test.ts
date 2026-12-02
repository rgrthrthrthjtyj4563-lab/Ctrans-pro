import { describe, expect, it } from 'vitest';
import { seedVarieties } from '../../data/mockData';
import { buildProductCatalog, stableIdOfName, withDemoOverlay } from '../../data/productCatalog';
import { makeInitialPriceLists, SEED_BOUND_PRODUCT_IDS } from './data';
import {
  generalCoveredProductIds,
  matchPriceProduct,
  migrateProductRefs,
  occupiedProductIds,
  priceListForProduct,
  priceListForSpec,
  specNoteOf,
  specRowsOf,
  toPriceProducts,
} from './productBinding';

const catalog = buildProductCatalog(withDemoOverlay(seedVarieties), seedVarieties);
const products = toPriceProducts(catalog);
const byId = (id: string) => products.find((p) => p.id === id)!;
const resolveName = (name: string) => stableIdOfName(name, catalog);

type List = { id: string; name: string; scope: 'general' | 'products'; products?: string[]; legacyProducts?: string[] };

describe('品种文字：通用名 规格（与品种授权同一口径，不显示商品名 / 包装）', () => {
  it('标签是「通用名 规格」，悬浮文字带批准文号', () => {
    expect(byId('PD-ATORVA-LIPITOR').displayName).toBe('阿托伐他汀钙片 20mg、10mg');
    expect(byId('PD-ATORVA-LIPITOR').hoverName).toBe('阿托伐他汀钙片 20mg、10mg（国药准字H20051408、国药准字H20103482）');
    expect(byId('V-002').displayName).toBe('二甲双胍缓释片 500mg');
    expect(byId('V-021').displayName).toBe('希刻劳 250mg');
  });

  it('选品行按 品种 × 规格 × 文号 分行：20mg 两种包装合成一行，10mg 另一行；包装不显示但可搜索', () => {
    const rows = specRowsOf(byId('PD-ATORVA-LIPITOR'));
    expect(rows.map((r) => [r.label, r.approvalNo])).toEqual([
      ['阿托伐他汀钙片 20mg', '国药准字H20051408'],
      ['阿托伐他汀钙片 10mg', '国药准字H20103482'],
    ]);
    expect(rows[0]!.searchText).toContain('7片/板×4板/盒');
    expect(specRowsOf(byId('V-021')).map((r) => r.label)).toEqual(['希刻劳 250mg']);
  });
});

describe('价目表按品种稳定 ID 绑定（不分规格）', () => {
  it('预置价目表直接绑定档案 ID', () => {
    expect(SEED_BOUND_PRODUCT_IDS).toEqual(['V-021', 'V-022']);
    const lists = makeInitialPriceLists();
    expect(lists.find((pl) => pl.scope === 'products')!.products).toEqual(['V-021', 'V-022']);
    expect(lists.find((pl) => pl.scope === 'products')!.legacyProducts).toBeUndefined();
  });

  it('只给布洛芬混悬滴剂绑定专用价目表：滴剂命中专用表，混悬液仍走通用表，两款互不占用', () => {
    const lists: List[] = [
      { id: 'pl_general', name: '通用价目表', scope: 'general', products: [] },
      { id: 'pl_drops', name: '布洛芬混悬滴剂（美林）价目表', scope: 'products', products: ['DEMO-V-102'] },
    ];
    expect([...occupiedProductIds(lists).keys()]).toEqual(['DEMO-V-102']);
    expect(generalCoveredProductIds(products, lists)).toContain('DEMO-V-101');
    expect(generalCoveredProductIds(products, lists)).not.toContain('DEMO-V-102');
    expect(priceListForProduct('DEMO-V-101', lists)).toMatchObject({ id: 'pl_general', via: 'general' });
    expect(priceListForProduct('DEMO-V-102', lists)).toMatchObject({ id: 'pl_drops', via: 'dedicated' });
    // 按规格（品规档案 ID）查，结论与按品种查一致
    expect(priceListForSpec('DEMO-V-101', catalog, lists)).toMatchObject({ id: 'pl_general' });
    expect(priceListForSpec('DEMO-V-102', catalog, lists)).toMatchObject({ id: 'pl_drops' });
  });

  it('立普妥 10mg / 20mg（20mg 两种包装）是同一品种：只占一个绑定，各规格查到同一张表', () => {
    const lists: List[] = [
      { id: 'pl_general', name: '通用价目表', scope: 'general', products: [] },
      { id: 'pl_lipitor', name: '阿托伐他汀钙片（立普妥）价目表', scope: 'products', products: ['PD-ATORVA-LIPITOR'] },
    ];
    expect(byId('PD-ATORVA-LIPITOR').specs.map((s) => s.spec).sort()).toEqual(['10mg', '20mg', '20mg']);
    expect(specNoteOf(byId('PD-ATORVA-LIPITOR'))).toBe('20mg（国药准字H20051408）、10mg（国药准字H20103482）');
    expect(priceListForSpec('V-001', catalog, lists)).toMatchObject({ id: 'pl_lipitor', via: 'dedicated' });
    expect(priceListForSpec('DEMO-V-103', catalog, lists)).toMatchObject({ id: 'pl_lipitor', via: 'dedicated' });
    expect(priceListForSpec('DEMO-V-104', catalog, lists)).toMatchObject({ id: 'pl_lipitor', via: 'dedicated' });
    expect([...occupiedProductIds(lists).keys()]).toEqual(['PD-ATORVA-LIPITOR']);
  });

  it('选品搜索：搜「美林」命中两款，搜完整通用名各命中一款', () => {
    const hits = (kw: string) => products.filter((p) => matchPriceProduct(p, kw)).map((p) => p.id);
    expect(hits('美林').sort()).toEqual(['DEMO-V-101', 'DEMO-V-102']);
    expect(hits('布洛芬混悬液')).toEqual(['DEMO-V-101']);
    expect(hits('布洛芬混悬滴剂')).toEqual(['DEMO-V-102']);
    expect(hits('立普妥')).toEqual(['PD-ATORVA-LIPITOR']);
    expect(hits('H20051408')).toEqual(['PD-ATORVA-LIPITOR']);
    expect(hits('阿托伐他汀钙片(20mg)')).toEqual(['PD-ATORVA-LIPITOR']);
  });
});

describe('旧绑定兼容：唯一命中才迁移，歧义 / 未知保留原值', () => {
  it('按名称保存的旧记录 → 稳定 ID；对不上的名称进 legacyProducts', () => {
    const migrated = migrateProductRefs(['希刻劳', '泰诺林', '美林', '布洛芬', '奥美拉唑', 'V-021'], products, resolveName);
    expect(migrated.productIds).toEqual(['V-021', 'V-022']);
    expect(migrated.legacy).toEqual(['美林', '布洛芬', '奥美拉唑']);
  });

  it('已经是稳定 ID 的记录原样保留（刷新后不丢）', () => {
    const migrated = migrateProductRefs(['DEMO-V-102', 'PD-ATORVA-LIPITOR', 'DEMO-V-102'], products, resolveName);
    expect(migrated.productIds).toEqual(['DEMO-V-102', 'PD-ATORVA-LIPITOR']);
    expect(migrated.legacy).toEqual([]);
  });

  it('「美林」歧义时不自动挂到任何一款', () => {
    expect(resolveName('美林')).toBeNull();
    const migrated = migrateProductRefs(['美林'], products, resolveName);
    expect(migrated.productIds).toEqual([]);
    expect(migrated.legacy).toEqual(['美林']);
  });
});
