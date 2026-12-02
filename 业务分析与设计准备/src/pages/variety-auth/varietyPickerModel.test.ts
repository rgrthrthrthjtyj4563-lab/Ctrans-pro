/**
 * 品种授权选择器选项模型：一个品种的一个规格一行（通用名 规格 / 批准文号）、勾选与表单值互转、规格文字
 */
import { describe, expect, it } from 'vitest'
import { seedVarieties } from '../../data/mockData'
import { buildProductCatalog, withDemoOverlay, type ProductCatalog } from '../../data/productCatalog'
import type { Variety } from '../../types'
import {
  buildVarietyPickerOptions,
  selectionFrom,
  selectionToForm,
  specTextOf,
  varietySpecText,
} from './varietyPickerModel'

function spec(id: string, overrides: Partial<Variety>): Variety {
  return {
    id,
    genericName: '某药片',
    tradeName: '某商品名',
    approvalNo: '',
    applicableDept: '',
    dosageForm: '片剂',
    spec: '10mg',
    package: '6片/盒',
    unit: '盒',
    holder: '示例药厂',
    manufacturer: '示例药厂',
    validUntil: '',
    activePriceBookId: '',
    ...overrides,
  }
}

const baseIds = new Set(seedVarieties.map((v) => v.id))
const catalog: ProductCatalog = buildProductCatalog(withDemoOverlay(seedVarieties), seedVarieties)
const options = buildVarietyPickerOptions(catalog, baseIds)
const lipitor = options.filter((o) => o.value === '阿托伐他汀钙片')

describe('buildVarietyPickerOptions · 一个品种的一个规格一行', () => {
  it('立普妥 20mg 两种包装合成一行，10mg 另一行；主行只有通用名和规格，副行是批准文号', () => {
    expect(lipitor.map((o) => [o.label, o.approvalNo, o.specIds])).toEqual([
      ['阿托伐他汀钙片 20mg', '国药准字H20051408', ['V-001', 'DEMO-V-104']],
      ['阿托伐他汀钙片 10mg', '国药准字H20103482', ['DEMO-V-103']],
    ])
    expect(lipitor.every((o) => !o.disabled && o.note === undefined)).toBe(true)
    // 包装不显示，但仍可作为搜索关键词
    expect(lipitor[0]!.keywords).toEqual(['20mg', '7片/板×2板/盒', '国药准字H20051408', '7片/板×4板/盒'])
  })

  it('未进入授权 / 任务链档案的演示品种（仅叠加数据，如美林两条）不在授权下拉里出现', () => {
    expect(options.some((o) => o.label.includes('布洛芬'))).toBe(false)
    expect(options.some((o) => o.value.startsWith('DEMO-V-10'))).toBe(false)
    // 正式档案里的 22 个品种都在（立普妥按规格分成两行，所以总行数 = 21 + 2）
    expect(options).toHaveLength(seedVarieties.length + 1)
    expect(options.every((o) => !o.disabled)).toBe(true)
  })

  it('两条独立品种对应同一个旧登记名 → 都禁用并写明原因，不代选', () => {
    const dup = buildProductCatalog([
      spec('A-1', { tradeName: '某药片', approvalNo: '国药准字H20000001', spec: '5mg' }),
      spec('B-1', { tradeName: '某药片', approvalNo: '国药准字H20000002', spec: '5mg' }),
    ])
    const rows = buildVarietyPickerOptions(dup, new Set(['A-1', 'B-1']))
    expect(rows.map((o) => [o.value, o.disabled])).toEqual([['某药片', true], ['某药片', true]])
    expect(rows[0]!.note).toBe('与另一款药登记同名「某药片」，按名称登记无法区分，暂不可单独授权')
    // 各占一行，批准文号不同
    expect(rows.map((o) => [o.label, o.approvalNo])).toEqual([
      ['某药片 5mg', '国药准字H20000001'],
      ['某药片 5mg', '国药准字H20000002'],
    ])
  })

  it('档案没填规格 → 主行只有通用名；没填批准文号 → 副行为空', () => {
    const plain = buildProductCatalog([spec('A-1', { genericName: '独名药片', tradeName: '独名药片', spec: '', approvalNo: '' })])
    expect(buildVarietyPickerOptions(plain, new Set(['A-1']))[0]).toMatchObject({
      label: '独名药片', approvalNo: '', disabled: false, specIds: ['A-1'], keywords: ['6片/盒'],
    })
  })
})

describe('规格文字 · 清单 / 详情 / 提示能看出授权到了哪个规格', () => {
  it('按勾选的品规取规格去重；没记品规或档案里查不到返回空串', () => {
    expect(specTextOf(['V-001', 'DEMO-V-104'], catalog)).toBe('20mg')
    expect(specTextOf(['V-001', 'DEMO-V-103'], catalog)).toBe('20mg、10mg')
    expect(specTextOf(undefined, catalog)).toBe('')
    expect(specTextOf(['不存在'], catalog)).toBe('')
    expect(varietySpecText('阿托伐他汀钙片', '阿托伐他汀钙片（立普妥）', ['DEMO-V-103'], catalog)).toBe('阿托伐他汀钙片（立普妥） 10mg')
    expect(varietySpecText('阿托伐他汀钙片', '阿托伐他汀钙片（立普妥）', undefined, catalog)).toBe('阿托伐他汀钙片（立普妥）')
  })

  it('同一规格对应多个批准文号时附上文号，避免分不清', () => {
    const two = buildProductCatalog([
      spec('A-1', { tradeName: '某药片', approvalNo: '国药准字H20000001', spec: '5mg' }),
      spec('B-1', { tradeName: '某药片', approvalNo: '国药准字H20000002', spec: '5mg' }),
    ])
    expect(specTextOf(['A-1', 'B-1'], two)).toBe('5mg（国药准字H20000001）、5mg（国药准字H20000002）')
  })
})

describe('勾选的行 ↔ 表单值', () => {
  const [twenty, ten] = lipitor as [typeof lipitor[0], typeof lipitor[0]]

  it('勾一行：品种键 + 该行的品规档案 ID', () => {
    expect(selectionToForm([twenty!.id], options)).toEqual({ items: ['阿托伐他汀钙片'], itemSpecs: { 阿托伐他汀钙片: ['V-001', 'DEMO-V-104'] } })
  })

  it('同一品种勾两行：品种键只记一次，品规合并', () => {
    expect(selectionToForm([twenty!.id, ten!.id], options)).toEqual({
      items: ['阿托伐他汀钙片'],
      itemSpecs: { 阿托伐他汀钙片: ['V-001', 'DEMO-V-104', 'DEMO-V-103'] },
    })
  })

  it('表单值回勾选：按品规找回对应的行；没记品规的历史记录（整品种）全部行都勾上', () => {
    expect(selectionFrom(['阿托伐他汀钙片'], { 阿托伐他汀钙片: ['DEMO-V-103'] }, options)).toEqual([ten!.id])
    expect(selectionFrom(['阿托伐他汀钙片'], {}, options)).toEqual([twenty!.id, ten!.id])
    expect(selectionFrom(['阿托伐他汀钙片'], undefined, options)).toEqual([twenty!.id, ten!.id])
    expect(selectionFrom(['奥美拉唑肠溶胶囊'], undefined, options)).toHaveLength(1)
  })
})
