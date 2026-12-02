/**
 * 品种文字统一口径：「通用名 规格」；悬浮 / 详情带批准文号；不显示商品名、包装
 */
import { describe, expect, it } from 'vitest'
import { seedVarieties } from '../data/mockData'
import { buildProductCatalog, withDemoOverlay } from '../data/productCatalog'
import { hoverLineOf, lineOf, specTextOf, varietyHoverOfName, varietyLineOfName, varietyLineOfProduct } from './varietyLine'

const catalog = buildProductCatalog(withDemoOverlay(seedVarieties), seedVarieties)

describe('varietyLineOfName · 名称 → 「通用名 规格」', () => {
  it('名称带规格（旧写法「通用名(规格)」）→ 只列该规格；只到品种的名称 → 列全部规格', () => {
    expect(varietyLineOfName('阿托伐他汀钙片(20mg)', catalog)).toBe('阿托伐他汀钙片 20mg')
    expect(varietyLineOfName('阿托伐他汀钙片', catalog)).toBe('阿托伐他汀钙片 20mg、10mg')
    expect(varietyLineOfName('希刻劳', catalog)).toBe('希刻劳 250mg')
  })

  it('不显示商品名和包装', () => {
    expect(varietyLineOfName('立普妥', catalog)).not.toContain('立普妥')
    expect(varietyLineOfName('阿托伐他汀钙片(20mg)', catalog)).not.toContain('片/板')
  })

  it('传了勾选的品规就只看这些品规（授权记录记到规格）', () => {
    expect(varietyLineOfName('阿托伐他汀钙片', catalog, ['DEMO-V-103'])).toBe('阿托伐他汀钙片 10mg')
    expect(varietyLineOfName('阿托伐他汀钙片', catalog, ['V-001', 'DEMO-V-104'])).toBe('阿托伐他汀钙片 20mg')
  })

  it('歧义 / 档案未收录的名称保留原文本', () => {
    expect(varietyLineOfName('美林', catalog)).toBe('美林')
    expect(varietyLineOfName('档案里没有的药', catalog)).toBe('档案里没有的药')
  })
})

describe('varietyHoverOfName · 悬浮 / 详情带批准文号', () => {
  it('「通用名 规格（批准文号）」；同规格不同文号时规格后附文号', () => {
    expect(varietyHoverOfName('希刻劳', catalog)).toBe('希刻劳 250mg（国药准字H20051409）')
    expect(varietyHoverOfName('阿托伐他汀钙片', catalog)).toBe('阿托伐他汀钙片 20mg、10mg（国药准字H20051408、国药准字H20103482）')
    expect(specTextOf([
      { spec: '5mg', approvalNo: '国药准字H20000001' },
      { spec: '5mg', approvalNo: '国药准字H20000002' },
    ])).toBe('5mg（国药准字H20000001）、5mg（国药准字H20000002）')
  })

  it('档案没填规格 / 批准文号时的兜底', () => {
    expect(lineOf('某药片', [{ spec: '', approvalNo: '' }])).toBe('某药片')
    expect(hoverLineOf('某药片', [{ spec: '5mg', approvalNo: '' }])).toBe('某药片 5mg')
    expect(lineOf('', [])).toBe('—')
  })

  it('品种（全部品规）的文字与按名称取全部规格一致', () => {
    const lipitor = catalog.products.find((p) => p.id === 'PD-ATORVA-LIPITOR')!
    expect(varietyLineOfProduct(lipitor)).toBe(varietyLineOfName('阿托伐他汀钙片', catalog))
  })
})
