// 统一价目表维护（强兜底方案A版）—— 业务元数据、字典与初始演示数据

export type SchemeMode = 'tier' | 'region' | 'city';
export type PricingMode = 'uniform' | 'conditional';
export type PayConfig =
  | { mode: 'none' }
  | { mode: 'fixed'; value: number | string }
  | { mode: 'formula'; expr: string };

export interface ConditionItem {
  field: string;
  op: string;
  value: string | number | string[];
}

export interface PriceRule {
  id: string;
  isFallback: boolean;
  filters: ConditionItem[][];
  pub: PayConfig;
  priv: PayConfig;
}

export interface GeoBand {
  id: string;
  name: string;
  factor: number;
  cities: string[];
}

export interface ServiceDef {
  id: string;
  group: string;
  name: string;
  unit: string;
  bizType: string;
}

export interface StandardRef {
  serviceId: string;
  ruleId: string;
}

export interface PriceListProfile {
  id: string;
  clientId: string;
  name: string;
  scope: 'general' | 'products';
  /**
   * 专用价目表绑定的品种：存品种稳定 ID（见 productBinding.ts）。
   * 旧版本这里存的是名称字符串，读取时经 migrateProductRefs 迁移：唯一命中 → ID，
   * 歧义 / 档案里没有的名称原样挪到 legacyProducts。
   */
  products: string[];
  /** 待核对的旧名称绑定（按名称保存且无法唯一对应到品种；原值保留，不参与品种占用判断） */
  legacyProducts?: string[];
  updatedAt: string;
  inUseTasks: number;
  customServices: ServiceDef[];
  standards: Record<string, StandardRef>;
  serviceModes?: Record<string, PricingMode>;
  mode: SchemeMode;
  bands: Record<SchemeMode, GeoBand[]>;
  rules: Record<string, PriceRule[]>;
}

export interface PriceTableDB {
  activeListId: string | null;
  priceLists: PriceListProfile[];
}

export interface FieldSpec {
  app: string;
  name: string;
  type: 'enum' | 'number' | 'band';
  options?: string[];
  unit?: string;
  sample?: number;
}

export interface BizProfile {
  filters: string[];
  numbers: string[];
  defaultFilter: ConditionItem | null;
  aiPlaceholder: string;
  aiSamples: string[];
}

export interface FormulaFnDoc {
  name: string;
  label: string;
  syntax: string;
  desc: string;
  example: string;
}

/* ==================== 1. 全量清洗后的固定业务大类与字段元数据 ==================== */
export const domains = [
  {
    name: '推广服务业务',
    categories: [
      '医院拜访', '义诊', '会议', '商业拜访', '药房拜访', '问卷调查',
      '医院信息调研', '竞品调研', '品种准入', '药店调研', '跟台服务',
      '医院协访', '月度推广计划', '科室信息调研', '流向统计',
      '药房协访', '商业调研', '随访', '库存信息收集',
    ],
  },
  {
    name: '调研收集与分析报告业务',
    categories: [
      '问卷调研分析报告', '药事报告', '市场容量调研报告', '竞品分析调研报告',
      '流向信息分析报告', '市场环境分析报告', '市场推广策略', '问卷设计',
      '准入潜力评估', '终端产品使用调研', '政策调研报告', '库存信息分析报告',
    ],
  },
];

