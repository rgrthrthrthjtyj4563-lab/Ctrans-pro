/**
 * 品种目录（稳定标识 + 唯一识别）——品种管理之外的页面共用。
 *
 * 三件事：
 * 1. 品种 = 「完整通用名（商品名）」口径下的一个药品；价目表按品种配置、不分规格。
 *    档案（Variety）是品规粒度（一条 = 一个规格），这里把「已确认归属同一品种」的品规
 *    归到一个稳定的产品 ID 下；没有确认关系的品规各自成一个品种，ID 直接取档案 ID。
 *    绝不按名称相同、名称前缀或去掉括号后的字符串推断归属。
 * 2. 业务数据里的品种仍是名称字符串（任务 / 授权 / 预算 / 拜访 / 结算）。识别名称时
 *    只接受「唯一命中」：命中多个品种 = 歧义，原样返回候选，由调用方保留原值并提示，
 *    不取第一条。
 * 3. 隔离演示数据（DEMO_SPEC_OVERLAY / CONFIRMED_SPEC_GROUPS）只在本目录内叠加，
 *    不写入 seedVarieties 与 TaskDataContext；任务链、授权链仍只认档案原有品规。
 */
import type { Variety } from '../types'
import { brandNameOf, legacySpecNameOf, matchesProductKeyword, productDisplayName, textKeyOf } from '../domain/productName'

// ─── 隔离演示数据 ───────────────────────────────────────────────────────────

const DEMO_HOLDER = '百益制药'

/**
 * 演示品规（与档案 Variety 同构）。批准文号除 10mg 立普妥沿用药监局联查演示记录外
 * 均为虚构演示值，不代表真实批文。
 */
export const DEMO_SPEC_OVERLAY: Variety[] = [
  {
    // 同厂两款「美林」之一：通用名不同、商品名相同
    id: 'DEMO-V-101', genericName: '布洛芬混悬液', tradeName: '美林', approvalNo: '国药准字H20260101',
    applicableDept: '儿科', dosageForm: '混悬剂', spec: '100ml:3g', package: '100ml/瓶', unit: '瓶',
    holder: DEMO_HOLDER, manufacturer: '百益制药', validUntil: '2028-12-31', activePriceBookId: '',
  },
  {
    id: 'DEMO-V-102', genericName: '布洛芬混悬滴剂', tradeName: '美林', approvalNo: '国药准字H20260102',
    applicableDept: '儿科', dosageForm: '混悬剂', spec: '15ml:0.6g', package: '15ml/瓶', unit: '瓶',
    holder: DEMO_HOLDER, manufacturer: '百益制药', validUntil: '2028-12-31', activePriceBookId: '',
  },
  {
    // 阿托伐他汀钙片（立普妥）10mg：与档案 V-001（20mg）同品种不同规格
    id: 'DEMO-V-103', genericName: '阿托伐他汀钙片', tradeName: '立普妥', approvalNo: '国药准字H20103482',
    applicableDept: '心血管内科', dosageForm: '片剂', spec: '10mg', package: '7片/盒', unit: '盒',
    holder: DEMO_HOLDER, manufacturer: '百益制药', validUntil: '2029-06-30', activePriceBookId: '',
  },
  {
    // 阿托伐他汀钙片（立普妥）20mg 的另一种包装：与 V-001 同规格、同批准文号，只是 28片/盒。
    // 授权下拉按「品种 × 规格 × 文号」分行，这条与 V-001 合并为同一行（归属登记见 CONFIRMED_SPEC_GROUPS）
    id: 'DEMO-V-104', genericName: '阿托伐他汀钙片', tradeName: '立普妥', approvalNo: '国药准字H20051408',
    applicableDept: '心血管内科', dosageForm: '片剂', spec: '20mg', package: '7片/板×4板/盒', unit: '盒',
    holder: DEMO_HOLDER, manufacturer: '百益制药', validUntil: '2028-12-31', activePriceBookId: '',
  },
]

