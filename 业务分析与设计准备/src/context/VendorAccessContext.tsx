import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  tenantById,
  relationshipBetween,
  ensureRelationshipFromAccess,
} from '../data/cooperationModel';
import { getTenantRegistrySnapshot, tenantLoginAllowed } from '../data/tenantRegistry';
import type {
  AccessItemKind,
  AccessItemVerdict,
  AccessRequirementSnapshot,
  AccessTemplateItem,
  PharmaAccessTemplate,
  VendorAccessHistory,
  VendorAccessRecord,
  VendorAccessStatus,
} from '../types';
import { usePermission } from './PermissionContext';
import { useMessageCenter, providerAdminOf } from './MessageCenterContext';

/**
 * 服务商准入共享 store（2026-09-21 准入码制；2026-11-30 对齐《准入管理》文档口径）
 *
 * 药厂是准入流程的唯一发起方、审核方和准入决定方；准入是建立合作关系的前置流程（通过后合作才生效）：
 * - 药厂发起：只选材料模板创建任务（仅「启用中」模板可选）→ 立即生成**一次性准入码**（8 位大写字母数字）
 *   ——不指定、不检索任何服务商（撮合完全线下：药厂自行把码告知意向服务商）
 * - 服务商发起：在「准入任务」输入准入码 → 任务立刻绑定本服务商主体（待服务商提交）；
 *   码一次性（发起即失效），药厂可对未发起任务重新生成码（旧码作废）
 * - 准入→合作联动：审核通过时创建并生效合作关系（ensureRelationshipFromAccess）
 * - 准入不设有效期起止：审核通过即长期有效（2026-11-30 取消「准入有效期」；续期/失效/撤销随之移除）
 * - 药厂模板：系统默认基线惰性初始化（10 项材料 + 1 项内置核查），一厂多套、同时仅一套启用、
 *   内容增删改升版（在途任务按快照执行不受影响，任务留痕记录「模板升级」事件）
 * - 状态机：待领取 →(输码发起)→ 待服务商提交 →(提交)→ 审核中
 *   →(全部项通过)→ 已准入（长期有效） / →(存在驳回项)→ 已驳回（非终态，退回修改）
 *   已驳回 →(服务商仅修改驳回项后重新提交)→ 审核中（通过项结论保留、锁定不重传）；
 *   待领取/待服务商提交/审核中 →(撤回任务)→ 已撤回；彻底终止流程走撤回任务。
 * - 归属与状态校验：药厂操作要求 principal.tenantId === task.pharmaTenantId 且具备审核权限；
 *   服务商操作要求 principal.tenantId === task.providerTenantId 且状态窗口开放；
 *   任务 ID / 准入码仅用于定位（claim 时校验状态与一次性），不作为授权依据
 * - 持久化：localStorage baiyee-vendor-access-v11（原型口径，无后端；v11=文档口径重建种子。
 *   v10 当日作废：升键与替换基线分步上线，开发热更新中途把「v10 键 + 旧基线」写进了存储，故再升一版强制重播）
 */

export interface VendorAccessOpResult {
  ok: boolean;
  error?: string;
  /** 创建/操作成功后的任务 id */
  taskId?: string;
  /** 审核通过时是否新建了合作关系（false=合作关系已存在，幂等生效） */
  coopCreated?: boolean;
  /** 创建任务时生成的一次性准入码（创建即返回供弹框展示） */
  admissionCode?: string;
}

/** 药厂发起任务的配置输入（准入码制：只选模板，不指定服务商） */
export interface VendorAccessTaskInput {
  /** 材料模板 id（本厂模板） */
  templateId: string;
}

/** 服务商提交材料的输入（企业基础资料 + 按任务快照作答） */
export interface VendorMaterialInput {
  vendorName: string;
  creditCode: string;
  legalRep: string;
  address: string;
  contactName: string;
  contactMobile: string;
  itemResponses: Record<string, string>;
  attachments: Record<string, string[]>;
}

/** 新建模板的初始化来源 */
export type TemplateInitSource =
  | { type: 'blank' }
  | { type: 'default' }
  | { type: 'copy'; sourceTemplateId: string };

interface VendorAccessStore {
  /** 本厂全部任务（药厂侧；待领取任务未绑定服务商）。权威过滤在操作函数内按 pharmaTenantId 复核 */
  records: VendorAccessRecord[];
  /** 当前登录服务商主体的任务（待领取未绑定不可见；归属过滤按 providerTenantId） */
  myTasks: VendorAccessRecord[];
  /** 药厂准入模板（无则惰性初始化默认模板；供 TemplateTab useEffect 调用） */
  ensureTemplatesFor: (pharmaTenantId: string) => PharmaAccessTemplate[];
  templatesOf: (pharmaTenantId: string) => PharmaAccessTemplate[];
  enabledTemplateOf: (pharmaTenantId: string) => PharmaAccessTemplate | undefined;
  createTemplate: (pharmaTenantId: string, name: string, init: TemplateInitSource) => VendorAccessOpResult;
  renameTemplate: (pharmaTenantId: string, templateId: string, name: string) => VendorAccessOpResult;
  deleteTemplate: (pharmaTenantId: string, templateId: string) => VendorAccessOpResult;
  enableTemplate: (pharmaTenantId: string, templateId: string) => VendorAccessOpResult;
  saveItem: (pharmaTenantId: string, templateId: string, item: AccessTemplateItem) => VendorAccessOpResult;
  removeItem: (pharmaTenantId: string, templateId: string, itemKey: string) => VendorAccessOpResult;
  /** 整组删除大项：组内全部准入项一并删除（含内置核查项的大项不可删）；组名保留在 knownGroups 供新建项重选 */
  removeGroup: (pharmaTenantId: string, templateId: string, group: string) => VendorAccessOpResult;
  moveItem: (pharmaTenantId: string, templateId: string, itemKey: string, dir: -1 | 1) => VendorAccessOpResult;
  /** 药厂：创建任务（只选模板；创建即生成一次性准入码，进入待领取） */
  createTask: (input: VendorAccessTaskInput) => VendorAccessOpResult;
  /** 药厂：重新生成准入码（仅待领取；旧码立即作废） */
  regenerateCode: (taskId: string) => VendorAccessOpResult;
  /** 药厂：撤回任务（原因选填；待领取/待服务商提交/审核中 → 已撤回，流程终止） */
  withdrawTask: (taskId: string, reason?: string) => VendorAccessOpResult;
  /** 药厂：按项驳回（审核中 → 已驳回退回修改；材料/填写项逐项显式 通过/驳回，驳回项原因必填至少 5 字，核查类不参与） */
  rejectTask: (taskId: string, verdicts: Array<{ key: string; verdict: 'pass' | 'reject'; reason?: string }>) => VendorAccessOpResult;
  /** 药厂：审核通过（审核中 → 已准入长期有效，不填日期；合作关系幂等联动） */
  approveTask: (taskId: string) => VendorAccessOpResult;
  /** 服务商：在任务授权范围内提交材料（待服务商提交 → 审核中；已驳回 → 修改驳回项后重新提交，通过项锁定） */
  submitTaskMaterial: (taskId: string, input: VendorMaterialInput) => VendorAccessOpResult;
  /** 服务商：输入准入码发起准入（待领取 → 待服务商提交，绑定本服务商主体；码一次性） */
  claimTask: (code: string) => VendorAccessOpResult;
}

const VendorAccessContext = createContext<VendorAccessStore | null>(null);

const STORAGE_KEY = 'baiyee-vendor-access-v11';

/** 生成一次性准入码：8 位大写字母数字（排除 0/O/1/I 易混淆字符）；发起或重新生成后旧码作废 */
function genAdmissionCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** 演示环境固定准入码（对齐短信 123456 演示口径）：输入后发起最早的待领取任务 */
const DEMO_ADMISSION_CODE = '12345678';

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ─── 系统内置默认准入模板（代码常量，不持久化、系统管理侧不可配置）──────────────

function builtinItem(item: Omit<AccessTemplateItem, 'builtin'>): AccessTemplateItem {
  return { ...item, builtin: true };
}

/** 系统默认基线（2026-11-30 对齐《准入管理》4.7）：固定 10 项材料 + 1 项系统内置核查；
 *  上传类两类口径：文件类=仅一份（选择时可批量勾选，仅保留一份）；图片类=一至多张（最少张数提交时拦截）。 */
export const DEFAULT_ACCESS_TEMPLATE_ITEMS: AccessTemplateItem[] = [
  builtinItem({
    key: 'biz-license', group: '企业资质', name: '营业执照', kind: 'file', required: true,
  }),
  builtinItem({
    key: 'drug-license', group: '企业资质', name: '药品经营许可证（如涉及）', kind: 'file', required: true,
  }),
  builtinItem({
    key: 'org-roster', group: '企业资质', name: '组织机构与人员名单', kind: 'file', required: false,
  }),
  builtinItem({
    key: 'bank-info', group: '财务信息', name: '开户许可 / 开票信息', kind: 'file', required: true,
  }),
  builtinItem({
    key: 'legal-id', group: '人员资质', name: '法定代表人身份证明', kind: 'file', required: true,
  }),
  builtinItem({
    key: 'poa', group: '人员资质', name: '授权委托书', kind: 'file', required: true,
    templateRef: { fileName: '授权委托书模板_V2026.docx', note: '服务提供方可下载对照出具' },
  }),
  builtinItem({
    key: 'medical-quals', group: '人员资质', name: '医学相关人员资质证明', kind: 'image', required: true, minCount: 2,
  }),
  builtinItem({
    key: 'compliance-letter', group: '合规承诺', name: '合规承诺书', kind: 'file', required: true,
    templateRef: { fileName: '反商业贿赂承诺书模板_V2026.1.docx', note: '服务提供方可下载对照出具' },
  }),
  builtinItem({
    key: 'nda', group: '合规承诺', name: '保密协议', kind: 'file', required: false,
  }),
  builtinItem({
    key: 'qaa', group: '质量体系', name: '质量保证协议', kind: 'file', required: true,
  }),
  builtinItem({
    key: 'x-due-diligence', group: '核查清单', name: '外部合规核查', kind: 'checklist', required: true,
    checkPoints: '1.近三年未受过重大行政处罚（超 10 万元）或造成重大声誉影响；\n2.现任股东、董事、监事、法人或高管近三年无失信记录、无违规记录；\n3.企业股东、董监高或高管与药厂员工不存在利益冲突禁止情形。',
    purpose: '审核方线下/第三方核查，申请方不可见',
  }),
];