export const initialServices: ServiceDef[] = [
  /* 医院拜访 */
  { id: 'academic', group: '医院拜访', name: '学术拜访', unit: '次', bizType: 'hospitalVisit' },
  { id: 'home', group: '医院拜访', name: '上门日常拜访', unit: '次', bizType: 'hospitalVisit' },
  { id: 'online', group: '医院拜访', name: '网络日常拜访', unit: '次', bizType: 'hospitalVisit' },
  { id: 'research', group: '医院拜访', name: '信息收集和调研', unit: '次', bizType: 'hospitalVisit' },
  { id: 'follow', group: '医院拜访', name: '跟踪巡访服务', unit: '次', bizType: 'hospitalVisit' },
  { id: 'third', group: '医院拜访', name: '第三终端服务', unit: '次', bizType: 'hospitalVisit' },

  /* 义诊 & 会议（公式核心业务） */
  { id: 'freeClinic', group: '义诊', name: '义诊服务', unit: '场', bizType: 'clinic' },
  { id: 'meeting', group: '会议', name: '科室会议', unit: '场', bizType: 'meeting' },
  { id: 'academyMeeting', group: '会议', name: '院内学术会', unit: '场', bizType: 'meeting' },

  /* 商业 / 药房 / 问卷（由适用条件字段筛选） */
  { id: 'commerce', group: '商业拜访', name: '商业拜访', unit: '次', bizType: 'commerceVisit' },
  { id: 'pharmacy', group: '药房拜访', name: '药房拜访', unit: '次', bizType: 'pharmacyVisit' },
  { id: 'surveyStd', group: '问卷调查', name: '问卷调研', unit: '份', bizType: 'survey' },
  { id: 'surveyUrgent', group: '问卷调查', name: '问卷调研-加急', unit: '份', bizType: 'survey' },

  /* 其他条件筛选类业务 */
  { id: 'hospitalSurvey', group: '医院信息调研', name: '医院信息调研', unit: '次', bizType: 'hospitalInfoSurvey' },
  { id: 'competitorSurvey', group: '竞品调研', name: '竞品调研', unit: '次', bizType: 'hospitalGradeOnly' },
  { id: 'productAccess', group: '品种准入', name: '品种准入', unit: '次', bizType: 'productAccess' },
  { id: 'drugstoreSurvey', group: '药店调研', name: '药店调研', unit: '次', bizType: 'drugstoreSurvey' },
  { id: 'surgeryAssist', group: '跟台服务', name: '跟台服务', unit: '次', bizType: 'hospitalGradeOnly' },
  { id: 'hospitalCoVisit', group: '医院协访', name: '医院协访', unit: '次', bizType: 'hospitalGradeOnly' },
  { id: 'monthlyPlan', group: '月度推广计划', name: '月度推广计划', unit: '份', bizType: 'monthlyPlan' },

  /* 推广类无条件一口价（默认全部适用，随时可按需加条件） */
  { id: 'deptSurvey', group: '科室信息调研', name: '科室信息调研', unit: '次', bizType: 'flat' },
  { id: 'flowStat', group: '流向统计', name: '流向统计', unit: '次', bizType: 'flat' },
  { id: 'pharmacyCoVisit', group: '药房协访', name: '药房协访', unit: '次', bizType: 'flat' },
  { id: 'commResearch', group: '商业调研', name: '商业调研', unit: '次', bizType: 'flat' },
  { id: 'followUp', group: '随访', name: '随访服务', unit: '次', bizType: 'flat' },
  { id: 'inventory', group: '库存信息收集', name: '库存信息收集', unit: '条', bizType: 'flat' },

  /* 调研收集与分析报告业务 */
  { id: 'surveyReport', group: '问卷调研分析报告', name: '问卷调研分析报告', unit: '份', bizType: 'surveyReport' },
  { id: 'pharmaReport', group: '药事报告', name: '药事报告', unit: '份', bizType: 'flat' },
  { id: 'marketCapReport', group: '市场容量调研报告', name: '市场容量调研报告', unit: '份', bizType: 'flat' },
  { id: 'compAnalysisReport', group: '竞品分析调研报告', name: '竞品分析调研报告', unit: '份', bizType: 'flat' },
  { id: 'flowAnalysisReport', group: '流向信息分析报告', name: '流向信息分析报告', unit: '份', bizType: 'flat' },
  { id: 'report', group: '市场环境分析报告', name: '市场环境分析报告', unit: '份', bizType: 'flat' },
  { id: 'marketStrategy', group: '市场推广策略', name: '市场推广策略', unit: '份', bizType: 'flat' },
  { id: 'surveyDesign', group: '问卷设计', name: '问卷设计', unit: '份', bizType: 'flat' },
  { id: 'accessEval', group: '准入潜力评估', name: '准入潜力评估', unit: '份', bizType: 'flat' },
  { id: 'terminalReport', group: '终端产品使用调研', name: '终端产品使用调研', unit: '份', bizType: 'flat' },
  { id: 'policyReport', group: '政策调研报告', name: '政策调研报告', unit: '份', bizType: 'flat' },
  { id: 'stockAnalysisReport', group: '库存信息分析报告', name: '库存信息分析报告', unit: '份', bizType: 'flat' },
];

