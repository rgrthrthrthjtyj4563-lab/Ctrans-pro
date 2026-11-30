/**
 * 品种授权弹窗（药厂侧）：新建 / 编辑品种授权、品种授权详情。
 * 仅服务于 BusinessAuthorization 页面；授权规则与数据仍在 cooperationModel：
 * - 授予即生效（页面不再录入生效 / 失效日期），授权时间 = 授予时刻；
 * - 编辑在原记录上改品种与区域（updateBusinessAuth），编号与授权时间不变；
 * - 授予 / 撤销原因不在页面录入，由页面传固定文案（服务商端详情与门页提示会展示）。
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { MultiSelect, type MultiSelectOption } from '../../components/MultiSelect';
import { StatusTag } from '../../components/StatusTag';
import { REGION_SCOPE_OPTIONS } from '../../data/permissions';
import {
  businessAuthRuntimeStatus,
  businessAuthStatusLabel,
  normalizeRegionName,
  type BusinessAuthorization as BusinessAuthRecord,
} from '../../data/cooperationModel';
import { useProductNames } from '../../hooks/useProductNames';
import { inputStyle } from '../permUi';

export interface VarietyAuthDetail {
  providerName: string;
  pharmaName: string;
  auth: BusinessAuthRecord;
  /** 展示用区域：品种行未指定时已回退关系区域授权 */
  regions: string[];
}

/** 新建 / 编辑表单值：授权品种 + 授权区域 */
export interface VarietyAuthFormValue {
  items: string[];
  lineRegions: string[];
}

const labelStyle: CSSProperties = { fontSize: 'var(--fs-12)', fontWeight: 500, color: '#667085', marginBottom: 6 };
const readOnlyStyle: CSSProperties = { ...inputStyle, background: '#F9FAFB' };
const STANDARD_REGION_OPTIONS: MultiSelectOption[] = REGION_SCOPE_OPTIONS.map((region) => ({ value: region, label: region }));

/**
 * 把既有区域名对齐到标准选项：历史数据带「省 / 市」后缀（如「陕西省」），标准选项不带（「陕西」）。
 * 能对上的换成标准值；对不上的保留原名并补进候选，保证编辑时已选区域都能显示、能移除。
 */
export function alignRegionValues(regions: string[]): { values: string[]; extraOptions: MultiSelectOption[] } {
  const extraOptions: MultiSelectOption[] = [];
  const values = regions.map((region) => {
    const match = STANDARD_REGION_OPTIONS.find((o) => normalizeRegionName(o.value) === normalizeRegionName(region));
    if (match) return match.value;
    if (!extraOptions.some((o) => o.value === region)) extraOptions.push({ value: region, label: region });
    return region;
  });
  return { values, extraOptions };
}