function defaultTemplateItems(): AccessTemplateItem[] {
  return DEFAULT_ACCESS_TEMPLATE_ITEMS.map((i) => ({ ...i }));
}

/** 朗盛生物「标准合作」：在默认基线上增改（走查演示用差异化模板） */
function langsengStandardItems(): AccessTemplateItem[] {
  const items = defaultTemplateItems().map((i) => {
    if (i.key === 'compliance-letter') {
      return { ...i, templateRef: { fileName: '朗盛反商业贿赂承诺书模板_2026版.docx', note: '必须使用朗盛 2026 年版模板签署盖章后上传', enforced: true } };
    }
    if (i.key === 'medical-quals') {
      return { ...i, minCount: 3 };
    }
    if (i.key === 'poa') {
      return { ...i, templateRef: { fileName: '朗盛授权委托书模板_2026版.docx', note: '可下载朗盛版模板对照出具' } };
    }
    return i;
  });
  items.push(
    { key: 'directors', group: '合规承诺', name: '董事、监事及高级管理层名册截图', kind: 'image', required: true, minCount: 1, checkPoints: '1.截取企业信息查询平台「主要人员」板块，须含查询时间；2.关键岗位人员须无利益冲突情形。', purpose: '核验关键管理人员与药厂是否存在关联关系' },
  );
  return items;
}

/** 朗盛生物「重点合作」（停用演示）：在标准合作上追加质量制度项 */
function langsengPremiumItems(): AccessTemplateItem[] {
  return [
    ...langsengStandardItems().map((i) => (i.kind === 'checklist' ? i : { ...i, required: false, templateRef: i.templateRef && i.templateRef.enforced ? i.templateRef : undefined })),
    { key: 'quality-policy', group: '质量体系', name: '质量管理制度文件', kind: 'file', required: true, checkPoints: '须包含质量组织与职责、文件与记录、偏差处理等章节。' },
  ];
}

function makeTemplate(t: PharmaAccessTemplate): PharmaAccessTemplate {
  return { ...t, items: t.items.map((i) => ({ ...i })) };
}

export function templateVersionLabel(t: PharmaAccessTemplate): string {
  return `V${t.version ?? 1}`;
}

/** 种子模板：百益=默认模板副本；朗盛=标准合作（启用，9 类演示）+ 重点合作（停用） */
function seedTemplates(): Record<string, PharmaAccessTemplate[]> {
  return {
    'org-pharma': [
      makeTemplate({ id: 'pt-baiyi-default', name: '默认模板', items: defaultTemplateItems(), enabled: true, version: 1, updatedAt: '2026-09-10 09:30', updatedBy: '王敏' }),
    ],
    'org-rt-langseng': [
      makeTemplate({ id: 'pt-langseng-standard', name: '标准合作', items: langsengStandardItems(), enabled: true, version: 2, updatedAt: '2026-09-15 16:20', updatedBy: '朗盛合规部' }),
      makeTemplate({ id: 'pt-langseng-premium', name: '重点合作', items: langsengPremiumItems(), enabled: false, version: 1, updatedAt: '2026-09-08 11:00', updatedBy: '朗盛合规部' }),
    ],
  };
}

// ─── 种子任务（药厂发起制：全状态覆盖演示；服务商=陈伟（东方恒业）视角含两厂任务）──

function snapOf(template: PharmaAccessTemplate): AccessRequirementSnapshot {
  return {
    templateName: template.name,
    templateVersion: templateVersionLabel(template),
    items: template.items.map((i) => ({ ...i })),
  };
}

const T = seedTemplates();

function baseTask(fields: {
  id: string;
  pharma: { tenantId: string; name: string; code?: string };
  /** 待领取任务无绑定服务商（null）；已发起任务携带企业资料（服务商提交时可覆盖） */
  provider: { tenantId: string; name: string; creditCode: string; legalRep: string; address: string; contactName: string; contactMobile: string } | null;
  template: PharmaAccessTemplate;
  history: VendorAccessHistory[];
}): VendorAccessRecord {
  return {
    id: fields.id,
    providerTenantId: fields.provider?.tenantId,
    vendorName: fields.provider?.name ?? '',
    creditCode: fields.provider?.creditCode ?? '',
    legalRep: fields.provider?.legalRep ?? '',
    address: fields.provider?.address ?? '',
    contactName: fields.provider?.contactName ?? '',
    contactMobile: fields.provider?.contactMobile ?? '',
    pharmaTenantId: fields.pharma.tenantId,
    pharmaName: fields.pharma.name,
    pharmaCode: fields.pharma.code,
    templateId: fields.template.id,
    templateVersion: templateVersionLabel(fields.template),
    itemResponses: {},
    attachments: {},
    status: '待领取',
    requirementSnapshot: snapOf(fields.template),
    createdBy: '王敏',
    history: fields.history,
  };
}

const PHARMA_BAIYI = { tenantId: 'org-pharma', name: '百益制药', code: 'E9K4P7X2' };
const PHARMA_LANGSENG = { tenantId: 'org-rt-langseng', name: '朗盛生物', code: 'N4PJ2XKM' };
const VENDOR_EAST = { tenantId: 'org-provider-east', name: '东方恒业医药科技有限公司', creditCode: '91330106MA02EFGH34', legalRep: '陈伟', address: '杭州市滨江区江南大道 588 号', contactName: '陈伟', contactMobile: '13800001234' };
const VENDOR_SMART = { tenantId: 'org-provider-smart', name: '智联科技有限公司', creditCode: '91110108MA01ABCD12', legalRep: '赵启明', address: '北京市海淀区中关村大街 1 号', contactName: '钱薇', contactMobile: '13800001111' };
const VENDOR_KANGSHENG = { tenantId: 'org-provider-kangsheng', name: '康晟云服科技有限公司', creditCode: '91370100MA03IJKL56', legalRep: '孙嘉', address: '济南市高新区舜华路 200 号', contactName: '孙嘉', contactMobile: '13700003333' };
const VENDOR_YONGTAI = { tenantId: 'org-provider-yongtai', name: '永泰汇通推广有限公司', creditCode: '91330000MA04MNOP78', legalRep: '郑伟', address: '杭州市西湖区文三路 90 号', contactName: '郑伟', contactMobile: '13600004444' };
const VENDOR_TAIHE = { tenantId: 'org-rt-taihe', name: '泰合医学推广有限公司', creditCode: '91330108MA6KJW3N5A', legalRep: '骆佳', address: '浙江省杭州市滨江区江南大道 100 号', contactName: '骆佳', contactMobile: '13809120119' };
/** 恒达推广：服务商演示四态之一「准入审核中」——有在途审核任务（VA-015），尚无合作关系 */
const VENDOR_HENGDA = { tenantId: 'org-rt-hengda', name: '恒达推广服务有限公司', creditCode: '91330108MA7KQ2XT4B', legalRep: '唐悦', address: '浙江省杭州市滨江区江陵路 88 号', contactName: '唐悦', contactMobile: '13809120121' };

/** 系统内服务商主体的信用代码内置映射（合作关系批量导入检索兜底：registry 未登记的演示服务商 org） */
export const PROVIDER_USCC_OF_ORG: Record<string, { name: string; uscc: string }> = {
  [VENDOR_EAST.tenantId]: { name: VENDOR_EAST.name, uscc: VENDOR_EAST.creditCode },
  [VENDOR_SMART.tenantId]: { name: VENDOR_SMART.name, uscc: VENDOR_SMART.creditCode },
  [VENDOR_KANGSHENG.tenantId]: { name: VENDOR_KANGSHENG.name, uscc: VENDOR_KANGSHENG.creditCode },
  [VENDOR_YONGTAI.tenantId]: { name: VENDOR_YONGTAI.name, uscc: VENDOR_YONGTAI.creditCode },
  [VENDOR_HENGDA.tenantId]: { name: VENDOR_HENGDA.name, uscc: VENDOR_HENGDA.creditCode },
  [VENDOR_TAIHE.tenantId]: { name: VENDOR_TAIHE.name, uscc: VENDOR_TAIHE.creditCode },
};

const FULL_MATERIALS = {
  'biz-license': ['营业执照.pdf'],
  'drug-license': ['药品经营许可证.pdf'],
  'bank-info': ['开户许可证.pdf'],
  'legal-id': ['法定代表人身份证明.pdf'],
  'poa': ['授权委托书-盖章版.pdf'],
  'medical-quals': ['医学人员资质-执业医师证.jpg', '医学人员资质-医学学历证书.jpg'],
  'compliance-letter': ['合规承诺书-盖章版.pdf'],
  'qaa': ['质量保证协议-盖章版.pdf'],
};