/* 全站统一标准字典 */
export const hospitals = ['三级甲等', '三级乙等', '二级甲等', '二级乙等', '一级', '社区', '民营', '未分级'];
export const audiences = ['医生', '患者', '商业公司'];
export const commerceTypes = ['商务服务', '商业信息收集和调研', '商业库存信息收集'];
export const pharmacyTitles = ['执业药师', '非执业药师'];
export const promoLevels = ['省级', '地区级', '医院级'];
export const orgTypes = ['医院', '诊所', '药房'];
export const drugstoreModes = ['自主经营', '加盟经营'];
export const reportTypes = ['问卷调研分析报告', '满意度市场调研报告', '知名度市场调研报告'];

export const initialCities: Record<string, string> = {
  北京: '一线', 上海: '一线', 广州: '一线', 深圳: '一线',
  杭州: '新一线', 成都: '新一线', 武汉: '新一线',
  大连: '二线', 济南: '二线',
  徐州: '三线', 保定: '四线', 赤峰: '五线',
};
export const initialRegions: Record<string, string> = {
  北京: '华北', 保定: '华北', 赤峰: '华北',
  上海: '华东', 杭州: '华东', 济南: '华东', 徐州: '华东',
  广州: '华南', 深圳: '华南',
  成都: '西南', 武汉: '华中', 大连: '东北',
};
export const cityNames = Object.keys(initialCities);
export const schemes: Record<SchemeMode, string> = {
  tier: '城市等级（标准模板）',
  region: '销售大区',
  city: '具体城市',
};
export const currentTenantId = 'A';

export const fieldCatalog: Record<string, FieldSpec> = {
  'visit.hospitalGrade': { app: '医院主数据', name: '医院等级', type: 'enum', options: hospitals },
  'visit.visitMethod': { app: '拜访记录', name: '拜访方式', type: 'enum', options: ['上门', '电话', '线上'] },
  'visit.minutes': { app: '拜访记录', name: '拜访时长', type: 'number', unit: '分钟', sample: 35 },

  'commerce.category': { app: '拜访记录', name: '拜访类别', type: 'enum', options: commerceTypes },
  'pharmacy.title': { app: '药房客户关系', name: '职务', type: 'enum', options: pharmacyTitles },

  'clinic.expertCount': { app: '义诊记录', name: '专家数量', type: 'number', unit: '人', sample: 2 },
  'clinic.nurseCount': { app: '义诊记录', name: '医护人次', type: 'number', unit: '人次', sample: 5 },
  'clinic.serviceCount': { app: '义诊记录', name: '服务人次', type: 'number', unit: '人次', sample: 80 },

  'meeting.people': { app: '会议记录', name: '参会人数', type: 'number', unit: '人', sample: 30 },

  'survey.audience': { app: '问卷记录', name: '填写对象', type: 'enum', options: audiences },
  'report.category': { app: '问卷调研分析报告', name: '报告类别', type: 'enum', options: reportTypes },

  'plan.level': { app: '月度推广计划', name: '推广级别', type: 'enum', options: promoLevels },
  'access.orgType': { app: '品种准入记录', name: '机构类型', type: 'enum', options: orgTypes },
  'drugstore.mode': { app: '药店调研数据', name: '经营模式', type: 'enum', options: drugstoreModes },

  'geo.band': { app: '地域模板', name: '地域档位', type: 'band' },
  'geo.city': { app: '对象主体', name: '所在城市', type: 'enum', options: cityNames },
  'geo.factor': { app: '地域模板', name: '档位系数', type: 'number', unit: '', sample: 1.2 },
};