/** 已确认归属同一品种的品规清单（显式登记，不靠名称推断） */
export interface ConfirmedSpecGroup {
  /** 品种稳定 ID */
  productId: string
  /** 品种级商品名（档案 V-001 的商品名字段是旧数据「通用名(规格)」，真实商品名以本登记为准） */
  brand: string
  /** 归属该品种的品规档案 ID */
  specIds: string[]
  /** 确认依据，供复核 */
  basis: string
}

export const CONFIRMED_SPEC_GROUPS: ConfirmedSpecGroup[] = [
  {
    productId: 'PD-ATORVA-LIPITOR',
    brand: '立普妥',
    specIds: ['V-001', 'DEMO-V-103', 'DEMO-V-104'],
    basis: 'V-001（20mg，国药准字H20051408）与药监局联查记录 NMPA-ATV-20 批准文号一致；NMPA-ATV-10（10mg）与之同通用名、同商品名；DEMO-V-104 与 V-001 同规格、同批准文号，仅包装不同（28片/盒）',
  },
]

/** 把演示品规叠加到档案上（同 ID 以档案为准；不修改入参） */
export function withDemoOverlay(archive: readonly Variety[]): Variety[] {
  const seen = new Set(archive.map((v) => v.id))
  return [...archive, ...DEMO_SPEC_OVERLAY.filter((v) => !seen.has(v.id))]
}

// ─── 品种目录 ───────────────────────────────────────────────────────────────

export interface Product {
  /** 品种稳定 ID：确认归属组用组 ID，否则为品规档案 ID */
  id: string
  genericName: string
  /** 真正的商品名（已排除「通用名(规格)」旧写法）；无商品名为空串 */
  tradeName: string
  /** 「完整通用名（商品名）」 */
  displayName: string
  /** 归属该品种的品规档案 ID */
  specIds: string[]
  specs: Variety[]
  /** 是否由多个品规确认归属成组 */
  grouped: boolean
  /** 品种稳定 ID 只在演示叠加里存在（任务链 / 授权链的档案中没有它） */
  demoOnly: boolean
}

export interface ProductCatalog {
  products: Product[]
  specById: Map<string, Variety>
  productOfSpec: Map<string, Product>
  /** 同一显示名对应多个品种时需要补充批准文号等可核对信息 */
  sharedDisplayNames: Set<string>
}

function singleProduct(spec: Variety, demoOnly: boolean): Product {
  return {
    id: spec.id,
    genericName: (spec.genericName ?? '').trim(),
    tradeName: brandNameOf(spec),
    displayName: productDisplayName(spec),
    specIds: [spec.id],
    specs: [spec],
    grouped: false,
    demoOnly,
  }
}

/**
 * 由档案构建品种目录。archive 为「档案原值 + 演示叠加」时，用 baseArchive 标注哪些品规
 * 属于任务链 / 授权链真正认识的档案。
 */
export function buildProductCatalog(archive: readonly Variety[], baseArchive: readonly Variety[] = archive): ProductCatalog {
  const specById = new Map<string, Variety>()
  for (const spec of archive) if (spec?.id && !specById.has(spec.id)) specById.set(spec.id, spec)
  const baseIds = new Set(baseArchive.map((v) => v.id))

  const products: Product[] = []
  const claimed = new Set<string>()
  for (const group of CONFIRMED_SPEC_GROUPS) {
    const members = group.specIds.map((id) => specById.get(id)).filter((s): s is Variety => !!s)
    // 登记的品规不齐或通用名不一致 → 不成组（不猜）
    if (members.length < 2) continue
    if (new Set(members.map((m) => textKeyOf(m.genericName))).size !== 1) continue
    members.forEach((m) => claimed.add(m.id))
    const demoOnly = members.every((m) => !baseIds.has(m.id))
    const genericName = (members[0].genericName ?? '').trim()
    products.push({
      id: group.productId,
      genericName,
      tradeName: group.brand,
      displayName: productDisplayName({ genericName, tradeName: group.brand }),
      specIds: members.map((m) => m.id),
      specs: members,
      grouped: true,
      demoOnly,
    })
  }
  for (const spec of specById.values()) {
    if (!claimed.has(spec.id)) products.push(singleProduct(spec, !baseIds.has(spec.id)))
  }

  const productOfSpec = new Map<string, Product>()
  products.forEach((p) => p.specIds.forEach((id) => productOfSpec.set(id, p)))
  const nameCount = new Map<string, number>()
  products.forEach((p) => nameCount.set(textKeyOf(p.displayName), (nameCount.get(textKeyOf(p.displayName)) ?? 0) + 1))
  const sharedDisplayNames = new Set([...nameCount.entries()].filter(([, n]) => n > 1).map(([k]) => k))
  return { products, specById, productOfSpec, sharedDisplayNames }
}