/** 准入任务种子清单（导出供服务商演示四态回归测试核对：每个演示账号对应的在途任务 / 状态确实存在） */
export function seedRecords(): VendorAccessRecord[] {
  return [
    // VA-001 百益→东方恒业：待服务商提交（陈伟登录主演示路径）
    {
      ...baseTask({
        id: 'VA-001', pharma: PHARMA_BAIYI, provider: VENDOR_EAST, template: T['org-pharma'][0],
        history: [
          { id: 'VH-002', action: '发起', operator: '陈伟', role: '服务提供商', time: '2026-09-20 10:02', comment: '输入准入码发起准入。' },
          { id: 'VH-001', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-20 10:00' },
        ],
      }),
      status: '待服务商提交',
      createdAt: '2026-09-20 10:00',
      admissionCode: 'CW4TN8R2',
      claimedAt: '2026-09-20 10:02',
    },
    // VA-002 百益→康晟：审核中（药厂退回/驳回/通过演示）
    {
      ...baseTask({
        id: 'VA-002', pharma: PHARMA_BAIYI, provider: VENDOR_KANGSHENG, template: T['org-pharma'][0],
        history: [
          { id: 'VH-005', action: '提交', operator: '孙嘉', role: '服务提供商', time: '2026-09-19 15:20' },
          { id: 'VH-004', action: '发起', operator: '孙嘉', role: '服务提供商', time: '2026-09-17 09:00' },
          { id: 'VH-003', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-17 08:58' },
        ],
      }),
      status: '审核中',
      createdAt: '2026-09-17 08:58',
      admissionCode: 'KS7MP3XA',
      claimedAt: '2026-09-17 09:00',
      submittedAt: '2026-09-19 15:20',
      attachments: FULL_MATERIALS,
    },
    // VA-003 百益→智联：已准入（长期有效；智联另有外部准入合作行，见 cooperationModel rel-baiyi-smart）
    {
      ...baseTask({
        id: 'VA-003', pharma: PHARMA_BAIYI, provider: VENDOR_SMART, template: T['org-pharma'][0],
        history: [
          { id: 'VH-009', action: '通过', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-06-20 14:10', comment: '审核通过：已准入（长期有效）。' },
          { id: 'VH-008', action: '提交', operator: '钱薇', role: '服务提供商', time: '2026-06-18 11:00' },
          { id: 'VH-007', action: '发起', operator: '钱薇', role: '服务提供商', time: '2026-06-10 09:30' },
          { id: 'VH-006', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-06-10 09:28' },
        ],
      }),
      status: '已准入',
      createdAt: '2026-06-10 09:28',
      admissionCode: 'ZL2YB6KD',
      claimedAt: '2026-06-10 09:30',
      submittedAt: '2026-06-18 11:00',
      reviewedAt: '2026-06-20 14:10',
      reviewedBy: '王敏',
      approvedAt: '2026-06-20 14:10',
      attachments: FULL_MATERIALS,
    },
    // VA-004 朗盛→东方恒业：审核中（差异化模板 9 类项演示；朗盛侧可审核）
    {
      ...baseTask({
        id: 'VA-004', pharma: PHARMA_LANGSENG, provider: VENDOR_EAST, template: T['org-rt-langseng'][0],
        history: [
          { id: 'VH-012', action: '提交', operator: '陈伟', role: '服务提供商', time: '2026-09-18 16:40' },
          { id: 'VH-011', action: '发起', operator: '陈伟', role: '服务提供商', time: '2026-09-17 11:00' },
          { id: 'VH-010', action: '创建任务', operator: '朗盛合规部', role: '企业管理员 · 合规部', time: '2026-09-17 10:58' },
        ],
      }),
      status: '审核中',
      createdAt: '2026-09-17 10:58',
      admissionCode: 'DF5HC9QM',
      claimedAt: '2026-09-17 11:00',
      submittedAt: '2026-09-18 16:40',
      attachments: {
        'biz-license': ['东方恒业-营业执照.pdf'],
        'drug-license': ['东方恒业-药品经营许可证.pdf'],
        'bank-info': ['东方恒业-开户许可证.pdf'],
        'legal-id': ['东方恒业-法定代表人身份证明.pdf'],
        'poa': ['东方恒业-授权委托书-盖章版.pdf'],
        'medical-quals': ['东方恒业-医学人员资质-执业医师证.jpg', '东方恒业-医学人员资质-医学学历证书.jpg', '东方恒业-医学人员资质-培训证书.jpg'],
        'compliance-letter': ['东方恒业-朗盛合规承诺书-盖章版.pdf'],
        'qaa': ['东方恒业-质量保证协议-盖章版.pdf'],
        'directors': ['东方恒业-主要人员截图.png'],
      },
      createdBy: '朗盛合规部',
    },
    // VA-005 百益→永泰：已驳回（按项退回演示；存量早期单据回退整单原因的兼容分支由 UI 保留）
    {
      ...baseTask({
        id: 'VA-005', pharma: PHARMA_BAIYI, provider: VENDOR_YONGTAI, template: T['org-pharma'][0],
        history: [
          { id: 'VH-017', action: '驳回', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-08 15:00', comment: '退回修改：2 项被驳回（授权委托书、质量保证协议），其余 9 项通过、无需重传。' },
          { id: 'VH-016', action: '提交', operator: '郑伟', role: '服务提供商', time: '2026-09-05 10:00' },
          { id: 'VH-015', action: '发起', operator: '郑伟', role: '服务提供商', time: '2026-09-01 09:00' },
          { id: 'VH-014', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-01 08:58' },
        ],
      }),
      status: '已驳回',
      createdAt: '2026-09-01 08:58',
      admissionCode: 'YT8WJ4NE',
      claimedAt: '2026-09-01 09:00',
      submittedAt: '2026-09-05 10:00',
      reviewedAt: '2026-09-08 15:00',
      reviewedBy: '王敏',
      attachments: FULL_MATERIALS,
      itemVerdicts: {
        'biz-license': { verdict: 'pass' },
        'drug-license': { verdict: 'pass' },
        'bank-info': { verdict: 'pass' },
        'legal-id': { verdict: 'pass' },
        'poa': { verdict: 'reject', reason: '授权委托书未加盖公章且委托日期为空，请重新出具并上传。' },
        'medical-quals': { verdict: 'pass' },
        'compliance-letter': { verdict: 'pass' },
        'qaa': { verdict: 'reject', reason: '质量保证协议缺少双方签章页，请补盖章后重新上传。' },
      },
    },
    // VA-006 百益→智联：已撤回（撤回原因展示）
    {
      ...baseTask({
        id: 'VA-006', pharma: PHARMA_BAIYI, provider: VENDOR_SMART, template: T['org-pharma'][0],
        history: [
          { id: 'VH-020', action: '撤回', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-16 14:00', comment: '准入范围调整，撤回后重新发起。' },
          { id: 'VH-019', action: '发起', operator: '钱薇', role: '服务提供商', time: '2026-09-15 10:00' },
          { id: 'VH-018', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-15 09:58' },
        ],
      }),
      status: '已撤回',
      createdAt: '2026-09-15 09:58',
      admissionCode: 'ZL3R7TFS',
      claimedAt: '2026-09-15 10:00',
      withdrawalReason: '准入范围调整，本任务撤回；调整完成后将以新任务重新发起。',
    },
    // VA-007 百益：待领取（准入码制演示——药厂创建即得码，等服务商输入；固定演示码便于走查）
    {
      ...baseTask({
        id: 'VA-007', pharma: PHARMA_BAIYI, provider: null, template: T['org-pharma'][0],
        history: [
          { id: 'VH-021', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-09-20 16:30', comment: '已生成准入码，待服务提供方发起准入。' },
        ],
      }),
      status: '待领取',
      createdAt: '2026-09-20 16:30',
      admissionCode: 'BR9K4F2Q',
    },
    // VA-008 百益→泰合：已准入但尚无品种授权（演示「通过后待品种授权」衔接提示；
    // 对应 cooperationModel 种子 rel-baiyi-taihe：合作生效、无任何业务授权）
    {
      ...baseTask({
        id: 'VA-008', pharma: PHARMA_BAIYI, provider: VENDOR_TAIHE, template: T['org-pharma'][0],
        history: [
          { id: 'VH-025', action: '通过', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-08-05 11:20', comment: '审核通过：已准入（长期有效）；已同步创建合作关系。' },
          { id: 'VH-024', action: '提交', operator: '骆佳', role: '服务提供商', time: '2026-08-01 14:30' },
          { id: 'VH-023', action: '发起', operator: '骆佳', role: '服务提供商', time: '2026-07-28 09:10' },
          { id: 'VH-022', action: '创建任务', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-07-28 09:08' },
        ],
      }),
      status: '已准入',
      createdAt: '2026-07-28 09:08',
      admissionCode: 'TH6KA2VB',
      claimedAt: '2026-07-28 09:10',
      submittedAt: '2026-08-01 14:30',
      reviewedAt: '2026-08-05 11:20',
      reviewedBy: '赵宁',
      approvedAt: '2026-08-05 11:20',
      attachments: FULL_MATERIALS,
      createdBy: '赵宁',
    },
    // VA-009 百益→东方恒业：已准入（2026 年度复检，品种授权已配置——闭环完成分支演示）
    {
      ...baseTask({
        id: 'VA-009', pharma: PHARMA_BAIYI, provider: VENDOR_EAST, template: T['org-pharma'][0],
        history: [
          { id: 'VH-029', action: '通过', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-03-10 15:40', comment: '年度复检审核通过：已准入（长期有效）。' },
          { id: 'VH-028', action: '提交', operator: '陈伟', role: '服务提供商', time: '2026-03-06 10:15' },
          { id: 'VH-027', action: '发起', operator: '陈伟', role: '服务提供商', time: '2026-02-25 09:00' },
          { id: 'VH-026', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-02-25 08:58' },
        ],
      }),
      status: '已准入',
      createdAt: '2026-02-25 08:58',
      admissionCode: 'DF9MU5WG',
      claimedAt: '2026-02-25 09:00',
      submittedAt: '2026-03-06 10:15',
      reviewedAt: '2026-03-10 15:40',
      reviewedBy: '王敏',
      approvedAt: '2026-03-10 15:40',
      attachments: FULL_MATERIALS,
    },
    // VA-010 百益→康晟云服：已准入但合同未归档（合同管理「待上传」演示行之二；
    // 康晟与百益合作/品种授权已生效，见 cooperationModel rel-baiyi-kangsheng）
    {
      ...baseTask({
        id: 'VA-010', pharma: PHARMA_BAIYI, provider: VENDOR_KANGSHENG, template: T['org-pharma'][0],
        history: [
          { id: 'VH-033', action: '通过', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-05-12 14:20', comment: '审核通过：已准入（长期有效）。' },
          { id: 'VH-032', action: '提交', operator: '孙嘉', role: '服务提供商', time: '2026-05-10 16:40' },
          { id: 'VH-031', action: '发起', operator: '孙嘉', role: '服务提供商', time: '2026-05-06 09:15' },
          { id: 'VH-030', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-05-06 09:12' },
        ],
      }),
      status: '已准入',
      createdAt: '2026-05-06 09:12',
      admissionCode: 'KS5RM8TP',
      claimedAt: '2026-05-06 09:15',
      submittedAt: '2026-05-10 16:40',
      reviewedAt: '2026-05-12 14:20',
      reviewedBy: '王敏',
      approvedAt: '2026-05-12 14:20',
      attachments: FULL_MATERIALS,
    },
    // VA-011 百益→永泰汇通：已准入但合同未归档（合同管理「待上传」演示行之三；
    // 早于 VA-005（2026-09 新任务因材料不一致被驳回）——已准入与新任务被驳回并存不冲突）
    {
      ...baseTask({
        id: 'VA-011', pharma: PHARMA_BAIYI, provider: VENDOR_YONGTAI, template: T['org-pharma'][0],
        history: [
          { id: 'VH-037', action: '通过', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-08-20 10:05', comment: '审核通过：已准入（长期有效）。' },
          { id: 'VH-036', action: '提交', operator: '郑伟', role: '服务提供商', time: '2026-08-18 11:30' },
          { id: 'VH-035', action: '发起', operator: '郑伟', role: '服务提供商', time: '2026-08-15 09:40' },
          { id: 'VH-034', action: '创建任务', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-08-15 09:38' },
        ],
      }),
      status: '已准入',
      createdAt: '2026-08-15 09:38',
      admissionCode: 'YT3KQ7WC',
      claimedAt: '2026-08-15 09:40',
      submittedAt: '2026-08-18 11:30',
      reviewedAt: '2026-08-20 10:05',
      reviewedBy: '赵宁',
      approvedAt: '2026-08-20 10:05',
      attachments: FULL_MATERIALS,
      createdBy: '赵宁',
    },
    // VA-012 百益→永泰汇通：审核中（呼应 VA-005 驳回——按驳回意见修正材料后重新发起，演示驳回→重发→再审核闭环）
    {
      ...baseTask({
        id: 'VA-012', pharma: PHARMA_BAIYI, provider: VENDOR_YONGTAI, template: T['org-pharma'][0],
        history: [
          { id: 'VH-040', action: '提交', operator: '郑伟', role: '服务提供商', time: '2026-10-13 16:40', comment: '已按 9 月驳回意见更换为合作关系登记主体的营业执照，并同步更新社保与劳动合同材料。' },
          { id: 'VH-039', action: '发起', operator: '郑伟', role: '服务提供商', time: '2026-10-09 09:15' },
          { id: 'VH-038', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-10-09 09:12' },
        ],
      }),
      status: '审核中',
      createdAt: '2026-10-09 09:12',
      admissionCode: 'YT6HQ4MS',
      claimedAt: '2026-10-09 09:15',
      submittedAt: '2026-10-13 16:40',
      attachments: FULL_MATERIALS,
    },
    // VA-013 百益→智联科技：审核中（呼应 VA-006 撤回——准入范围调整完成后重新发起，演示撤回→重发→再审核闭环）
    {
      ...baseTask({
        id: 'VA-013', pharma: PHARMA_BAIYI, provider: VENDOR_SMART, template: T['org-pharma'][0],
        history: [
          { id: 'VH-043', action: '提交', operator: '钱薇', role: '服务提供商', time: '2026-10-14 11:20', comment: '按调整后的准入范围重新提交全部材料。' },
          { id: 'VH-042', action: '发起', operator: '钱薇', role: '服务提供商', time: '2026-10-10 10:02' },
          { id: 'VH-041', action: '创建任务', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-10-10 10:00' },
        ],
      }),
      status: '审核中',
      createdAt: '2026-10-10 10:00',
      admissionCode: 'ZL8NW5RC',
      claimedAt: '2026-10-10 10:02',
      submittedAt: '2026-10-14 11:20',
      attachments: {
        'biz-license': ['智联科技-营业执照.pdf'],
        'drug-license': ['智联科技-药品经营许可证.pdf'],
        'bank-info': ['智联科技-开户许可证.pdf'],
        'legal-id': ['智联科技-法定代表人身份证明.pdf'],
        'poa': ['智联科技-授权委托书-盖章版.pdf'],
        'medical-quals': ['智联科技-医学人员资质-执业医师证.jpg', '智联科技-医学人员资质-医学学历证书.jpg'],
        'compliance-letter': ['智联科技-合规承诺书-盖章版.pdf'],
        'qaa': ['智联科技-质量保证协议-盖章版.pdf'],
      },
      createdBy: '赵宁',
    },
    // VA-014 百益→东方恒业：已驳回+按项结论（按项驳回机制主演示：2 项驳回带原因+其余通过，
    // 陈伟（东方恒业）登录可在原任务上修改驳回项后重新提交，通过项锁定无需重传）
    {
      ...baseTask({
        id: 'VA-014', pharma: PHARMA_BAIYI, provider: VENDOR_EAST, template: T['org-pharma'][0],
        history: [
          { id: 'VH-047', action: '驳回', operator: '赵宁', role: '企业管理员 · 合规部', time: '2026-10-15 16:20', comment: '退回修改：2 项被驳回（医学相关人员资质证明、质量保证协议），其余 9 项通过、无需重传。' },
          { id: 'VH-046', action: '提交', operator: '陈伟', role: '服务提供商', time: '2026-10-12 14:10' },
          { id: 'VH-045', action: '发起', operator: '陈伟', role: '服务提供商', time: '2026-10-11 09:33' },
          { id: 'VH-044', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-10-11 09:30' },
        ],
      }),
      status: '已驳回',
      createdAt: '2026-10-11 09:30',
      admissionCode: 'DF3TW8XK',
      claimedAt: '2026-10-11 09:33',
      submittedAt: '2026-10-12 14:10',
      reviewedAt: '2026-10-15 16:20',
      reviewedBy: '赵宁',
      attachments: FULL_MATERIALS,
      itemVerdicts: {
        'biz-license': { verdict: 'pass' },
        'drug-license': { verdict: 'pass' },
        'bank-info': { verdict: 'pass' },
        'legal-id': { verdict: 'pass' },
        'poa': { verdict: 'pass' },
        'medical-quals': { verdict: 'reject', reason: '资质证明照片不清晰且未体现人员姓名，请重新拍摄上传。' },
        'compliance-letter': { verdict: 'pass' },
        'qaa': { verdict: 'reject', reason: '质量保证协议缺少质量负责人签字页，请补充完整后重新上传。' },
      },
    },
    // VA-015 百益→恒达推广：审核中（服务商演示四态之一「准入审核中」的唯一在途任务——
    // 恒达尚无合作关系，唐悦登录后工作台为「准入进行中」引导页，业务页被拦截）
    {
      ...baseTask({
        id: 'VA-015', pharma: PHARMA_BAIYI, provider: VENDOR_HENGDA, template: T['org-pharma'][0],
        history: [
          { id: 'VH-050', action: '提交', operator: '唐悦', role: '服务提供商', time: '2026-11-28 11:20', comment: '已按材料模板逐项上传，提交药厂审核。' },
          { id: 'VH-049', action: '发起', operator: '唐悦', role: '服务提供商', time: '2026-11-28 11:05' },
          { id: 'VH-048', action: '创建任务', operator: '王敏', role: '企业管理员 · 合规部', time: '2026-11-28 11:00' },
        ],
      }),
      status: '审核中',
      createdAt: '2026-11-28 11:00',
      admissionCode: 'HD5N8WQK',
      claimedAt: '2026-11-28 11:05',
      submittedAt: '2026-11-28 11:20',
      attachments: FULL_MATERIALS,
    },
  ];
}

// ─── 清单校验（提交前按任务快照项校验；供表单与 store 共用）────────────────────

export interface AccessValidation {
  /** 必传文件缺失项 */
  missingFiles: AccessTemplateItem[];
  /** 数量不足项（图片类最少张数） */
  insufficient: AccessTemplateItem[];
  /** 必填填写项缺失 */
  missingForms: AccessTemplateItem[];
  readonly all: number;
}

export function isUploadKind(kind: AccessItemKind): boolean {
  return kind === 'file' || kind === 'image';
}

export function validateApplication(
  items: AccessTemplateItem[],
  input: Pick<VendorMaterialInput, 'itemResponses' | 'attachments'>,
): AccessValidation {
  const missingFiles: AccessTemplateItem[] = [];
  const insufficient: AccessTemplateItem[] = [];
  const missingForms: AccessTemplateItem[] = [];
  for (const item of items) {
    if (item.kind === 'checklist') continue; // 审核方核查项，服务提供方不作答
    if (isUploadKind(item.kind)) {
      const files = (input.attachments[item.key] ?? []).filter((f) => f.trim());
      // 文件类固定一份（上传端仅保留一份）；图片类按模板设置的最少张数校验
      if (files.length === 0) {
        if (item.required) missingFiles.push(item);
      } else if (item.kind === 'image' && item.minCount && files.length < item.minCount) {
        insufficient.push(item);
      }
    } else {
      if (item.required && !String(input.itemResponses[item.key] ?? '').trim()) missingForms.push(item);
    }
  }
  return {
    missingFiles,
    insufficient,
    missingForms,
    get all() {
      return missingFiles.length + insufficient.length + missingForms.length;
    },
  };
}

// ─── Provider ─────────────────────────────────────────────────────────────────

interface PersistState {
  v: 11;
  pharmaTemplates: Record<string, PharmaAccessTemplate[]>;
  records: VendorAccessRecord[];
}

function loadPersisted(): PersistState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistState;
    if (parsed.v !== 11 || !parsed.records || !parsed.pharmaTemplates) return null;
    // 追加种子补种：已有浏览器不会重播种子，晚于持久化数据加入的种子任务（如 VA-015 审核中演示）
    // 按 id 并入，不触碰任何已有记录
    const missing = seedRecords().filter((s) => !parsed.records.some((r) => r.id === s.id));
    return missing.length ? { ...parsed, records: [...parsed.records, ...missing] } : parsed;
  } catch {
    return null;
  }
}

export function VendorAccessProvider({ children }: { children: ReactNode }) {
  const { principal, can, previewReadOnly, logAudit } = usePermission();
  // 消息中心：审核结果投影给服务商侧具体收件人（收件人解析失败则静默丢弃，演示口径）
  const { push: mcPush } = useMessageCenter();
  const initial = useRef<PersistState | null>(null);
  if (initial.current === null) initial.current = loadPersisted();

  const [records, setRecords] = useState<VendorAccessRecord[]>(() => initial.current?.records ?? seedRecords());
  const [templates, setTemplates] = useState<Record<string, PharmaAccessTemplate[]>>(
    () => initial.current?.pharmaTemplates ?? seedTemplates(),
  );
  const seeded = useRef(!initial.current);

  // 持久化（原型口径：本地模拟）
  useEffect(() => {
    if (seeded.current) {
      // 首次挂载（种子态）即落盘，保证刷新后与首次一致
      seeded.current = false;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 11, pharmaTemplates: templates, records }));
    } catch {
      /* 忽略配额异常（原型数据量小） */
    }
  }, [templates, records]);

  /** 当前登录租户 org id（PLATFORM 主体为空串；服务商侧归属过滤与操作校验使用） */
  const myTenantId = principal.realm === 'TENANT' ? principal.tenantId : '';
  /** 当前登录药厂租户 org id（非药厂租户为空串；药厂侧操作校验使用） */
  const myPharmaTenantId =
    principal.realm === 'TENANT' && principal.tenantKind === 'pharma' ? principal.tenantId : '';

  // 服务商可见任务：归属本服务商主体（待领取未绑定/他厂任务天然不可见——Mock 数据隔离）
  const myTasks = useMemo(
    () => (myTenantId ? records.filter((r) => r.providerTenantId === myTenantId) : []),
    [records, myTenantId],
  );

  // 准入全流程审计（操作人/时间/状态变化/原因 均落审计日志）
  const auditAccess = useCallback(
    (action: string, target: string, reason: string, afterSummary?: string, beforeSummary?: string) => {
      logAudit({
        module: '服务提供方准入',
        action,
        target,
        resource: 'vendor-access',
        reason,
        ...(afterSummary ? { afterSummary } : {}),
        ...(beforeSummary ? { beforeSummary } : {}),
      });
    },
    [logAudit],
  );

  const operator = { name: principal.name };
  const principalRoleLabel: VendorAccessHistory['role'] =
    principal.realm === 'TENANT' && principal.tenantKind === 'pharma'
      ? '企业管理员 · 合规部'
      : '服务提供商';
  const isVendorSide = can('vendor-access', 'submit') && !previewReadOnly;
  const isReviewer = can('vendor-access', 'approve') && !previewReadOnly;
  const canIssueTask = isReviewer && can('vendor-access', 'create');
  const canEditTemplate = can('vendor-access', 'edit') && !previewReadOnly;

  const nextRecordId = useCallback(() => {
    const max = records.reduce((m, r) => Math.max(m, Number(r.id.replace(/[^0-9]/g, '')) || 0), 0);
    return `VA-${String(max + 1).padStart(3, '0')}`;
  }, [records]);

  const nextHistoryId = useCallback(() => {
    const max = records.reduce(
      (m, r) => Math.max(m, ...r.history.map((h) => Number(h.id.replace(/[^0-9]/g, '')) || 0)),
      0,
    );
    return `VH-${String(max + 1).padStart(3, '0')}`;
  }, [records]);

  const pushHistory = useCallback(
    (record: VendorAccessRecord, action: VendorAccessHistory['action'], comment?: string): VendorAccessHistory[] => [
      { id: nextHistoryId(), action, operator: operator.name, role: principalRoleLabel, time: stamp(), comment },
      ...record.history,
    ],
    [nextHistoryId, operator.name, principalRoleLabel],
  );

  // ── 归属与状态校验（任务 ID 绝不直接作为授权依据）────────────────────────────

  /** 药厂侧操作前置校验：任务存在 + 本厂归属 + 审核权限；返回错误文案或 undefined */
  const pharmaGuard = useCallback(
    (taskId: string, allowed: VendorAccessStatus[], actionLabel: string): { error?: string; task?: VendorAccessRecord } => {
      if (!isReviewer) return { error: '当前角色无准入审核权限' };
      const task = records.find((r) => r.id === taskId);
      if (!task) return { error: '任务不存在' };
      // 租户隔离：只能操作本厂发起的任务（以任务归属字段复核，不信任前端路由/参数）
      if (task.pharmaTenantId !== myPharmaTenantId) return { error: `仅可操作本厂发起的准入任务（${actionLabel}）` };
      if (allowed.length && !allowed.includes(task.status)) {
        return { error: `当前任务状态为「${task.status}」，不可${actionLabel}` };
      }
      return { task };
    },
    [isReviewer, myPharmaTenantId, records],
  );

  /** 服务商侧操作前置校验：任务存在 + 归属本服务商主体 + 状态窗口开放 */
  const vendorGuard = useCallback(
    (taskId: string, allowed: VendorAccessStatus[], actionLabel: string): { error?: string; task?: VendorAccessRecord } => {
      if (!isVendorSide) return { error: '当前角色无准入材料提交权限' };
      const task = records.find((r) => r.id === taskId);
      if (!task) return { error: '任务不存在' };
      if (task.providerTenantId !== myTenantId) return { error: '该任务未绑定本服务提供方主体，无权操作' };
      if (allowed.length && !allowed.includes(task.status)) {
        return { error: `当前任务状态为「${task.status}」，不可${actionLabel}` };
      }
      return { task };
    },
    [isVendorSide, myTenantId, records],
  );

  // ── 模板管理（药厂侧）──────────────────────────────────────────────────────

  /** R16：模板内容增删改升版后，在途任务留痕记录「模板升级」事件（任务仍按创建时快照执行，不受影响） */
  const markTemplateUpgraded = useCallback(
    (templateId: string, templateName: string, newVersion: number) => {
      setRecords((prev) =>
        prev.map((r) =>
          r.templateId === templateId && ['待领取', '待服务商提交', '审核中'].includes(r.status)
            ? { ...r, history: pushHistory(r, '模板升级', `模板「${templateName}」升级至 V${newVersion}；本任务按创建时点快照执行，不受影响。`) }
            : r,
        ),
      );
    },
    [pushHistory],
  );

  const ensureTemplatesFor = useCallback(
    (pharmaTenantId: string): PharmaAccessTemplate[] => {
      const existing = templates[pharmaTenantId];
      if (existing && existing.length > 0) return existing;
      const init = [
        makeTemplate({ id: `pt-${pharmaTenantId}-default`, name: '默认模板', items: defaultTemplateItems(), enabled: true, version: 1, updatedAt: stamp(), updatedBy: operator.name }),
      ];
      setTemplates((prev) => (prev[pharmaTenantId] ? prev : { ...prev, [pharmaTenantId]: init }));
      return init;
    },
    [templates, operator.name],
  );

  const templatesOf = useCallback(
    (pharmaTenantId: string) => templates[pharmaTenantId] ?? [],
    [templates],
  );

  const enabledTemplateOf = useCallback(
    (pharmaTenantId: string) => (templates[pharmaTenantId] ?? []).find((t) => t.enabled),
    [templates],
  );

  const mutateTemplates = useCallback(
    (pharmaTenantId: string, fn: (list: PharmaAccessTemplate[]) => PharmaAccessTemplate[]) => {
      setTemplates((prev) => ({ ...prev, [pharmaTenantId]: fn(prev[pharmaTenantId] ?? []) }));
    },
    [],
  );

  const createTemplate = useCallback(
    (pharmaTenantId: string, name: string, init: TemplateInitSource): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const trimmed = name.trim();
      if (trimmed.length < 2) return { ok: false, error: '模板名称不能少于 2 个字符' };
      const list = templates[pharmaTenantId] ?? [];
      if (list.some((t) => t.name === trimmed)) return { ok: false, error: '已存在同名模板' };
      let items: AccessTemplateItem[];
      if (init.type === 'blank') items = [];
      else if (init.type === 'default') items = defaultTemplateItems();
      else {
        const src = list.find((t) => t.id === init.sourceTemplateId);
        if (!src) return { ok: false, error: '来源模板不存在' };
        items = src.items.map((i) => ({ ...i }));
      }
      const created = makeTemplate({ id: `pt-${Date.now().toString(36)}`, name: trimmed, items, enabled: false, version: 1, updatedAt: stamp(), updatedBy: operator.name });
      mutateTemplates(pharmaTenantId, (l) => [...l, created]);
      auditAccess('新建准入模板', `${tenantById(pharmaTenantId)?.name ?? pharmaTenantId} · ${trimmed}`, `初始化方式：${init.type === 'blank' ? '空白' : init.type === 'default' ? '系统默认模板' : '复制现有模板'}`, `${items.length} 项`);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, mutateTemplates, operator.name, templates],
  );

  const renameTemplate = useCallback(
    (pharmaTenantId: string, templateId: string, name: string): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const trimmed = name.trim();
      if (trimmed.length < 2) return { ok: false, error: '模板名称不能少于 2 个字符' };
      const list = templates[pharmaTenantId] ?? [];
      if (list.some((t) => t.id !== templateId && t.name === trimmed)) return { ok: false, error: '已存在同名模板' };
      mutateTemplates(pharmaTenantId, (l) => l.map((t) => (t.id === templateId ? { ...t, name: trimmed, updatedAt: stamp(), updatedBy: operator.name } : t)));
      auditAccess('重命名准入模板', trimmed, '模板重命名');
      return { ok: true };
    },
    [auditAccess, canEditTemplate, mutateTemplates, operator.name, templates],
  );

  const deleteTemplate = useCallback(
    (pharmaTenantId: string, templateId: string): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const list = templates[pharmaTenantId] ?? [];
      const target = list.find((t) => t.id === templateId);
      if (!target) return { ok: false, error: '模板不存在' };
      if (target.enabled) return { ok: false, error: '启用中的模板不可删除，请先切换其他模板' };
      mutateTemplates(pharmaTenantId, (l) => l.filter((t) => t.id !== templateId));
      auditAccess('删除准入模板', target.name, '模板删除', `${target.items.length} 项一并移除`);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, mutateTemplates, templates],
  );

  const enableTemplate = useCallback(
    (pharmaTenantId: string, templateId: string): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const list = templates[pharmaTenantId] ?? [];
      const target = list.find((t) => t.id === templateId);
      if (!target) return { ok: false, error: '模板不存在' };
      if (target.enabled) return { ok: false, error: '该模板已是启用中' };
      if (target.items.length === 0) return { ok: false, error: '空模板不可启用，请先添加准入项' };
      const current = list.find((t) => t.enabled);
      mutateTemplates(pharmaTenantId, (l) =>
        l.map((t) => (t.id === templateId ? { ...t, enabled: true, updatedAt: stamp(), updatedBy: operator.name } : t.enabled ? { ...t, enabled: false } : t)),
      );
      auditAccess('切换启用准入模板', `${tenantById(pharmaTenantId)?.name ?? pharmaTenantId} · ${target.name}`, '模板启用切换', `启用「${target.name}」${current ? `，停用「${current.name}」` : ''}；在途任务按创建时点快照不受影响`);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, mutateTemplates, operator.name, templates],
  );

  const saveItem = useCallback(
    (pharmaTenantId: string, templateId: string, item: AccessTemplateItem): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      if (!item.name.trim()) return { ok: false, error: '请填写项名称' };
      if (item.kind === 'checklist') return { ok: false, error: '核查项为系统内置内容，不可新增或修改' };
      // 「核查清单」分组为系统内置核查项专用（文档 STb8Kz 字段表）：手工材料项不能使用
      if (item.group.trim() === '核查清单') return { ok: false, error: '「核查清单」分组为系统内置核查项专用，手工材料项不可使用' };
      if (item.kind === 'form-select' && (item.options?.length ?? 0) < 2) {
        return { ok: false, error: '单选项须配置至少 2 个选项' };
      }
      const list = templates[pharmaTenantId] ?? [];
      const template = list.find((t) => t.id === templateId);
      if (!template) return { ok: false, error: '模板不存在' };
      const exists = template.items.some((i) => i.key === item.key);
      const newVersion = (template.version ?? 1) + 1;
      mutateTemplates(pharmaTenantId, (l) =>
        l.map((t) =>
          t.id === templateId
            ? {
                ...t,
                items: exists ? t.items.map((i) => (i.key === item.key ? item : i)) : [...t.items, item],
                knownGroups: [...new Set([...(t.knownGroups ?? []), item.group])],
                version: newVersion,
                updatedAt: stamp(),
                updatedBy: operator.name,
              }
            : t,
        ),
      );
      auditAccess(exists ? '修改准入项' : '新增准入项', `${template.name} · ${item.name}`, `${exists ? '修改' : '新增'}${kindLabel(item.kind)}（模板升版 V${newVersion}）`, item.required ? '必传/必填' : '选传/选填');
      markTemplateUpgraded(templateId, template.name, newVersion);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, markTemplateUpgraded, mutateTemplates, operator.name, templates],
  );

  const removeItem = useCallback(
    (pharmaTenantId: string, templateId: string, itemKey: string): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const list = templates[pharmaTenantId] ?? [];
      const template = list.find((t) => t.id === templateId);
      if (!template) return { ok: false, error: '模板不存在' };
      const target = template.items.find((i) => i.key === itemKey);
      if (!target) return { ok: false, error: '准入项不存在' };
      if (target.kind === 'checklist') return { ok: false, error: '核查项为系统内置内容，不可删除' };
      const newVersion = (template.version ?? 1) + 1;
      mutateTemplates(pharmaTenantId, (l) =>
        l.map((t) => (t.id === templateId ? { ...t, items: t.items.filter((i) => i.key !== itemKey), version: newVersion, updatedAt: stamp(), updatedBy: operator.name } : t)),
      );
      auditAccess('删除准入项', `${template.name} · ${target.name}`, `删除模板项（模板升版 V${newVersion}）`);
      markTemplateUpgraded(templateId, template.name, newVersion);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, markTemplateUpgraded, mutateTemplates, operator.name, templates],
  );

  const removeGroup = useCallback(
    (pharmaTenantId: string, templateId: string, group: string): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const list = templates[pharmaTenantId] ?? [];
      const template = list.find((t) => t.id === templateId);
      if (!template) return { ok: false, error: '模板不存在' };
      const groupItems = template.items.filter((i) => i.group === group);
      if (groupItems.length === 0) return { ok: false, error: '该大项不存在' };
      if (groupItems.some((i) => i.kind === 'checklist')) return { ok: false, error: '该大项包含系统内置核查项，不可整组删除' };
      const requiredCount = groupItems.filter((i) => i.required).length;
      const newVersion = (template.version ?? 1) + 1;
      mutateTemplates(pharmaTenantId, (l) =>
        l.map((t) =>
          t.id === templateId
            ? {
                ...t,
                // 组名保留在 knownGroups：删除后新建项仍可重新选择该大项
                items: t.items.filter((i) => i.group !== group),
                knownGroups: [...new Set([...(t.knownGroups ?? []), group])],
                version: newVersion,
                updatedAt: stamp(),
                updatedBy: operator.name,
              }
            : t,
        ),
      );
      auditAccess('删除准入大项', `${template.name} · ${group}`, `整组删除 ${groupItems.length} 项（必传 ${requiredCount} 项，模板升版 V${newVersion}）`, '组名已保留，新建项时可重新选择');
      markTemplateUpgraded(templateId, template.name, newVersion);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, markTemplateUpgraded, mutateTemplates, operator.name, templates],
  );

  const moveItem = useCallback(
    (pharmaTenantId: string, templateId: string, itemKey: string, dir: -1 | 1): VendorAccessOpResult => {
      if (!canEditTemplate) return { ok: false, error: '当前角色无准入模板配置权限' };
      const list = templates[pharmaTenantId] ?? [];
      const template = list.find((t) => t.id === templateId);
      if (!template) return { ok: false, error: '模板不存在' };
      const idx = template.items.findIndex((i) => i.key === itemKey);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= template.items.length) return { ok: false, error: '已到边界' };
      const items = [...template.items];
      const [moved] = items.splice(idx, 1);
      items.splice(to, 0, moved);
      // R16：审查项内容有任何增删改版本自动 +1（排序调整属内容变更）
      const newVersion = (template.version ?? 1) + 1;
      mutateTemplates(pharmaTenantId, (l) => l.map((t) => (t.id === templateId ? { ...t, items, version: newVersion, updatedAt: stamp(), updatedBy: operator.name } : t)));
      auditAccess('调整准入项排序', `${template.name} · ${moved.name}`, `排序${dir === -1 ? '上移' : '下移'}（模板升版 V${newVersion}）`);
      markTemplateUpgraded(templateId, template.name, newVersion);
      return { ok: true };
    },
    [auditAccess, canEditTemplate, markTemplateUpgraded, mutateTemplates, operator.name, templates],
  );

  // ── 药厂：任务发起（准入码制）与流转 ───────────────────────────────────────

  /** 创建任务：只选模板（不指定服务商）；创建即生成一次性准入码，进入待领取 */
  const createTask = useCallback(
    (input: VendorAccessTaskInput): VendorAccessOpResult => {
      if (!canIssueTask) return { ok: false, error: '当前角色无发起准入任务权限' };
      if (!myPharmaTenantId) return { ok: false, error: '仅药厂侧可发起准入任务' };
      if (!input.templateId) return { ok: false, error: '请选择材料模板' };
      const template = (templates[myPharmaTenantId] ?? []).find((t) => t.id === input.templateId);
      if (!template) return { ok: false, error: '所选模板不存在' };
      if (!template.enabled) return { ok: false, error: '所选模板已停用，不可发起准入任务' };
      if (template.items.length === 0) return { ok: false, error: '所选模板为空模板，请先在「准入模板」中配置准入项' };
      const pharmaName = principal.realm === 'TENANT' ? principal.tenantName : myPharmaTenantId;
      const now = stamp();
      const code = genAdmissionCode();
      const created: VendorAccessRecord = {
        ...baseTaskShape({
          pharmaTenantId: myPharmaTenantId,
          pharmaName,
          pharmaCode: getTenantRegistrySnapshot().tenants.find((t) => t.enterpriseOrgId === myPharmaTenantId)?.primaryCode,
          template,
        }),
        id: nextRecordId(),
        status: '待领取',
        createdAt: now,
        createdBy: operator.name,
        admissionCode: code,
        history: [{ id: nextHistoryId(), action: '创建任务', operator: operator.name, role: principalRoleLabel, time: now, comment: `模板：${template.name} ${templateVersionLabel(template)}；准入码 ${code} 已生成（一次性，待服务提供方发起准入）` }],
      };
      setRecords((prev) => [created, ...prev]);
      auditAccess('创建准入任务', `${pharmaName} · 准入码 ${code}`, '药厂创建任务并生成一次性准入码（撮合线下进行）', `状态：— → 待领取 · ${now} · 模板 ${template.name} ${templateVersionLabel(template)}`);
      return { ok: true, taskId: created.id, admissionCode: code };
    },
    [auditAccess, canIssueTask, myPharmaTenantId, nextHistoryId, nextRecordId, operator.name, principal, principalRoleLabel, templates],
  );

  /** 重新生成准入码（仅待领取；旧码立即作废） */
  const regenerateCode = useCallback(
    (taskId: string): VendorAccessOpResult => {
      if (!canIssueTask) return { ok: false, error: '当前角色无管理准入码权限' };
      const g = pharmaGuard(taskId, ['待领取'], '重新生成码');
      if (g.error || !g.task) return { ok: false, error: g.error };
      const task = g.task;
      const newCode = genAdmissionCode();
      const now = stamp();
      setRecords((prev) =>
        prev.map((r) => (r.id === taskId ? { ...r, admissionCode: newCode, history: pushHistory(r, '重新生成码', `旧码 ${task.admissionCode ?? '—'} 作废，新码 ${newCode}`) } : r)),
      );
      auditAccess('重新生成准入码', `${task.pharmaName} · ${task.admissionCode ?? '—'} → ${newCode}`, '旧准入码作废，生成新码', `状态：待领取 · ${now}`);
      return { ok: true, admissionCode: newCode };
    },
    [auditAccess, canIssueTask, pharmaGuard, pushHistory],
  );

  /** 服务商输入准入码发起准入：码存在且待领取 → 绑定本服务商主体（码一次性；同方向在途拦截） */
  const claimTask = useCallback(
    (code: string): VendorAccessOpResult => {
      if (!isVendorSide) return { ok: false, error: '当前角色无发起准入权限' };
      if (!myTenantId) return { ok: false, error: '仅服务提供方侧可发起准入' };
      const key = code.trim().toUpperCase();
      if (key.length !== 8) return { ok: false, error: '请输入 8 位准入码' };
      // 演示固定码 12345678：命中任意待领取任务（按创建时间最早优先）
      const task = key === DEMO_ADMISSION_CODE
        ? records
            .filter((r) => r.status === '待领取')
            .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))[0]
        : records.find((r) => r.admissionCode === key);
      if (!task) return { ok: false, error: '准入码不存在，请向药厂核对后重新输入' };
      if (task.status !== '待领取') return { ok: false, error: '该准入码已被使用或已失效' };
      // 同方向合作状态拦截：已合作中或已暂停时不再走重复准入
      const existingRel = relationshipBetween(task.pharmaTenantId, myTenantId);
      if (existingRel?.status === 'active') {
        return {
          ok: false,
          error: `贵司与「${task.pharmaName}」已在合作中（${existingRel.source === 'manual' ? '外部已准入' : '已完成准入'}），无需重复准入`,
        };
      }
      if (existingRel?.status === 'stopped') {
        return {
          ok: false,
          error: `贵司与「${task.pharmaName}」的合作当前处于已停止状态，请由药厂在合作关系中恢复合作，无需重新准入`,
        };
      }
      // 同方向在途拦截：该药厂 × 本服务商已有待服务商提交/审核中/已驳回任务时不允许重复发起
      const open = records.find(
        (r) =>
          r.pharmaTenantId === task.pharmaTenantId &&
          r.providerTenantId === myTenantId &&
          ['待服务商提交', '审核中', '已驳回'].includes(r.status),
      );
      if (open) {
        return {
          ok: false,
          error: open.status === '已驳回'
            ? `与「${task.pharmaName}」存在被驳回待修改的准入任务，请直接在原任务中修改重提或由药厂撤回`
            : `与「${task.pharmaName}」已存在在途准入任务（每家药厂同一时间只允许一条在途），请先完成或由药厂撤回`,
        };
      }
      const now = stamp();
      setRecords((prev) =>
        prev.map((r) =>
          r.id === task.id
            ? { ...r, providerTenantId: myTenantId, status: '待服务商提交', claimedAt: now, history: pushHistory(r, '发起', '输入准入码发起准入，绑定本服务提供方主体。') }
            : r,
        ),
      );
      auditAccess('发起准入', `${task.pharmaName} × ${principal.realm === 'TENANT' ? principal.tenantName : ''}`, `输入准入码 ${key} 发起准入${key === DEMO_ADMISSION_CODE ? '（演示固定码）' : '（一次性消费）'}`, `状态：待领取 → 待服务提供方提交 · ${now}`);
      return { ok: true, taskId: task.id };
    },
    [auditAccess, isVendorSide, myTenantId, principal, pushHistory, records],
  );

  const withdrawTask = useCallback(
    (taskId: string, reason?: string): VendorAccessOpResult => {
      if (!canIssueTask) return { ok: false, error: '当前角色无撤回任务权限' };
      const g = pharmaGuard(taskId, ['待领取', '待服务商提交', '审核中', '已驳回'], '撤回任务');
      if (g.error || !g.task) return { ok: false, error: g.error };
      const trimmed = (reason ?? '').trim();
      const task = g.task;
      const now = stamp();
      setRecords((prev) =>
        prev.map((r) => (r.id === taskId ? { ...r, status: '已撤回', ...(trimmed ? { withdrawalReason: trimmed } : {}), history: pushHistory(r, '撤回', trimmed || undefined) } : r)),
      );
      auditAccess('撤回准入任务', `${task.pharmaName} × ${task.vendorName}`, trimmed || '（未填写撤回原因）', `状态：${task.status} → 已撤回 · ${now}`);
      return { ok: true };
    },
    [auditAccess, canIssueTask, pharmaGuard, pushHistory],
  );

  const rejectTask = useCallback(
    (taskId: string, verdicts: Array<{ key: string; verdict: 'pass' | 'reject'; reason?: string }>): VendorAccessOpResult => {
      if (!isReviewer) return { ok: false, error: '当前角色无准入审核权限' };
      const g = pharmaGuard(taskId, ['审核中'], '驳回');
      if (g.error || !g.task) return { ok: false, error: g.error };
      const task = g.task;
      // 按项结论：快照内材料/填写项（核查类除外）必须逐项显式标记；驳回项原因必填
      const reviewable = task.requirementSnapshot.items.filter((i) => i.kind !== 'checklist');
      const byKey = new Map(verdicts.map((v) => [v.key, v]));
      const unmarked = reviewable.filter((i) => !byKey.get(i.key));
      if (unmarked.length) return { ok: false, error: `还有 ${unmarked.length} 项未标记结论（${unmarked.map((i) => i.name).join('、')}）` };
      const rejects = reviewable.filter((i) => byKey.get(i.key)?.verdict === 'reject');
      if (!rejects.length) return { ok: false, error: '全部项均已标记通过，请直接「审核通过」' };
      // R7：驳回项必须逐项填写原因，至少 5 个字（不足视为未填写原因）
      const noReason = rejects.filter((i) => (byKey.get(i.key)?.reason ?? '').trim().length < 5);
      if (noReason.length) {
        return { ok: false, error: `尚有 ${noReason.length} 个驳回项未填写原因（至少 5 字）：${noReason.map((i) => i.name).join('、')}` };
      }
      const verdictMap: Record<string, AccessItemVerdict> = {};
      for (const i of reviewable) {
        const v = byKey.get(i.key)!;
        verdictMap[i.key] = v.verdict === 'reject' ? { verdict: 'reject', reason: (v.reason ?? '').trim() } : { verdict: 'pass' };
      }
      const passes = reviewable.length - rejects.length;
      const now = stamp();
      const summary = `驳回 ${rejects.length} 项：${rejects.map((i) => `${i.name}（${verdictMap[i.key].reason}）`).join('；')}`;
      setRecords((prev) =>
        prev.map((r) =>
          r.id === taskId
            ? {
                ...r,
                status: '已驳回',
                reviewedAt: now,
                reviewedBy: operator.name,
                itemVerdicts: verdictMap,
                history: pushHistory(r, '驳回', `退回修改：${rejects.length} 项被驳回（${rejects.map((i) => i.name).join('、')}），其余 ${passes} 项通过、无需重传。`),
              }
            : r,
        ),
      );
      auditAccess('准入审核驳回', `${task.pharmaName} × ${task.vendorName}`, summary, `状态：审核中 → 已驳回（退回修改） · ${now} · ${rejects.length} 项驳回 / ${passes} 项通过`);
      // 消息投影：驳回 → 服务商补正人待办（仅需修改驳回项后重提；通过项已锁定）
      const fixerId = providerAdminOf(task.providerTenantId);
      if (fixerId && task.providerTenantId) {
        mcPush({
          id: `mc-va-reject-${task.id}-${Date.now()}`,
          recipientUserId: fixerId,
          workspaceKey: task.providerTenantId,
          tab: '待办',
          type: '准入',
          title: `准入被驳回：${rejects.length} 项需修改`,
          desc: `${task.pharmaName} · 其余 ${passes} 项已通过锁定，仅需修改驳回项后重新提交`,
          status: 'pending',
          deadline: '建议 3 个工作日内重新提交',
          level: 'before3',
          target: { page: 'vendor-access' },
        });
      }
      return { ok: true };
    },
    [auditAccess, isReviewer, operator.name, pharmaGuard, pushHistory, mcPush],
  );

  /** 药厂：审核通过（审核中 → 已准入；不填任何日期，确认即通过，长期有效；合作关系幂等联动） */
  const approveTask = useCallback(
    (taskId: string): VendorAccessOpResult => {
      if (!isReviewer) return { ok: false, error: '当前角色无准入审核权限' };
      const g = pharmaGuard(taskId, ['审核中'], '审核通过');
      if (g.error || !g.task) return { ok: false, error: g.error };
      const task = g.task;
      // 审核中任务必已发起（providerTenantId 有值）；防御式校验
      if (!task.providerTenantId) return { ok: false, error: '任务未绑定服务提供方，无法审核（本地模拟数据异常）' };
      // 准入→合作联动：通过前校验对方平台服务正常，随后创建/激活合作关系
      const providerTenant = tenantById(task.providerTenantId);
      if (!providerTenant) {
        return { ok: false, error: `未找到「${task.vendorName || task.providerTenantId}」的服务提供方企业登记，无法核对合作关系` };
      }
      if (!tenantLoginAllowed(task.providerTenantId)) {
        return { ok: false, error: '对方平台服务已暂停，暂不可通过准入' };
      }
      const coop = ensureRelationshipFromAccess({
        pharmaTenantId: task.pharmaTenantId,
        providerTenantId: task.providerTenantId,
        actor: operator.name,
      });
      if (!coop.ok) return { ok: false, error: coop.error ?? '合作关系核对失败，审核未生效' };
      const now = stamp();
      setRecords((prev) =>
        prev.map((r) =>
          r.id === taskId
            ? {
                ...r,
                status: '已准入',
                reviewedAt: now,
                reviewedBy: operator.name,
                approvedAt: now,
                history: pushHistory(r, '通过', `审核通过：已准入（长期有效，不设有效期起止）${coop.created ? '；已同步创建合作关系（来源：准入审核通过）' : ''}`),
              }
            : r,
        ),
      );
      auditAccess('准入审核通过', `${task.pharmaName} × ${task.vendorName}`, '审核通过（长期有效）', `状态：审核中 → 已准入 · ${now}`);
      if (coop.created) {
        auditAccess(
          '创建合作关系（准入联动）',
          `${task.pharmaName} × ${task.vendorName}`,
          'COOPERATION_CREATED_BY_ACCESS',
          `合作关系生效 · 生效起点 ${now}`,
        );
      }
      // 消息投影：准入通过 → 服务商侧通知（合作关系已生效）
      const approvedNotifyId = providerAdminOf(task.providerTenantId);
      if (approvedNotifyId && task.providerTenantId) {
        mcPush({
          id: `mc-va-approve-${task.id}-${Date.now()}`,
          recipientUserId: approvedNotifyId,
          workspaceKey: task.providerTenantId,
          tab: '通知',
          type: '准入',
          title: '准入已通过，合作关系已生效',
          desc: `${task.pharmaName} · 已准入（长期有效）`,
          jump: true,
          target: { page: 'vendor-access' },
        });
      }
      return { ok: true, coopCreated: !!coop.created };
    },
    [auditAccess, isReviewer, operator.name, pharmaGuard, pushHistory, mcPush],
  );

  // ── 服务商：任务内提交材料（不提供任何药厂搜索/自主发起能力）────────────────

  const submitTaskMaterial = useCallback(
    (taskId: string, input: VendorMaterialInput): VendorAccessOpResult => {
      if (!isVendorSide) return { ok: false, error: '当前角色无准入材料提交权限' };
      const g = vendorGuard(taskId, ['待服务商提交', '已驳回'], '提交材料');
      if (g.error || !g.task) return { ok: false, error: g.error };
      const task = g.task;
      // 重提场景：已驳回任务修改后重新提交（通过项材料已随表单带回、校验天然通过）
      const isResubmit = task.status === '已驳回';
      const prevRejects = Object.entries(task.itemVerdicts ?? {}).filter(([, v]) => v.verdict === 'reject');
      // 企业基础资料必填
      const base = ['vendorName', 'creditCode', 'legalRep', 'address', 'contactName', 'contactMobile'] as const;
      const missBase = base.filter((k) => !input[k].trim());
      if (missBase.length) {
        const labels: Record<string, string> = {
          vendorName: '公司名称', creditCode: '统一社会信用代码', legalRep: '法定代表人',
          address: '注册地址', contactName: '联系人姓名', contactMobile: '联系电话',
        };
        return { ok: false, error: `请补充：${missBase.map((k) => labels[k]).join('、')}` };
      }
      // 材料按任务快照校验（快照在任务创建时固化，与药厂模板后续调整无关）
      const v = validateApplication(task.requirementSnapshot.items, input);
      if (v.all > 0) {
        const parts: string[] = [];
        if (v.missingFiles.length) parts.push(`必传材料缺失（${v.missingFiles.map(itemLabel).join('、')}）`);
        if (v.insufficient.length) parts.push(`图片数量不足（${v.insufficient.map(itemLabel).join('、')}）`);
        if (v.missingForms.length) parts.push(`必填项未填（${v.missingForms.map(itemLabel).join('、')}）`);
        return { ok: false, error: `请补充后再提交：${parts.join('；')}` };
      }
      const now = stamp();
      setRecords((prev) =>
        prev.map((r) =>
          r.id === taskId
            ? {
                ...r,
                vendorName: input.vendorName.trim(),
                creditCode: input.creditCode.trim(),
                legalRep: input.legalRep.trim(),
                address: input.address.trim(),
                contactName: input.contactName.trim(),
                contactMobile: input.contactMobile.trim(),
                itemResponses: { ...input.itemResponses },
                attachments: Object.fromEntries(
                  Object.entries(input.attachments).map(([k, val]) => [k, val.filter((f) => f.trim())]),
                ),
                status: '审核中',
                submittedAt: now,
                // 重提时仅保留通过项结论（锁定不重传）；驳回项结论清除、待复审重新判定
                ...(isResubmit
                  ? { itemVerdicts: Object.fromEntries(Object.entries(task.itemVerdicts ?? {}).filter(([, v]) => v.verdict === 'pass')) }
                  : {}),
                history: pushHistory(r, '提交', isResubmit ? `按驳回原因修改 ${prevRejects.length} 项后重新提交，通过项材料保留。` : undefined),
              }
            : r,
        ),
      );
      auditAccess('提交准入材料', `${task.pharmaName} × ${task.vendorName}`, '服务提供方在任务授权范围内提交材料', `状态：${task.status} → 审核中 · ${now}`);
      return { ok: true };
    },
    [auditAccess, isVendorSide, pushHistory, vendorGuard],
  );

  const value: VendorAccessStore = useMemo(
    () => ({
      records,
      myTasks,
      ensureTemplatesFor,
      templatesOf,
      enabledTemplateOf,
      createTemplate,
      renameTemplate,
      deleteTemplate,
      enableTemplate,
      saveItem,
      removeItem,
      removeGroup,
      moveItem,
      createTask,
      regenerateCode,
      withdrawTask,
      rejectTask,
      approveTask,
      submitTaskMaterial,
      claimTask,
    }),
    [records, myTasks, ensureTemplatesFor, templatesOf, enabledTemplateOf, createTemplate, renameTemplate, deleteTemplate, enableTemplate, saveItem, removeItem, removeGroup, moveItem, createTask, regenerateCode, withdrawTask, rejectTask, approveTask, submitTaskMaterial, claimTask],
  );

  return <VendorAccessContext.Provider value={value}>{children}</VendorAccessContext.Provider>;
}

/** 任务记录的公共形状（创建/种子共用；快照随模板固化） */
function baseTaskShape(fields: {
  pharmaTenantId: string;
  pharmaName: string;
  pharmaCode?: string;
  template: PharmaAccessTemplate;
}): Pick<
  VendorAccessRecord,
  'providerTenantId' | 'vendorName' | 'creditCode' | 'legalRep' | 'address' | 'contactName' | 'contactMobile' |
  'pharmaTenantId' | 'pharmaName' | 'pharmaCode' | 'templateId' | 'templateVersion' |
  'itemResponses' | 'attachments' | 'requirementSnapshot' | 'history'
> {
  return {
    providerTenantId: undefined,
    vendorName: '',
    creditCode: '',
    legalRep: '',
    address: '',
    contactName: '',
    contactMobile: '',
    pharmaTenantId: fields.pharmaTenantId,
    pharmaName: fields.pharmaName,
    pharmaCode: fields.pharmaCode,
    templateId: fields.template.id,
    templateVersion: templateVersionLabel(fields.template),
    itemResponses: {},
    attachments: {},
    requirementSnapshot: snapOf(fields.template),
    history: [],
  };
}

function itemLabel(item: AccessTemplateItem): string {
  return item.name;
}

export function kindLabel(kind: AccessItemKind): string {
  switch (kind) {
    case 'file': return '文件类';
    case 'image': return '图片类';
    case 'form-text': return '文本';
    case 'form-number': return '数值';
    case 'form-date': return '日期';
    case 'form-select': return '单选';
    case 'checklist': return '核查项';
    default: return kind;
  }
}

export function useVendorAccess(): VendorAccessStore {
  const ctx = useContext(VendorAccessContext);
  if (!ctx) throw new Error('useVendorAccess must be used within VendorAccessProvider');
  return ctx;
}