export const bizFieldProfile: Record<string, BizProfile> = {
  hospitalVisit: {
    filters: ['visit.hospitalGrade', 'visit.visitMethod', 'geo.band', 'geo.city', 'visit.minutes'],
    numbers: ['visit.minutes', 'geo.factor'],
    defaultFilter: { field: 'visit.hospitalGrade', op: 'eq', value: '三级甲等' },
    aiPlaceholder: '例如：基础 500 元，拜访时长超过 30 分钟每分钟加 5 元，最高 800 元',
    aiSamples: [
      '基础 500 元，超过 30 分钟每分钟加 5 元',
      '拜访时长满 30 分钟付 600 元，否则付 480 元',
      '标准 500 元乘以档位系数，保留整数',
    ],
  },
  clinic: {
    filters: ['geo.band', 'geo.city', 'clinic.expertCount', 'clinic.nurseCount', 'clinic.serviceCount'],
    numbers: ['clinic.expertCount', 'clinic.nurseCount', 'clinic.serviceCount', 'geo.factor'],
    defaultFilter: null,
    aiPlaceholder: '例如：专家每人 500 元，医护每人 200 元，义诊服务对象每人 10 元',
    aiSamples: [
      '专家每人 500 元，医护每人 200 元，服务人次每人 10 元',
      '专家 150 元每人，医护 60 元每人，服务人次 3 元每人',
      '专家 600 元每人加医护 250 元每人，封顶 5000 元',
    ],
  },
  meeting: {
    filters: ['visit.hospitalGrade', 'geo.band', 'geo.city', 'meeting.people'],
    numbers: ['meeting.people', 'geo.factor'],
    defaultFilter: { field: 'geo.band', op: 'eq', value: '' },
    aiPlaceholder: '例如：基础 10000 元，参会人数超过 20 人后每人加收 500 元',
    aiSamples: [
      '基础 10000 元，参会人数超过 20 人后每人加收 500 元',
      '基础 2000 元，超过 20 人每人加 100 元，封顶 5000 元',
    ],
  },
  commerceVisit: {
    filters: ['commerce.category', 'geo.band', 'geo.city'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'commerce.category', op: 'eq', value: '商务服务' },
    aiPlaceholder: '例如：标准 400 元乘以档位系数，保留整数',
    aiSamples: ['标准 400 元乘以档位系数，保留整数'],
  },
  pharmacyVisit: {
    filters: ['pharmacy.title', 'geo.band', 'geo.city'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'pharmacy.title', op: 'eq', value: '执业药师' },
    aiPlaceholder: '例如：标准 260 元乘以档位系数，保留整数',
    aiSamples: ['标准 260 元乘以档位系数，保留整数'],
  },
  survey: {
    filters: ['survey.audience', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'survey.audience', op: 'eq', value: '医生' },
    aiPlaceholder: '例如：标准 800 元乘以档位系数，保留整数',
    aiSamples: ['标准 800 元乘以档位系数，保留整数'],
  },
  hospitalInfoSurvey: {
    filters: ['visit.hospitalGrade', 'geo.band', 'geo.city'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] },
    aiPlaceholder: '例如：标准 450 元乘以档位系数',
    aiSamples: ['标准 450 元乘以档位系数'],
  },
  hospitalGradeOnly: {
    filters: ['visit.hospitalGrade', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] },
    aiPlaceholder: '例如：标准 500 元乘以档位系数',
    aiSamples: ['标准 500 元乘以档位系数'],
  },
  productAccess: {
    filters: ['access.orgType', 'visit.hospitalGrade', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'access.orgType', op: 'eq', value: '医院' },
    aiPlaceholder: '例如：标准 2000 元乘以档位系数',
    aiSamples: ['标准 2000 元乘以档位系数'],
  },
  drugstoreSurvey: {
    filters: ['drugstore.mode', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'drugstore.mode', op: 'eq', value: '自主经营' },
    aiPlaceholder: '例如：标准 300 元乘以档位系数',
    aiSamples: ['标准 300 元乘以档位系数'],
  },
  monthlyPlan: {
    filters: ['plan.level', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'plan.level', op: 'eq', value: '省级' },
    aiPlaceholder: '例如：标准 3000 元乘以档位系数',
    aiSamples: ['标准 3000 元乘以档位系数'],
  },
  surveyReport: {
    filters: ['report.category', 'geo.band'],
    numbers: ['geo.factor'],
    defaultFilter: { field: 'report.category', op: 'eq', value: '问卷调研分析报告' },
    aiPlaceholder: '例如：标准 3600 元乘以档位系数',
    aiSamples: ['标准 3600 元乘以档位系数'],
  },
  flat: {
    filters: ['geo.band', 'geo.city'],
    numbers: ['geo.factor'],
    defaultFilter: null,
    aiPlaceholder: '例如：标准 1000 元乘以档位系数',
    aiSamples: ['标准 1000 元乘以档位系数'],
  },
};

