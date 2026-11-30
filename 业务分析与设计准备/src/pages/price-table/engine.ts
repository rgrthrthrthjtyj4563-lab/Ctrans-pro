// 统一价目表维护（强兜底方案A版）—— 安全公式求值、AI 生成与规则重叠校验引擎
import {
  bizFieldProfile,
  fieldCatalog,
  operators,
  type ConditionItem,
  type FieldSpec,
  type GeoBand,
  type PriceRule,
  type ServiceDef,
} from './data';

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));

export const money = (n: number | string): string =>
  '¥' + Number(n).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/* ==================== 安全公式解析与求值引擎 ==================== */
interface Token {
  type: 'field' | 'num' | 'op' | 'ident';
  value: string | number;
}

export function evalFormula(
  expr: string,
  allowedNames: string[],
  valuesMap: Record<string, number | null | undefined>,
): number {
  if (!expr || !expr.trim()) throw new Error('请输入公式内容');
  const norm = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/＋/g, '+')
    .replace(/[－−]/g, '-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≠/g, '!=');

  const tokens: Token[] = [];
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '[') {
      const end = norm.indexOf(']', i + 1);
      if (end === -1) throw new Error('字段标签缺少右括号 ]');
      const name = norm.slice(i + 1, end).trim();
      if (!allowedNames.includes(name)) throw new Error('当前业务不支持字段：[' + name + ']');
      tokens.push({ type: 'field', value: name });
      i = end + 1;
      continue;
    }
    const numMatch = norm.slice(i).match(/^(?:\d+(?:\.\d+)?|\.\d+)/);
    if (numMatch) {
      tokens.push({ type: 'num', value: Number(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }
    const two = norm.slice(i, i + 2);
    if (['>=', '<=', '==', '!='].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/(),><='.includes(ch)) {
      tokens.push({ type: 'op', value: ch === '=' ? '==' : ch });
      i++;
      continue;
    }
    const fnMatch = norm.slice(i).match(/^[A-Za-z_]+/);
    if (fnMatch) {
      tokens.push({ type: 'ident', value: fnMatch[0].toUpperCase() });
      i += fnMatch[0].length;
      continue;
    }
    const cnMatch = norm.slice(i).match(/^[\u4e00-\u9fa5]+/);
    if (cnMatch) {
      const name = cnMatch[0];
      if (!allowedNames.includes(name)) throw new Error('未识别的变量：' + name + '（请从左侧点击字段插入）');
      tokens.push({ type: 'field', value: name });
      i += name.length;
      continue;
    }
    throw new Error('存在无法识别的字符：' + ch);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseComparison(): number {
    let left = parseSum();
    while (peek()?.type === 'op' && ['>', '>=', '<', '<=', '==', '!='].includes(String(peek().value))) {
      const op = String(consume().value);
      const right = parseSum();
      if (op === '>') left = left > right ? 1 : 0;
      else if (op === '>=') left = left >= right ? 1 : 0;
      else if (op === '<') left = left < right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else if (op === '==') left = left === right ? 1 : 0;
      else if (op === '!=') left = left !== right ? 1 : 0;
    }
    return left;
  }

  function parseSum(): number {
    let v = parseProduct();
    while (peek()?.type === 'op' && ['+', '-'].includes(String(peek().value))) {
      const op = String(consume().value);
      const r = parseProduct();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  function parseProduct(): number {
    let v = parseUnary();
    while (peek()?.type === 'op' && ['*', '/'].includes(String(peek().value))) {
      const op = String(consume().value);
      const r = parseUnary();
      if (op === '/' && r === 0) throw new Error('除数不能为 0');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && peek().value === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && peek().value === '+') {
      consume();
      return parseUnary();
    }
    return parseAtom();
  }

  function parseAtom(): number {
    const t = consume();
    if (!t) throw new Error('公式不完整，缺少数值或字段');
    if (t.type === 'num') return Number(t.value);
    if (t.type === 'field') {
      const val = valuesMap?.[String(t.value)];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error('缺少字段取值：[' + t.value + ']');
      }
      return val;
    }
    if (t.type === 'op' && t.value === '(') {
      const v = parseComparison();
      if (consume()?.value !== ')') throw new Error('缺少右括号 )');
      return v;
    }
    if (t.type === 'ident') {
      if (consume()?.value !== '(') throw new Error('函数 ' + t.value + ' 后需要左括号 (');
      const args: number[] = [];
      if (peek()?.value !== ')') {
        args.push(parseComparison());
        while (peek()?.value === ',') {
          consume();
          args.push(parseComparison());
        }
      }
      if (consume()?.value !== ')') throw new Error('函数 ' + t.value + ' 缺少右括号 )');
      switch (t.value) {
        case 'IF':
          if (args.length !== 3) throw new Error('IF 需要 3 个参数：IF(条件, 成立值, 否则值)');
          return args[0] ? args[1] : args[2];
        case 'MAX':
          if (args.length < 1) throw new Error('MAX 至少需要 1 个参数');
          return Math.max(...args);
        case 'MIN':
          if (args.length < 1) throw new Error('MIN 至少需要 1 个参数');
          return Math.min(...args);
        case 'ROUND': {
          if (args.length < 1 || args.length > 2) throw new Error('ROUND 需要 1~2 个参数');
          const f = 10 ** (args[1] ?? 0);
          return Math.round((args[0] + Number.EPSILON) * f) / f;
        }
        case 'CEIL':
          if (args.length !== 1) throw new Error('CEIL 需要 1 个参数');
          return Math.ceil(args[0]);
        case 'FLOOR':
          if (args.length !== 1) throw new Error('FLOOR 需要 1 个参数');
          return Math.floor(args[0]);
        default:
          throw new Error('暂不支持函数：' + t.value);
      }
    }
    throw new Error('公式语法有误，请检查运算符位置');
  }

  const result = parseComparison();
  if (pos !== tokens.length) throw new Error('存在多余的字符，请检查是否漏写了运算符（如 × 或 +）');
  if (!Number.isFinite(result)) throw new Error('公式结果无效');
  if (result < 0) throw new Error('计算结果为负数（' + result + '），建议用 MAX(0, ...) 保护');
  return Math.round((result + Number.EPSILON) * 100) / 100;
}

export function checkFormulaZeroBoundary(expr: string, allowedNames: string[]): string | null {
  const zeroMap = Object.fromEntries(allowedNames.map((n) => [n, 0]));
  try {
    evalFormula(expr, allowedNames, zeroMap);
    return null;
  } catch (err) {
    return '当业务数值为 0 时触发异常：' + (err instanceof Error ? err.message : String(err));
  }
}

export function renderFormulaVisual(expr?: string): string {
  if (!expr) return '<span class="secondary">尚未配置公式</span>';
  const parts = expr.match(/\[[^\]]+\]|[A-Z]{2,}(?=\s*\()|\d+(?:\.\d+)?|\s+|./gu) ?? [];
  return parts
    .map((p) => {
      if (p.startsWith('[') && p.endsWith(']')) {
        return '<span class="field-pill">' + esc(p.slice(1, -1)) + '</span>';
      }
      if (/^[A-Z]{2,}$/.test(p)) {
        return '<span class="fn-pill">' + esc(p) + '</span>';
      }
      return '<span>' + esc(p) + '</span>';
    })
    .join('');
}

export function referencedFields(expr: string, fields: Array<FieldSpec & { id: string }>) {
  const names = new Set(expr.match(/[\u4e00-\u9fa5]+/g) ?? []);
  return fields.filter((f) => names.has(f.name));
}

export function linearTerms(expr: string, fields: Array<FieldSpec & { id: string }>): Map<string, number> | null {
  if (!fields.length) return null;
  const rates = new Map<string, number>();
  for (const term of expr.split('+')) {
    const parts = term.trim().split(/\s*[*×]\s*/);
    if (parts.length !== 2) return null;
    const rate = parts.find((p) => /^\d+(?:\.\d+)?$/.test(p));
    const field = fields.find((f) => parts.includes('[' + f.name + ']') || parts.includes(f.name));
    if (rate === undefined || !field || rates.has(field.name)) return null;
    rates.set(field.name, Number(rate));
  }
  return rates.size === fields.length ? rates : null;
}

/* ==================== AI 自然语言生成公式 ==================== */
export function aiGenerateFormula(promptText: string, service: ServiceDef): { expr: string; explain: string } | null {
  const text = promptText.trim();
  if (!text) return null;
  const prof = bizFieldProfile[service.bizType];
  const numFields = prof.numbers.map((id) => fieldCatalog[id]);
  const hasField = (name: string) => numFields.some((f) => f.name === name);

  const capMatch = text.match(/(?:封顶|最高(?:不超过)?|上限)\s*(\d+(?:\.\d+)?)/);
  const capVal = capMatch ? capMatch[1] : null;
  const wrapCap = (e: string) => (capVal ? `MIN(${capVal}, ${e})` : e);
  const needRound = /取整|四舍五入|保留整数/.test(text);
  const wrapRound = (e: string) => (needRound ? `ROUND(${e}, 0)` : e);

  if (service.bizType === 'clinic') {
    const terms: string[] = [];
    const baseM = text.match(/(?:基础|场费|保底)[^\d]{0,6}(\d+(?:\.\d+)?)/);
    if (baseM) terms.push(baseM[1]);
    const expM = text.match(/专家[^\d]{0,6}(\d+(?:\.\d+)?)/);
    if (expM) terms.push(`${expM[1]} × [专家数量]`);
    const nurM = text.match(/医护[^\d]{0,6}(\d+(?:\.\d+)?)/);
    if (nurM) terms.push(`${nurM[1]} × [医护人次]`);
    const srvM = text.match(/(?:服务|对象|义诊对象|患者|人数)[^\d]{0,6}(\d+(?:\.\d+)?)/);
    if (srvM) terms.push(`${srvM[1]} × [服务人次]`);
    if (terms.length) {
      return {
        expr: wrapRound(wrapCap(terms.join(' + '))),
        explain: `已识别义诊费用项（${terms.length} 项）并映射为义诊记录字段` + (capVal ? `，附带封顶 ${capVal} 元` : ''),
      };
    }
  }

  const ifMatch = text.match(
    /(?:满|超过|大于等于|大于)\s*(\d+(?:\.\d+)?)\s*(?:分钟|人|小时|份|页)?[^\d]{0,8}(\d+(?:\.\d+)?)[^\d]{0,12}(?:否则|不然|低于|其余)[^\d]{0,8}(\d+(?:\.\d+)?)/,
  );
  if (ifMatch) {
    const [, threshold, v1, v2] = ifMatch;
    const fName = text.includes('人') && hasField('参会人数') ? '参会人数' : numFields[0]?.name;
    const op = /超过|大于(?!等于)/.test(text) ? '>' : '>=';
    if (fName) {
      return {
        expr: `IF([${fName}] ${op} ${threshold}, ${v1}, ${v2})`,
        explain: `已生成分段判断公式：当 [${fName}] ${op} ${threshold} 时按 ${v1} 元，否则按 ${v2} 元`,
      };
    }
  }

  const overMatch = text.match(
    /(?:超过|超出|大于)\s*(\d+(?:\.\d+)?)\s*(?:人|分钟)?[^\d]{0,10}(?:每(?:人|分钟)?(?:加收|加|收|补)?)?\s*(\d+(?:\.\d+)?)/,
  );
  if (overMatch) {
    const baseM = text.match(/(?:基础|基价|标准|起价)[^\d]{0,5}(\d+(?:\.\d+)?)/);
    const base = baseM ? baseM[1] : null;
    const threshold = overMatch[1];
    const unitPrice = overMatch[2];
    const fName =
      text.includes('分钟') && hasField('拜访时长')
        ? '拜访时长'
        : text.includes('人') && hasField('参会人数')
          ? '参会人数'
          : numFields[0]?.name;
    if (fName) {
      const core = (base ? `${base} + ` : '') + `MAX(0, [${fName}] - ${threshold}) × ${unitPrice}`;
      return {
        expr: wrapRound(wrapCap(core)),
        explain: '已生成超量加收公式，并自动用 MAX(0, ...) 防止未超量时出现负值',
      };
    }
  }

  if (/系数/.test(text) && hasField('档位系数')) {
    const numM = text.match(/(\d+(?:\.\d+)?)/);
    const base = numM ? numM[1] : '500';
    return {
      expr: wrapRound(wrapCap(`${base} × [档位系数]`)),
      explain: '已关联地域模板的 [档位系数] 字段' + (needRound ? '并做取整处理' : ''),
    };
  }

  const rateMatch = text.match(/(\d+(?:\.\d+)?)/);
  if (rateMatch && numFields.length) {
    const targetField =
      (text.includes('人') && hasField('参会人数') && '参会人数') ||
      (text.includes('分钟') && hasField('拜访时长') && '拜访时长') ||
      numFields[0].name;
    return {
      expr: wrapRound(wrapCap(`[${targetField}] × ${rateMatch[1]}`)),
      explain: `已匹配业务字段 [${targetField}] 并生成计价公式`,
    };
  }
  return null;
}

/* ==================== 规则条件匹配与重叠校验引擎 ==================== */
export function fieldOptionsFor(fieldId: string, bands: GeoBand[]): Array<[string, string]> | null {
  const spec = fieldCatalog[fieldId];
  if (!spec) return null;
  if (spec.type === 'band') return bands.map((b) => [b.id, b.name]);
  if (spec.type === 'enum' && spec.options) return spec.options.map((v) => [v, v]);
  return null;
}

export function fieldValueLabel(fieldId: string, val: unknown, bands: GeoBand[]): string {
  if (Array.isArray(val)) return val.map((v) => fieldValueLabel(fieldId, v, bands)).join('、');
  if (fieldId === 'geo.band') return bands.find((b) => b.id === val)?.name ?? '未映射档位';
  const unit = fieldCatalog[fieldId]?.unit;
  return unit ? `${val} ${unit}` : String(val);
}

export function operatorKeysFor(fieldId: string): string[] {
  const spec = fieldCatalog[fieldId];
  if (!spec) return [];
  if (spec.type === 'number') return ['eq', 'ne', 'gt', 'ge', 'lt', 'le'];
  if (spec.type === 'enum' || spec.type === 'band') return ['eq', 'ne', 'in', 'nin'];
  return ['eq', 'ne'];
}

export function compareVal(actual: unknown, op: string, expected: unknown): boolean {
  if (actual === null || actual === undefined || actual === '') return false;
  switch (op) {
    case 'eq':
      return actual === expected;
    case 'ne':
      return actual !== expected;
    case 'in':
      return Array.isArray(expected) && expected.includes(actual as string);
    case 'nin':
      return Array.isArray(expected) && !expected.includes(actual as string);
    case 'gt':
      return Number(actual) > Number(expected);
    case 'ge':
      return Number(actual) >= Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'le':
      return Number(actual) <= Number(expected);
    default:
      return false;
  }
}

export function groupPossible(conds: ConditionItem[], bands: GeoBand[]): boolean {
  for (const fieldId of new Set(conds.map((c) => c.field))) {
    const list = conds.filter((c) => c.field === fieldId);
    const spec = fieldCatalog[fieldId];
    const ok = (v: unknown) => list.every((c) => compareVal(v, c.op, c.value));
    const opts = fieldOptionsFor(fieldId, bands);
    if (opts) {
      if (!opts.some(([v]) => ok(v))) return false;
      continue;
    }
    if (spec?.type === 'number') {
      const pts = [...new Set([0, ...list.map((c) => Number(c.value))])].sort((a, b) => a - b);
      const last = pts[pts.length - 1] ?? 0;
      const candidates = [...pts, last + 1, ...pts.slice(1).map((n, idx) => (n + pts[idx]) / 2)];
      if (!candidates.some((v) => v >= 0 && ok(v))) return false;
      continue;
    }
    const eqItem = list.find((c) => c.op === 'eq');
    if (eqItem && !ok(eqItem.value)) return false;
  }
  return true;
}

export function rulesOverlap(a: PriceRule, b: PriceRule, bands: GeoBand[]): boolean {
  const aFallback = !a.filters?.length;
  const bFallback = !b.filters?.length;
  if (aFallback !== bFallback) return false;
  if (aFallback && bFallback) return true;
  return a.filters.some((gA) => b.filters.some((gB) => groupPossible([...gA, ...gB], bands)));
}

export function matchesRule(rule: PriceRule, record: Record<string, unknown>): boolean {
  if (!rule.filters?.length) return true;
  return rule.filters.some((group) => group.every((c) => compareVal(record[c.field], c.op, c.value)));
}

export function checkSingleEnumFullCoverage(
  specificRules: PriceRule[],
  bands: GeoBand[],
): { fieldId: string; fieldName: string; count: number } | null {
  if (!specificRules.length) return null;
  const singleFieldSets = new Map<string, Set<string>>();
  for (const r of specificRules) {
    if (!r.filters?.length) continue;
    for (const g of r.filters) {
      if (g.length !== 1) continue;
      const c = g[0];
      const opts = fieldOptionsFor(c.field, bands);
      if (!opts?.length) continue;
      const allVals = opts.map(([v]) => v);
      const set = singleFieldSets.get(c.field) ?? new Set<string>();
      if (c.op === 'eq') set.add(String(c.value));
      else if (c.op === 'in' && Array.isArray(c.value)) c.value.forEach((v) => set.add(v));
      else if (c.op === 'ne') allVals.filter((v) => v !== c.value).forEach((v) => set.add(v));
      else if (c.op === 'nin' && Array.isArray(c.value)) {
        const excluded = c.value;
        allVals.filter((v) => !excluded.includes(v)).forEach((v) => set.add(v));
      }
      singleFieldSets.set(c.field, set);
    }
  }
  for (const [fieldId, covered] of singleFieldSets.entries()) {
    const opts = fieldOptionsFor(fieldId, bands);
    if (opts && opts.every(([v]) => covered.has(v))) {
      return { fieldId, fieldName: fieldCatalog[fieldId]?.name ?? fieldId, count: opts.length };
    }
  }
  return null;
}

export function opShortLabel(op: string): string {
  if (op === 'in') return '属于';
  if (op === 'nin') return '不属于';
  return operators[op] ?? op;
}

export function renderConditionsHTML(filters: ConditionItem[][] | undefined, bands: GeoBand[]): string {
  if (!filters?.length) return '<span class="tag gray">全部适用（默认兜底）</span>';
  return (
    '<div class="cond-display">' +
    filters
      .map(
        (group, gIdx) =>
          (gIdx > 0 ? '<span class="logic-word or">或</span>' : '') +
          '<div class="cond-group-line">' +
          group
            .map(
              (c, idx) =>
                (idx > 0 ? '<span class="logic-word">且</span>' : '') +
                `<span class="cond-chip"><b>${esc(fieldCatalog[c.field]?.name ?? c.field)}</b><em>${esc(opShortLabel(c.op))}</em><span>${esc(fieldValueLabel(c.field, c.value, bands))}</span></span>`,
            )
            .join('') +
          '</div>',
      )
      .join('') +
    '</div>'
  );
}

export function renderConditionPlain(filters: ConditionItem[][] | undefined, bands: GeoBand[]): string {
  if (!filters?.length) return '全部适用（默认兜底）';
  return filters
    .map((g) =>
      g.map((c) => `${fieldCatalog[c.field]?.name} ${opShortLabel(c.op)} ${fieldValueLabel(c.field, c.value, bands)}`).join(' 且 '),
    )
    .join(' 或 ');
}