/**
 * 业务授权（cooperationModel）现行按名称登记的键：与既有存储 / TaskDataContext 的
 * tradeName.startsWith 口径保持一致。只在品种的全部「在档品规」归一到同一个键时返回；
 * 没有在档品规（仅演示叠加）或多规格的键不一致时返回 null —— 调用方不得代选。
 */
export function legacyAuthKeyOf(product: Product, baseIds: ReadonlySet<string>): string | null {
  const keys = new Set<string>()
  for (const spec of product.specs) {
    if (!baseIds.has(spec.id)) continue
    const generic = (spec.genericName ?? '').trim()
    keys.add(generic && (spec.tradeName ?? '').startsWith(generic) ? generic : (spec.tradeName ?? '').trim())
  }
  return keys.size === 1 ? [...keys][0] : null
}

/** 选项文字：显示名；同名品种补充批准文号以便核对 */
export function productOptionLabel(product: Product, catalog: ProductCatalog): string {
  if (!catalog.sharedDisplayNames.has(textKeyOf(product.displayName))) return product.displayName;
  const approvals = product.specs.map((s) => s.approvalNo).filter(Boolean);
  return approvals.length ? `${product.displayName}（${approvals.join('/')}）` : `${product.displayName}（档案 ${product.specIds.join('/')}）`
}

/** 关键词是否命中品种：通用名 / 商品名 / 显示名 / 规格 / 包装 / 批准文号任一包含关键词 */
export function productMatchesKeyword(product: Product, keyword: string): boolean {
  return matchesProductKeyword(
    { genericName: product.genericName, tradeName: product.tradeName },
    keyword,
    [
      product.displayName,
      ...product.specs.flatMap((s) => [(s.spec ?? '').trim(), (s.package ?? '').trim(), (s.approvalNo ?? '').trim(), legacySpecNameOf(s)]),
    ],
  )
}

// ─── 名称 → 品种（唯一命中才算数） ──────────────────────────────────────────

export type NameResolution =
  | { status: 'unique'; product: Product; specs: Variety[]; matchedBy: NameMatchStep }
  /** 命中多个品种：调用方必须保留原值，不得取第一条 */
  | { status: 'ambiguous'; candidates: Product[]; matchedBy: NameMatchStep }
  /** 档案里没有：只能按旧文本显示 */
  | { status: 'unknown' }

export type NameMatchStep = 'tradeName' | 'genericName' | 'displayName' | 'specName'

/**
 * 识别业务数据里的品种名称。逐步收紧，任一步唯一命中即返回：
 * 商品名精确 → 通用名精确 → 显示名精确 → 「通用名(规格)」旧写法（规格取档案独立字段，括号全半角、空格均兼容）。
 * 不做前缀、包含、去括号匹配。
 */