export const formulaFunctions: FormulaFnDoc[] = [
  { name: 'IF', label: '按条件选值', syntax: 'IF(判断条件, 成立时金额, 不成立时金额)', desc: '拜访满 30 分钟支付 600 元，未满 30 分钟支付 480 元。', example: 'IF([拜访时长] >= 30, 600, 480)' },
  { name: 'MAX', label: '取最大值', syntax: 'MAX(数值1, 数值2, ...)', desc: '会议超过 20 人才加钱。来了 18 人，超员费是 0 元；来了 23 人，只收 3 人的超员费。', example: '10000 + MAX(0, [参会人数] - 20) × 500' },
  { name: 'MIN', label: '取最小值', syntax: 'MIN(数值1, 数值2, ...)', desc: '一场义诊最多付 5,000 元。算出 4,200 元就付 4,200 元；算出 5,600 元也只付 5,000 元。', example: 'MIN(5000, [专家数量] × 600 + [医护人次] × 200)' },
  { name: 'ROUND', label: '四舍五入', syntax: 'ROUND(金额表达式, 保留小数位)', desc: '金额按整元支付时，512.4 元付 512 元，512.6 元付 513 元。', example: 'ROUND(500 × [档位系数], 0)' },
  { name: 'CEIL', label: '向上取整', syntax: 'CEIL(数值)', desc: '每 15 分钟收 100 元，拜访 16 分钟按两段计算，共 200 元。', example: 'CEIL([拜访时长] ÷ 15) × 100' },
  { name: 'FLOOR', label: '向下取整', syntax: 'FLOOR(数值)', desc: '每满 10 分钟收 80 元，拜访 26 分钟只算两段，共 160 元。', example: 'FLOOR([拜访时长] ÷ 10) × 80' },
];

export const operators: Record<string, string> = {
  eq: '等于',
  ne: '不等于',
  in: '属于（多选）',
  nin: '不属于（多选）',
  gt: '大于',
  ge: '大于等于',
  lt: '小于',
  le: '小于等于',
};
export const isMultiOp = (op: string) => op === 'in' || op === 'nin';

export const legacyStorageKey = 'baiyi.price-table.qingflow-formula.v2';
export const STORAGE_KEY = legacyStorageKey + '.fallback-a.v2.' + currentTenantId;

// 适用品种不再使用页面自带的名称清单：统一取品种档案（productCatalog，稳定 ID），
// 由 PriceTableConfig 挂载时传入。预置价目表直接绑定档案 ID：V-021 希刻劳、V-022 泰诺林。
export const SEED_BOUND_PRODUCT_IDS = ['V-021', 'V-022'];

export function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export const isFallbackRule = (r?: PriceRule | null): boolean =>
  !!r && (r.isFallback === true || !r.filters?.length);

export const hasConfiguredPrice = (r?: PriceRule | null): boolean =>
  !!r && ((!!r.pub && r.pub.mode !== 'none') || (!!r.priv && r.priv.mode !== 'none'));

export function makeFallbackRule(
  opts: { pub?: PayConfig; priv?: PayConfig; id?: string } = {},
): PriceRule {
  return {
    id: opts.id || genId(),
    isFallback: true,
    filters: [],
    pub: opts.pub ?? { mode: 'none' },
    priv: opts.priv ?? { mode: 'none' },
  };
}

