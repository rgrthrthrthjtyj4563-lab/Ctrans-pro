import { useState, type ReactNode } from 'react';
import { Button } from '../../components/Button';
import type { Variety } from '../../types';
import { VmModal } from './varietyParts';
import { VARIETY_FIELDS, buildExistingIndexes, buildVarietyPayload, validateVarietyForm, type VarietyFieldKey, type VarietyForm } from './varietyRules';

interface Props {
  editing: Variety;
  varieties: Variety[];
  pharmaName: string;
  onClose: () => void;
  onSubmit: (form: Omit<Variety, 'id'>) => { ok: boolean; message?: string };
}

/** 编辑品种弹窗（居中）：直接维护基础信息，保存时按「批准文号 + 规格 + 包装」校验品规重复 */
export function VarietyEditModal({ editing, varieties, pharmaName, onClose, onSubmit }: Props) {
  const [form, setForm] = useState<VarietyForm>(() => ({ ...editing }));
  const [error, setError] = useState('');

  function set<K extends keyof VarietyForm>(key: K, value: VarietyForm[K]) { setForm((previous) => ({ ...previous, [key]: value })); }

  function submit() {
    const existingSkuKeys = buildExistingIndexes(varieties, editing.id).skuKeys;
    const issue = validateVarietyForm(form, existingSkuKeys);
    if (issue) { setError(issue.message); return; }
    // 持有人=当前登录药厂；最小制剂单位沿用原值（界面不再采集）
    const result = onSubmit({ ...buildVarietyPayload(form, pharmaName), unit: editing.unit });
    if (!result.ok) setError(result.message ?? '保存失败');
  }

  return <VmModal
    title="编辑品种" onClose={onClose}
    footer={<>
      <Button variant="outline" onClick={onClose}>取消</Button>
      <Button variant="primary" onClick={submit}>保存修改</Button>
    </>}
  >
    {error && <div role="alert" className="vm-notice vm-notice-error">{error}</div>}
    <section>
      <div className="vm-section-head"><h3 className="vm-section-title">基础信息</h3></div>
      <div className="vm-form-grid vm-cols-2">
        {VARIETY_FIELDS.map((field) => <FormField key={field.key} label={field.label} required={field.required}>
          <input className="vm-input" data-form-key={field.key} value={String(form[field.key] ?? '')} aria-required={field.required || undefined} placeholder={field.placeholder} onChange={(event) => set(field.key, event.target.value)} />
        </FormField>)}
      </div>
      <p className="vm-holder-note">药品上市许可持有人默认为当前登录药厂（{pharmaName}），保存时自动写入，无需填写。</p>
    </section>
  </VmModal>;
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return <label className="vm-label">
    <span className="vm-label-text">
      <span>{label}{required ? <span className="vm-req" aria-hidden="true">*</span> : <span className="vm-hint">（选填）</span>}</span>
    </span>
    {children}
  </label>;
}