export function resolveProductName(name: string, catalog: ProductCatalog): NameResolution {
  const key = textKeyOf(name)
  if (!key) return { status: 'unknown' }
  const specs = [...catalog.specById.values()]
  const finish = (matched: Variety[], matchedBy: NameMatchStep): NameResolution => {
    const hits = [...new Set(matched.map((s) => catalog.productOfSpec.get(s.id)?.id).filter(Boolean))]
    if (hits.length === 1) {
      const product = catalog.products.find((p) => p.id === hits[0])!
      return { status: 'unique', product, specs: matched.filter((s) => product.specIds.includes(s.id)), matchedBy }
    }
    if (hits.length > 1) return { status: 'ambiguous', candidates: hits.map((id) => catalog.products.find((p) => p.id === id)!), matchedBy }
    return { status: 'unknown' }
  }
  const specNameHit = (s: Variety): boolean => {
    const legacy = legacySpecNameOf(s)
    const wide = legacy.replace(/\(|\)/g, (c) => (c === '(' ? '（' : '）'))
    return (!!legacy && textKeyOf(legacy) === key) || (!!wide && textKeyOf(wide) === key)
  }
  const steps: Array<[NameMatchStep, Variety[]]> = [
    ['tradeName', specs.filter((s) => textKeyOf(s.tradeName) === key)],
    ['genericName', specs.filter((s) => textKeyOf(s.genericName) === key)],
    // 显示名按品种比对（确认归属组的显示名 = 通用名 + 组登记的商品名，单个品规字段推不出）
    ['displayName', catalog.products.filter((p) => textKeyOf(p.displayName) === key).flatMap((p) => p.specs)],
    ['specName', specs.filter(specNameHit)],
  ]
  for (const [step, matched] of steps) {
    if (matched.length) return finish(matched, step)
  }
  return { status: 'unknown' }
}

/** 名称的统一显示文本：唯一命中用品种显示名；歧义或未知保留原值 */
export function displayNameOfName(name: string, catalog: ProductCatalog): string {
  const resolution = resolveProductName(name, catalog)
  return resolution.status === 'unique' ? resolution.product.displayName : (name ?? '')
}

export function displayNamesOf(names: readonly (string | undefined)[], catalog: ProductCatalog): string[] {
  return [...new Set(names.map((n) => displayNameOfName(n ?? '', catalog)).filter(Boolean))]
}

/**
 * 名称 → 可保存、可匹配的稳定键（供按名称存储的页面数据使用）。
 * 只在唯一命中时返回品种 ID；歧义 / 未知返回 null，调用方应保留原值。
 */
export function stableIdOfName(name: string, catalog: ProductCatalog): string | null {
  const resolution = resolveProductName(name, catalog)
  return resolution.status === 'unique' ? resolution.product.id : null
}

/** 待核对名称：歧义命中的候选说明（用于页面提示与交付清单） */
export function ambiguityNoteOf(name: string, catalog: ProductCatalog): string {
  const resolution = resolveProductName(name, catalog)
  if (resolution.status !== 'ambiguous') return ''
  return `「${name}」对应 ${resolution.candidates.length} 个品种：${resolution.candidates.map((p) => productOptionLabel(p, catalog)).join('、')}`
}

/**
 * 名称 → 显示名 的替换表（长名称优先；仅唯一命中的名称）。显示名自身也登记为「原样保留」，
 * 单趟匹配时整段显示名先于其组成部分被消费，不会被二次替换。
 */
const displayKeyCache = new WeakMap<ProductCatalog, Array<[string, string]>>()
function displayKeysOf(catalog: ProductCatalog): Array<[string, string]> {
  let keys = displayKeyCache.get(catalog)
  if (!keys) {
    const pairs = new Map<string, string>()
    for (const product of catalog.products) {
      if (product.displayName) pairs.set(product.displayName, product.displayName)
      for (const spec of product.specs) {
        for (const name of [spec.tradeName, spec.genericName]) {
          const value = (name ?? '').trim()
          if (value.length < 2 || pairs.has(value)) continue
          const hit = resolveProductName(value, catalog)
          if (hit.status === 'unique' && hit.product.displayName !== value) pairs.set(value, hit.product.displayName)
        }
      }
    }
    keys = [...pairs.entries()].sort((a, b) => b[0].length - a[0].length)
    displayKeyCache.set(catalog, keys)
  }
  return keys
}

export function replaceProductNames(text: string, catalog: ProductCatalog): string {
  const keys = displayKeysOf(catalog)
  if (!keys.length || !text) return text ?? ''
  const labels = new Map(keys)
  // 单趟匹配：各名称只被消费一次，替换进去的显示名不会被再次替换
  const pattern = new RegExp(
    `(?<![\\u3400-\\u9fffA-Za-z0-9])(?:${keys.map(([key]) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\u3400-\\u9fffA-Za-z0-9(（])`,
    'g',
  )
  return text.replace(pattern, (matched) => labels.get(matched) ?? matched)
}