export function normalizeServiceRules(rawList?: PriceRule[] | null): PriceRule[] {
  const list = Array.isArray(rawList) ? rawList : [];
  const specific = list.filter((r) => !isFallbackRule(r)).map((r) => ({ ...r, isFallback: false }));
  const fb = list.find((r) => isFallbackRule(r));
  const fallback = fb
    ? makeFallbackRule({
        id: fb.id,
        pub: fb.pub ?? { mode: 'none' },
        priv: fb.priv ?? { mode: 'none' },
      })
    : makeFallbackRule();
  return [...specific, fallback];
}

export function splitRules(list?: PriceRule[] | null): { specific: PriceRule[]; fallback: PriceRule } {
  const norm = normalizeServiceRules(list);
  return {
    specific: norm.slice(0, -1),
    fallback: norm[norm.length - 1],
  };
}

export function makeBands(map: Record<string, string>): GeoBand[] {
  const names = [...new Set(Object.values(map))];
  const factors: Record<string, number> = {
    一线: 1.2, 新一线: 1.1, 二线: 1.0, 三线: 0.9, 四线: 0.85, 五线: 0.8,
    华东: 1.15, 华北: 1.1, 华南: 1.1, 西南: 0.95, 华中: 0.95, 东北: 0.9,
  };
  return names.map((name, idx) => ({
    id: 'band_' + idx,
    name,
    factor: factors[name] ?? 1,
    cities: cityNames.filter((c) => map[c] === name),
  }));
}