/** 字段名 + 右侧说明（MultiSelect 自带按钮语义，不再包在 label 里） */
function SelectField({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ ...labelStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>
          {label}
          {required && <span style={{ color: '#C73A3A', marginLeft: 2 }}>*</span>}
        </span>
        {hint && <span style={{ fontWeight: 400, color: 'var(--color-text-3)' }}>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** 新建（create）与编辑（edit）共用同一张表单：授权品种 + 授权区域 */
export function VarietyAuthFormModal({
  mode,
  providerName,
  pharmaName,
  varietyOptions,
  extraVarietyOptions,
  initial,
  extraRegionOptions,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  providerName: string;
  pharmaName: string;
  /** 品种候选：显示名走统一口径，value 为既有名称登记键；不可单独登记的品种带 disabled + note */
  varietyOptions: MultiSelectOption[];
  /** 编辑对象里已登记、但候选未覆盖的历史名称（补进候选，保证已选项可见、可移除） */
  extraVarietyOptions?: MultiSelectOption[];
  /** edit 模式的初始值（区域已对齐标准选项，见 alignRegionValues） */
  initial?: VarietyAuthFormValue;
  /** 标准区域选项之外、该记录已选的区域（如历史数据里的「山东省」），仅 edit 时追加进候选 */
  extraRegionOptions?: MultiSelectOption[];
  onClose: () => void;
  /** 返回 ok=false 时在弹窗内展示 error */
  onSubmit: (value: VarietyAuthFormValue) => { ok: boolean; error?: string };
}) {
  const [items, setItems] = useState<string[]>(initial?.items ?? []);
  const [lineRegions, setLineRegions] = useState<string[]>(initial?.lineRegions ?? []);
  const [error, setError] = useState('');
  const isEdit = mode === 'edit';
  const regionOptions = [...STANDARD_REGION_OPTIONS, ...(extraRegionOptions ?? [])];
  const allVarietyOptions = [...varietyOptions, ...(extraVarietyOptions ?? [])];

  function submit() {
    if (items.length === 0) return setError('请至少选择一个授权品种');
    if (lineRegions.length === 0) return setError('请至少选择一个授权区域');
    const result = onSubmit({ items, lineRegions });
    if (!result.ok) setError(result.error || (isEdit ? '保存失败' : '授权失败'));
  }

  return (
    <Modal
      open
      title={isEdit ? '编辑品种授权' : '新建品种授权'}
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={submit}>{isEdit ? '保存' : '确认授予'}</Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        {error && <div role="alert" style={{ color: '#C73A3A', fontSize: 'var(--fs-13)' }}>{error}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <div style={labelStyle}>授权服务商</div>
            <div style={readOnlyStyle}>{providerName}</div>
          </div>
          <div>
            <div style={labelStyle}>药品上市许可持有人</div>
            <div style={readOnlyStyle}>{pharmaName}</div>
          </div>
        </div>
        <SelectField label="授权品种" required hint={items.length > 0 ? `已选 ${items.length} 个` : '可多选'}>
          <MultiSelect
            label="授权品种"
            options={allVarietyOptions}
            value={items}
            onChange={(next) => { setItems(next); setError(''); }}
            placeholder="请选择品种"
            maxChips={6}
          />
        </SelectField>
        <SelectField label="授权区域" required hint={lineRegions.length > 0 ? `已选 ${lineRegions.length} 个` : '可多选'}>
          <MultiSelect
            label="授权区域"
            options={regionOptions}
            value={lineRegions}
            onChange={(next) => { setLineRegions(next); setError(''); }}
            placeholder="请选择区域"
            maxChips={6}
          />
        </SelectField>
      </div>
    </Modal>
  );
}

export function VarietyAuthDetailModal({ detail, onClose }: { detail: VarietyAuthDetail; onClose: () => void }) {
  const names = useProductNames();
  const runtime = businessAuthRuntimeStatus(detail.auth);
  const revokedAt = runtime === 'revoked' ? detail.auth.revokedAt : undefined;
  /** 授权品种：统一显示名；档案里有对应品种时附上可核对的规格与批准文号 */
  const varietyText = detail.auth.items
    .map((item) => {
      const hit = names.resolve(item);
      const proof = hit.status === 'unique'
        ? hit.product.specs.map((s) => [(s.spec ?? '').trim(), s.approvalNo ? `（${s.approvalNo}）` : ''].join('')).filter(Boolean).join('、')
        : '';
      return proof ? `${names.of(item)}　规格：${proof}` : names.of(item);
    })
    .join('；');
  const rows: Array<{ label: string; value: ReactNode; full?: boolean }> = [
    { label: '授权服务商', value: detail.providerName },
    { label: '药品上市许可持有人', value: detail.pharmaName },
    { label: '授权状态', value: <StatusTag status={businessAuthStatusLabel(runtime)} size="sm" /> },
    { label: '授权时间', value: <span className="font-mono-nums">{detail.auth.grantedAt}</span> },
    ...(revokedAt ? [{ label: '撤销时间', value: <span className="font-mono-nums">{revokedAt}</span> }] : []),
    { label: '授权品种', value: varietyText, full: true },
    { label: '授权区域', value: detail.regions.length > 0 ? detail.regions.join('、') : '不限', full: true },
  ];

  return (
    <Modal
      open
      title="品种授权详情"
      onClose={onClose}
      width={620}
      footer={<Button variant="primary" onClick={onClose}>关闭</Button>}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, padding: 14, borderRadius: 8, border: '1px solid var(--color-border)', background: '#FAFBFC', fontSize: 'var(--fs-13)' }}>
        {rows.map((row) => (
          <div key={row.label} style={row.full ? { gridColumn: '1 / -1' } : undefined}>
            <div style={{ fontSize: 'var(--fs-11)', color: 'var(--color-text-3)', marginBottom: 2 }}>{row.label}</div>
            <div style={{ fontWeight: 600, color: 'var(--color-text-1)', lineHeight: 1.6 }}>{row.value}</div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