export function makeDefaultClient(mode: SchemeMode) {
  const bands: Record<SchemeMode, GeoBand[]> = {
    tier: makeBands(initialCities),
    region: makeBands(initialRegions),
    city: makeBands(Object.fromEntries(cityNames.map((c) => [c, c]))),
  };
  const b0 = bands[mode][0]?.id ?? 'band_0';
  const b2 = bands[mode][2]?.id ?? bands[mode][1]?.id ?? b0;

  const fixed = (v: number): PayConfig => ({ mode: 'fixed', value: v });
  const fx = (expr: string): PayConfig => ({ mode: 'formula', expr });
  const none = (): PayConfig => ({ mode: 'none' });
  const rule = (filters: ConditionItem[][], pub: PayConfig, priv: PayConfig): PriceRule => ({
    id: genId(),
    isFallback: false,
    filters,
    pub,
    priv,
  });
  const fbPrice = (pub: PayConfig, priv: PayConfig) => makeFallbackRule({ pub, priv });

  const rules: Record<string, PriceRule[]> = {};

  /* 1. 医院拜访（标准 8 级固定价 + 默认兜底价） */
  initialServices
    .filter((s) => s.bizType === 'hospitalVisit')
    .forEach((s, idx) => {
      const specific = hospitals.map((grade, j) => {
        const base = Math.max(160, 500 - idx * 30 - j * 35);
        const isNone = s.id === 'online' && grade === '未分级';
        return rule(
          [[{ field: 'visit.hospitalGrade', op: 'eq', value: grade }]],
          isNone ? none() : fixed(Math.round(base * 1.12)),
          isNone ? none() : fixed(Math.round(base * 0.23)),
        );
      });
      const fallback = fbPrice(fixed(Math.max(180, 260 - idx * 20)), fixed(50));
      rules[s.id] = [...specific, fallback];
    });

  /* 2. 义诊：统一计价双公式 */
  rules.freeClinic = [
    fbPrice(
      fx('500 × [专家数量] + 200 × [医护人次] + 10 × [服务人次]'),
      fx('150 × [专家数量] + 60 × [医护人次] + 3 × [服务人次]'),
    ),
  ];

  /* 3. 会议：科室会议 & 院内学术会（均配默认兜底公式） */
  rules.meeting = [
    rule([[{ field: 'geo.band', op: 'eq', value: b0 }, { field: 'meeting.people', op: 'le', value: 20 }]], fixed(10000), fixed(2000)),
    rule([[{ field: 'geo.band', op: 'eq', value: b0 }, { field: 'meeting.people', op: 'gt', value: 20 }]], fx('10000 + MAX(0, [参会人数] - 20) × 500'), fx('2000 + MAX(0, [参会人数] - 20) × 100')),
    rule([[{ field: 'geo.band', op: 'eq', value: b2 }, { field: 'meeting.people', op: 'le', value: 20 }]], fixed(8000), fixed(1600)),
    rule([[{ field: 'geo.band', op: 'eq', value: b2 }, { field: 'meeting.people', op: 'gt', value: 20 }]], fx('8000 + MAX(0, [参会人数] - 20) × 400'), fx('1600 + MAX(0, [参会人数] - 20) × 80')),
    fbPrice(fx('6000 + MAX(0, [参会人数] - 20) × 300'), fx('1200 + MAX(0, [参会人数] - 20) × 60')),
  ];
  rules.academyMeeting = [
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fx('18000 + MAX(0, [参会人数] - 50) × 300'), fx('3500 + MAX(0, [参会人数] - 50) × 60')),
    fbPrice(fx('12000 + MAX(0, [参会人数] - 30) × 250'), fx('2400 + MAX(0, [参会人数] - 30) × 50')),
  ];

  /* 4. 商业拜访 */
  rules.commerce = [
    rule([[{ field: 'commerce.category', op: 'eq', value: '商务服务' }, { field: 'geo.band', op: 'eq', value: b0 }]], fixed(480), fixed(100)),
    rule([[{ field: 'commerce.category', op: 'eq', value: '商务服务' }, { field: 'geo.band', op: 'ne', value: b0 }]], fixed(400), fixed(85)),
    rule([[{ field: 'commerce.category', op: 'eq', value: '商业信息收集和调研' }]], fixed(420), fixed(90)),
    rule([[{ field: 'commerce.category', op: 'eq', value: '商业库存信息收集' }]], fixed(320), fixed(70)),
    fbPrice(fixed(300), fixed(60)),
  ];

  /* 5. 药房拜访 */
  rules.pharmacy = [
    rule([[{ field: 'pharmacy.title', op: 'eq', value: '执业药师' }, { field: 'geo.band', op: 'eq', value: b0 }]], fixed(320), fixed(75)),
    rule([[{ field: 'pharmacy.title', op: 'eq', value: '执业药师' }, { field: 'geo.band', op: 'ne', value: b0 }]], fixed(260), fixed(60)),
    rule([[{ field: 'pharmacy.title', op: 'eq', value: '非执业药师' }]], fixed(200), fixed(45)),
    fbPrice(fixed(200), fixed(45)),
  ];

  /* 6. 问卷调查 */
  rules.surveyStd = [
    ...audiences.map((aud, j) => rule([[{ field: 'survey.audience', op: 'eq', value: aud }]], fixed([1000, 600, 900][j]), fixed([800, 500, 700][j]))),
    fbPrice(fixed(600), fixed(500)),
  ];
  rules.surveyUrgent = [
    ...audiences.map((aud, j) => rule([[{ field: 'survey.audience', op: 'eq', value: aud }]], fixed([1500, 1000, 1300][j]), fixed([1200, 800, 1000][j]))),
    fbPrice(fixed(1000), fixed(800)),
  ];

  /* 7. 医院信息调研 & 竞品调研 */
  rules.hospitalSurvey = [
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fixed(600), fixed(130)),
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['二级甲等', '二级乙等'] }]], fixed(450), fixed(95)),
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['一级', '社区', '民营', '未分级'] }]], fixed(300), fixed(65)),
    fbPrice(fixed(300), fixed(65)),
  ];
  rules.competitorSurvey = [
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fixed(580), fixed(120)),
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['二级甲等', '二级乙等'] }]], fixed(420), fixed(90)),
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['一级', '社区', '民营', '未分级'] }]], fixed(280), fixed(60)),
    fbPrice(fixed(280), fixed(60)),
  ];

  /* 8. 品种准入 */
  rules.productAccess = [
    rule([[{ field: 'access.orgType', op: 'eq', value: '医院' }, { field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fixed(3500), fixed(700)),
    rule([[{ field: 'access.orgType', op: 'eq', value: '医院' }, { field: 'visit.hospitalGrade', op: 'nin', value: ['三级甲等', '三级乙等'] }]], fixed(2200), fixed(450)),
    rule([[{ field: 'access.orgType', op: 'eq', value: '诊所' }]], fixed(1200), fixed(260)),
    rule([[{ field: 'access.orgType', op: 'eq', value: '药房' }]], fixed(1500), fixed(300)),
    fbPrice(fixed(1200), fixed(260)),
  ];

  /* 9. 药店调研 / 跟台服务 / 医院协访 / 月度推广计划 / 问卷调研分析报告 */
  rules.drugstoreSurvey = [
    rule([[{ field: 'drugstore.mode', op: 'eq', value: '自主经营' }]], fixed(360), fixed(80)),
    rule([[{ field: 'drugstore.mode', op: 'eq', value: '加盟经营' }]], fixed(300), fixed(65)),
    fbPrice(fixed(300), fixed(65)),
  ];
  rules.surgeryAssist = [
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fixed(1200), fixed(300)),
    fbPrice(fixed(800), fixed(200)),
  ];
  rules.hospitalCoVisit = [
    rule([[{ field: 'visit.hospitalGrade', op: 'in', value: ['三级甲等', '三级乙等'] }]], fixed(680), fixed(150)),
    fbPrice(fixed(480), fixed(100)),
  ];
  rules.monthlyPlan = [
    rule([[{ field: 'plan.level', op: 'eq', value: '省级' }]], fixed(5000), none()),
    rule([[{ field: 'plan.level', op: 'eq', value: '地区级' }]], fixed(3200), none()),
    rule([[{ field: 'plan.level', op: 'eq', value: '医院级' }]], fixed(1500), none()),
    fbPrice(fixed(1500), none()),
  ];
  rules.surveyReport = [
    rule([[{ field: 'report.category', op: 'eq', value: '问卷调研分析报告' }]], fixed(3600), none()),
    rule([[{ field: 'report.category', op: 'eq', value: '满意度市场调研报告' }]], fixed(4200), none()),
    rule([[{ field: 'report.category', op: 'eq', value: '知名度市场调研报告' }]], fixed(4500), none()),
    fbPrice(fixed(3600), none()),
  ];

  /* 10. 全部无条件一口价业务 */
  const flatDefaults: Record<string, [number, number | null]> = {
    deptSurvey: [400, 85], flowStat: [600, 120], pharmacyCoVisit: [350, 75],
    commResearch: [500, 110], followUp: [260, 60], inventory: [360, 80],
    pharmaReport: [6000, null], marketCapReport: [5500, null], compAnalysisReport: [5200, null],
    flowAnalysisReport: [4800, null], report: [5600, null], marketStrategy: [6800, null],
    surveyDesign: [2000, null], accessEval: [4500, null], terminalReport: [4800, null],
    policyReport: [5000, null], stockAnalysisReport: [4200, null],
  };
  Object.entries(flatDefaults).forEach(([id, [pubV, privV]]) => {
    rules[id] = [fbPrice(fixed(pubV), privV == null ? none() : fixed(privV))];
  });

  return { mode, bands, rules };
}

export function nowStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function makeInitialPriceLists(): PriceListProfile[] {
  const baseA = makeDefaultClient('tier');
  const copyA = structuredClone(baseA);
  if (copyA.rules.academic?.[0]) {
    copyA.rules.academic[0].pub = { mode: 'fixed', value: 620 };
  }

  return [
    {
      id: 'pl_a_general',
      clientId: currentTenantId,
      name: '通用价目表',
      scope: 'general',
      products: [],
      updatedAt: '2026-09-01 09:00',
      inUseTasks: 12,
      customServices: [],
      standards: {},
      ...baseA,
    },
    {
      id: 'pl_a_resp',
      clientId: currentTenantId,
      name: '呼吸线共用价目表',
      scope: 'products',
      products: [...SEED_BOUND_PRODUCT_IDS],
      updatedAt: '2026-10-15 14:30',
      inUseTasks: 0,
      customServices: [],
      standards: {},
      ...copyA,
    },
  ];
}
