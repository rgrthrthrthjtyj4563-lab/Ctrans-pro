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
  '¥' + Number(n).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/* ==================== 安全公式解析与求值引擎 ==================== */
type FormulaValue = number | string;
type Token =
  | { type: 'num'; value: number }
  | { type: 'field' | 'str' | 'op' | 'ident'; value: string };

const formulaStringPattern = /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|“(?:\\[\s\S]|[^”\\])*”|‘(?:\\[\s\S]|[^’\\])*’)/g;

export const formulaStructure = (expr: string) => expr.replace(formulaStringPattern, '""');

function toRmbUpper(amount: number): string {
  if (!Number.isFinite(amount)) throw new Error('RMBUPPER 需要有效数字参数');
  const neg = amount < 0 ? '负' : '';
  const n = Math.round(Math.abs(amount) * 100);
  if (n === 0) return '零元整';
  const digits = '零壹贰叁肆伍陆柒捌玖';
  const radices = ['', '拾', '佰', '仟'];
  const bigRadices = ['', '万', '亿', '兆'];
  const intPart = Math.floor(n / 100);
  const decPart = n % 100;
  let out = '';
  if (intPart > 0) {
    const str = String(intPart);
    let zeroCount = 0;
    for (let i = 0; i < str.length; i++) {
      const p = str.length - i - 1;
      const d = Number(str[i]);
      const q = Math.floor(p / 4);
      const m = p % 4;
      if (d === 0) {
        zeroCount++;
      } else {
        if (zeroCount > 0) out += digits[0];
        zeroCount = 0;
        out += digits[d] + radices[m];
      }
      if (m === 0 && zeroCount < 4) out += bigRadices[q];
    }
    out += '元';
  }
  const jiao = Math.floor(decPart / 10);
  const fen = decPart % 10;
  if (decPart === 0) out += '整';
  else {
    if (jiao > 0) out += digits[jiao] + '角';
    else if (intPart > 0) out += '零';
    if (fen > 0) out += digits[fen] + '分';
  }
  return neg + out;
}

function matchCriteria(val: FormulaValue, criteria: FormulaValue): boolean {
  if (typeof criteria === 'number') return Number(val) === criteria;
  const s = criteria.trim().replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/≠/g, '!=').replace(/[－−]/g, '-');
  const m = s.match(/^(>=|<=|!=|<>|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const num = Number(val);
    const target = Number(m[2]);
    if (!Number.isFinite(num)) return false;
    switch (m[1]) {
      case '>': return num > target;
      case '>=': return num >= target;
      case '<': return num < target;
      case '<=': return num <= target;
      case '=': return num === target;
      case '!=':
      case '<>': return num !== target;
    }
  }
  return String(val) === s;
}

function parseFormulaDate(v?: FormulaValue): Date {
  if (v === undefined || v === '') return new Date();
  const source = String(v);
  const iso = source.match(/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}:\d{2}))?$/);
  const d = iso ? new Date(iso[1] + 'T' + (iso[2] ?? '00:00:00')) : new Date(source.replace(/-/g, '/'));
  if (Number.isNaN(d.getTime())) throw new Error('无效日期参数：' + v);
  return d;
}

export function evalFormulaValue(
  expr: string,
  allowedNames: string[],
  valuesMap: Record<string, number | null | undefined>,
): FormulaValue {
  if (!expr || !expr.trim()) throw new Error('请输入公式内容');
  const norm = expr.split(formulaStringPattern).map((part, index) =>
    index % 2 ? part : part
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .replace(/，/g, ',')
      .replace(/＋/g, '+')
      .replace(/[－−]/g, '-')
      .replace(/≥/g, '>=')
      .replace(/≤/g, '<=')
      .replace(/≠/g, '!='),
  ).join('');

  const tokens: Token[] = [];
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      const quote = ch === '“' ? '”' : ch === '‘' ? '’' : ch;
      let value = '';
      i++;
      while (i < norm.length && norm[i] !== quote) {
        if (norm[i] === '\\' && i + 1 < norm.length) i++;
        value += norm[i++];
      }
      if (i === norm.length) throw new Error('文本参数缺少闭合引号 ' + quote);
      tokens.push({ type: 'str', value });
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
    if (['>=', '<=', '==', '!=', '<>'].includes(two)) {
      tokens.push({ type: 'op', value: two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    if ('+-*/(),><='.includes(ch)) {
      tokens.push({ type: 'op', value: ch === '=' ? '==' : ch });
      i++;
      continue;
    }
    const fnMatch = norm.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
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
  const isOp = (token: Token | undefined, op: string) => token?.type === 'op' && token.value === op;
  const toNum = (value: FormulaValue, fnName?: string) => {
    const num = Number(value);
    if (!Number.isFinite(num)) throw new Error((fnName ? fnName + ' 的' : '') + '参数需为有效数字');
    return num;
  };

  function parseComparison(): FormulaValue {
    let left = parseSum();
    while (peek()?.type === 'op' && ['>', '>=', '<', '<=', '==', '!='].includes(String(peek().value))) {
      const op = String(consume().value);
      const right = parseSum();
      // The HTML formulas also compare numeric values with numeric text.
      if (op === '>') left = left > right ? 1 : 0;
      else if (op === '>=') left = left >= right ? 1 : 0;
      else if (op === '<') left = left < right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else if (op === '==') left = left == right ? 1 : 0;
      else if (op === '!=') left = left != right ? 1 : 0;
    }
    return left;
  }

  function parseSum(): FormulaValue {
    let v = parseProduct();
    while (peek()?.type === 'op' && ['+', '-'].includes(String(peek().value))) {
      const op = String(consume().value);
      const r = parseProduct();
      v = op === '+' ? toNum(v) + toNum(r) : toNum(v) - toNum(r);
    }
    return v;
  }

  function parseProduct(): FormulaValue {
    let v = parseUnary();
    while (peek()?.type === 'op' && ['*', '/'].includes(String(peek().value))) {
      const op = String(consume().value);
      const left = toNum(v);
      const r = toNum(parseUnary());
      if (op === '/' && r === 0) throw new Error('除数不能为 0');
      v = op === '*' ? left * r : left / r;
    }
    return v;
  }

  function parseUnary(): FormulaValue {
    if (peek()?.type === 'op' && peek().value === '-') {
      consume();
      return -toNum(parseUnary());
    }
    if (peek()?.type === 'op' && peek().value === '+') {
      consume();
      return toNum(parseUnary());
    }
    return parseAtom();
  }

  function parseAtom(): FormulaValue {
    const t = consume();
    if (!t) throw new Error('公式不完整，缺少数值或字段');
    if (t.type === 'num' || t.type === 'str') return t.value;
    if (t.type === 'field') {
      const val = valuesMap[t.value];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error('缺少字段取值：[' + t.value + ']');
      }
      return val;
    }
    if (t.type === 'op' && t.value === '(') {
      const v = parseComparison();
      if (!isOp(consume(), ')')) throw new Error('缺少右括号 )');
      return v;
    }
    if (t.type === 'ident') {
      if (t.value === 'TRUE') return 1;
      if (t.value === 'FALSE') return 0;
      if (!isOp(consume(), '(')) throw new Error('函数 ' + t.value + ' 后需要左括号 (');
      const args: FormulaValue[] = [];
      if (!isOp(peek(), ')')) {
        args.push(parseComparison());
        while (isOp(peek(), ',')) {
          consume();
          args.push(parseComparison());
        }
      }
      if (!isOp(consume(), ')')) throw new Error('函数 ' + t.value + ' 缺少右括号 )');
      switch (t.value) {
        /* 逻辑函数 */
        case 'IF':
          if (args.length !== 3) throw new Error('IF 需要 3 个参数：IF(条件, 成立值, 否则值)');
          return args[0] ? args[1] : args[2];
        case 'IFS': {
          if (args.length < 2 || args.length % 2 !== 0) throw new Error('IFS 需要成对参数：IFS(条件1, 值1, 条件2, 值2, ...)');
          for (let k = 0; k < args.length; k += 2) {
            if (args[k]) return args[k + 1];
          }
          throw new Error('IFS 所有条件均未命中，建议末尾加兜底条件 1, 默认值');
        }
        case 'AND':
          if (args.length < 1) throw new Error('AND 至少需要 1 个参数');
          return args.every(Boolean) ? 1 : 0;
        case 'OR':
          if (args.length < 1) throw new Error('OR 至少需要 1 个参数');
          return args.some(Boolean) ? 1 : 0;
        case 'XOR':
          if (args.length < 1) throw new Error('XOR 至少需要 1 个参数');
          return args.filter(Boolean).length % 2 === 1 ? 1 : 0;
        case 'NOT':
          if (args.length !== 1) throw new Error('NOT 需要 1 个参数');
          return args[0] ? 0 : 1;

        /* 数字函数 */
        case 'SUM':
          if (args.length < 1) throw new Error('SUM 至少需要 1 个参数');
          return args.reduce<number>((acc, v) => acc + toNum(v, 'SUM'), 0);
        case 'AVERAGE':
          if (args.length < 1) throw new Error('AVERAGE 至少需要 1 个参数');
          return args.reduce<number>((acc, v) => acc + toNum(v, 'AVERAGE'), 0) / args.length;
        case 'COUNT':
          return args.filter((v) => v !== '' && Number.isFinite(Number(v))).length;
        case 'COUNTIF': {
          if (args.length < 2) throw new Error('COUNTIF 至少需要 2 个参数：COUNTIF(值1, ..., "条件")');
          const criteria = args[args.length - 1];
          return args.slice(0, -1).filter((v) => matchCriteria(v, criteria)).length;
        }
        case 'SUMIF': {
          if (args.length < 2) throw new Error('SUMIF 至少需要 2 个参数：SUMIF(值1, ..., "条件")');
          const criteria = args[args.length - 1];
          return args.slice(0, -1).reduce<number>((acc, v) => acc + (matchCriteria(v, criteria) ? toNum(v, 'SUMIF') : 0), 0);
        }
        case 'MAX':
          if (args.length < 1) throw new Error('MAX 至少需要 1 个参数');
          return Math.max(...args.map((v) => toNum(v, 'MAX')));
        case 'MIN':
          if (args.length < 1) throw new Error('MIN 至少需要 1 个参数');
          return Math.min(...args.map((v) => toNum(v, 'MIN')));
        case 'ROUND': {
          if (args.length < 1 || args.length > 2) throw new Error('ROUND 需要 1~2 个参数');
          const f = 10 ** toNum(args[1] ?? 0, 'ROUND');
          return Math.round((toNum(args[0], 'ROUND') + Number.EPSILON) * f) / f;
        }
        case 'ROUNDUP': {
          if (args.length < 1 || args.length > 2) throw new Error('ROUNDUP 需要 1~2 个参数');
          const v = toNum(args[0], 'ROUNDUP');
          const f = 10 ** toNum(args[1] ?? 0, 'ROUNDUP');
          return (v >= 0 ? Math.ceil(v * f - 1e-12) : Math.floor(v * f + 1e-12)) / f;
        }
        case 'ROUNDDOWN': {
          if (args.length < 1 || args.length > 2) throw new Error('ROUNDDOWN 需要 1~2 个参数');
          const v = toNum(args[0], 'ROUNDDOWN');
          const f = 10 ** toNum(args[1] ?? 0, 'ROUNDDOWN');
          return Math.trunc(v * f) / f;
        }
        case 'INT':
          if (args.length !== 1) throw new Error('INT 需要 1 个参数');
          return Math.floor(toNum(args[0], 'INT'));
        case 'MOD': {
          if (args.length !== 2) throw new Error('MOD 需要 2 个参数：MOD(被除数, 除数)');
          const a = toNum(args[0], 'MOD');
          const b = toNum(args[1], 'MOD');
          if (b === 0) throw new Error('MOD 除数不能为 0');
          return ((a % b) + b) % b;
        }
        case 'PRODUCT':
          if (args.length < 1) throw new Error('PRODUCT 至少需要 1 个参数');
          return args.reduce<number>((acc, v) => acc * toNum(v, 'PRODUCT'), 1);
        case 'SUMPRODUCT': {
          if (args.length < 2 || args.length % 2 !== 0) throw new Error('SUMPRODUCT 需要偶数个成对参数：SUMPRODUCT(数量1, 单价1, ...)');
          let sum = 0;
          for (let k = 0; k < args.length; k += 2) sum += toNum(args[k], 'SUMPRODUCT') * toNum(args[k + 1], 'SUMPRODUCT');
          return sum;
        }
        case 'NUM':
          if (args.length !== 1) throw new Error('NUM 需要 1 个参数');
          return toNum(args[0], 'NUM');
        case 'RMBUPPER':
          if (args.length !== 1) throw new Error('RMBUPPER 需要 1 个金额参数');
          return toRmbUpper(toNum(args[0], 'RMBUPPER'));
        case 'POWER':
          if (args.length !== 2) throw new Error('POWER 需要 2 个参数：POWER(底数, 指数)');
          return Math.pow(toNum(args[0], 'POWER'), toNum(args[1], 'POWER'));
        case 'LN': {
          if (args.length !== 1) throw new Error('LN 需要 1 个正数参数');
          const v = toNum(args[0], 'LN');
          if (v <= 0) throw new Error('LN 的参数必须大于 0');
          return Math.log(v);
        }
        case 'SQRT': {
          if (args.length !== 1) throw new Error('SQRT 需要 1 个非负数参数');
          const v = toNum(args[0], 'SQRT');
          if (v < 0) throw new Error('SQRT 的参数不能为负数');
          return Math.sqrt(v);
        }
        case 'CEIL':
          if (args.length !== 1) throw new Error('CEIL 需要 1 个参数');
          return Math.ceil(toNum(args[0], 'CEIL'));
        case 'FLOOR':
          if (args.length !== 1) throw new Error('FLOOR 需要 1 个参数');
          return Math.floor(toNum(args[0], 'FLOOR'));

        /* 文本函数 */
        case 'CONCAT':
          return args.map((v) => String(v ?? '')).join('');
        case 'TEXT': {
          if (args.length < 1 || args.length > 2) throw new Error('TEXT 需要 1~2 个参数');
          const fmt = args[1] ? String(args[1]) : '';
          if (fmt && Number.isFinite(Number(args[0]))) {
            const m = fmt.match(/\.([0#]+)/);
            if (m) return Number(args[0]).toFixed(m[1].length);
          }
          return String(args[0] ?? '');
        }
        case 'LEN':
          if (args.length !== 1) throw new Error('LEN 需要 1 个参数');
          return String(args[0] ?? '').length;
        case 'LEFT':
          if (args.length < 1 || args.length > 2) throw new Error('LEFT 需要 1~2 个参数');
          return String(args[0] ?? '').slice(0, Math.max(0, toNum(args[1] ?? 1, 'LEFT')));
        case 'RIGHT': {
          if (args.length < 1 || args.length > 2) throw new Error('RIGHT 需要 1~2 个参数');
          const s = String(args[0] ?? '');
          const n = Math.max(0, toNum(args[1] ?? 1, 'RIGHT'));
          return n === 0 ? '' : s.slice(-n);
        }
        case 'MID': {
          if (args.length !== 3) throw new Error('MID 需要 3 个参数：MID(文本, 起始位置, 长度)');
          const s = String(args[0] ?? '');
          const start = Math.max(1, toNum(args[1], 'MID')) - 1;
          const len = Math.max(0, toNum(args[2], 'MID'));
          return s.slice(start, start + len);
        }
        case 'TRIM':
          if (args.length !== 1) throw new Error('TRIM 需要 1 个参数');
          return String(args[0] ?? '').trim();
        case 'REPLACE':
          if (args.length !== 3) throw new Error('REPLACE 需要 3 个参数：REPLACE(原文本, 查找, 替换)');
          return String(args[0] ?? '').split(String(args[1] ?? '')).join(String(args[2] ?? ''));

        /* 时间函数 */
        case 'CURDATE':
        case 'NOW': {
          const date = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
          if (t.value === 'CURDATE') return day;
          return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }
        case 'YEAR':
          return parseFormulaDate(args[0]).getFullYear();
        case 'MONTH':
          return parseFormulaDate(args[0]).getMonth() + 1;
        case 'DAY':
          return parseFormulaDate(args[0]).getDate();
        case 'DATEDIF': {
          if (args.length < 2 || args.length > 3) throw new Error('DATEDIF 需要 2~3 个参数：DATEDIF(开始日期, 结束日期, "D")');
          const d1 = parseFormulaDate(args[0]);
          const d2 = parseFormulaDate(args[1]);
          const unit = String(args[2] ?? 'D').toUpperCase();
          if (unit === 'Y') return d2.getFullYear() - d1.getFullYear();
          if (unit === 'M') return (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
          return Math.round((d2.getTime() - d1.getTime()) / 86400000);
        }

        /* 高级函数 */
        case 'ABS':
          if (args.length !== 1) throw new Error('ABS 需要 1 个参数');
          return Math.abs(toNum(args[0], 'ABS'));
        case 'COALESCE': {
          if (args.length < 1) throw new Error('COALESCE 至少需要 1 个参数');
          const found = args.find((v) => v !== '' && !Number.isNaN(v));
          if (found === undefined) throw new Error('COALESCE 没有找到有效值');
          return found;
        }
        case 'SWITCH': {
          if (args.length < 3) throw new Error('SWITCH 至少需要 3 个参数：SWITCH(表达式, 匹配1, 结果1, ..., 默认值)');
          const target = args[0];
          for (let k = 1; k + 1 < args.length; k += 2) {
            if (target == args[k]) return args[k + 1];
          }
          if (args.length % 2 === 0) return args[args.length - 1];
          throw new Error('SWITCH 未命中任何分支，请补充默认值');
        }
        default:
          throw new Error('暂不支持函数：' + t.value);
      }
    }
    throw new Error('公式语法有误，请检查运算符位置');
  }

  const result = parseComparison();
  if (pos !== tokens.length) throw new Error('存在多余的字符，请检查是否漏写了运算符（如 × 或 +）');
  if (typeof result === 'string') return result;
  if (!Number.isFinite(result)) throw new Error('公式结果无效');
  if (result < 0) throw new Error('计算结果为负数（' + result + '），对公/对私金额仅支持非负整数，建议用 MAX(0, ...) 保护');
  return Math.round((result + Number.EPSILON) * 100) / 100;
}

export function evalFormula(
  expr: string,
  allowedNames: string[],
  valuesMap: Record<string, number | null | undefined>,
): number {
  const result = evalFormulaValue(expr, allowedNames, valuesMap);
  if (typeof result === 'string') {
    throw new Error('当前公式返回文本结果「' + result + '」，价目表金额需返回非负整数（可配合 NUM 或 IF 使用）');
  }
  if (!Number.isInteger(result)) {
    throw new Error('计算结果为小数（' + result + '），对公/对私金额仅支持整数，请使用 ROUND(..., 0)、CEIL(...) 或 FLOOR(...) 取整');
  }
  return result;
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
  const parts =
    expr.match(/("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|“(?:\\[\s\S]|[^”\\])*”|‘(?:\\[\s\S]|[^’\\])*’)|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*(?=\s*[（(])|\d+(?:\.\d+)?|[()（）]|\s+|./gu) ??
    [];
  return parts
    .map((p) => {
      if (p.startsWith('[') && p.endsWith(']')) {
        return '<span class="field-pill">' + esc(p.slice(1, -1)) + '</span>';
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(p)) {
        return '<span class="fn-pill">' + esc(p.toUpperCase()) + '</span>';
      }
      if (/^[()（）]$/.test(p)) {
        return '<span class="fx-vis-paren">' + esc(p) + '</span>';
      }
      if (/^["'“‘]/.test(p)) {
        return '<span class="fx-vis-str">' + esc(p) + '</span>';
      }
      if (/^\d+(?:\.\d+)?$/.test(p)) {
        return '<span class="fx-vis-num">' + esc(p) + '</span>';
      }
      if (/^\s+$/.test(p)) {
        return '';
      }
      return '<span class="fx-vis-op">' + esc(p) + '</span>';
    })
    .join('');
}

/**
 * 编辑器底层同步高亮渲染：严格保持与 textarea 1:1 字符占位，零光标偏移。
 * - 函数名：蓝色厚重色块
 * - [业务字段]：淡紫色厚重色块（方括号弱化显示但保留等宽占位）
 * - 成对括号：光标邻近时高亮配对括号对
 */
export function renderFormulaBackdrop(expr: string, caretPos = -1): string {
  if (!expr) return '';
  // 先计算配对括号映射（跳过引号内字符）
  const pairMap = new Map<number, number>();
  const stack: number[] = [];
  let inQuote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (inQuote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      inQuote = ch === '“' ? '”' : ch === '‘' ? '’' : ch;
      continue;
    }
    if (ch === '(' || ch === '（') {
      stack.push(i);
    } else if (ch === ')' || ch === '）') {
      const openIdx = stack.pop();
      if (openIdx !== undefined) {
        pairMap.set(openIdx, i);
        pairMap.set(i, openIdx);
      }
    }
  }

  // 判断光标是否紧邻某对括号（光标前一位或当前位）
  const matchedParens = new Set<number>();
  if (caretPos >= 0) {
    for (const probe of [caretPos - 1, caretPos]) {
      if (pairMap.has(probe)) {
        matchedParens.add(probe);
        matchedParens.add(pairMap.get(probe)!);
        break;
      }
    }
  }

  const tokenRe =
    /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|“(?:\\[\s\S]|[^”\\])*”|‘(?:\\[\s\S]|[^’\\])*’)|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*(?=\s*[（(])|\d+(?:\.\d+)?|>=|<=|!=|<>|==|[()（）+\-×÷*/,><=]/gu;

  let html = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(expr)) !== null) {
    const start = m.index;
    const tok = m[0];
    if (start > lastIdx) {
      html += esc(expr.slice(lastIdx, start));
    }
    if (tok.startsWith('[') && tok.endsWith(']')) {
      const inner = tok.slice(1, -1);
      html +=
        '<span class="fx-tok-field"><span class="fx-tok-bracket">[</span>' +
        esc(inner) +
        '<span class="fx-tok-bracket">]</span></span>';
    } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(tok)) {
      html += '<span class="fx-tok-fn">' + esc(tok) + '</span>';
    } else if (tok === '(' || tok === ')' || tok === '（' || tok === '）') {
      const cls = matchedParens.has(start) ? 'fx-tok-paren fx-tok-paren-match' : 'fx-tok-paren';
      html += '<span class="' + cls + '">' + esc(tok) + '</span>';
    } else if (/^["'“‘]/.test(tok)) {
      html += '<span class="fx-tok-str">' + esc(tok) + '</span>';
    } else if (/^\d/.test(tok)) {
      html += '<span class="fx-tok-num">' + esc(tok) + '</span>';
    } else {
      html += '<span class="fx-tok-op">' + esc(tok) + '</span>';
    }
    lastIdx = start + tok.length;
  }
  if (lastIdx < expr.length) {
    html += esc(expr.slice(lastIdx));
  }
  // 末尾为换行时补一个零宽空格，确保换行高度与 textarea 完全一致
  if (expr.endsWith('\n')) html += ' ';
  return html;
}

export function referencedFields(expr: string, fields: Array<FieldSpec & { id: string }>) {
  const names = new Set(
    (formulaStructure(expr).match(/\[[^\]]+\]|[\u4e00-\u9fa5]+/g) ?? [])
      .map((name) => name.startsWith('[') ? name.slice(1, -1).trim() : name),
  );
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
      expr: `ROUND(${wrapCap(`${base} × [档位系数]`)}, 0)`,
      explain: '已关联地域模板的 [档位系数] 字段，并自动包裹 ROUND(..., 0) 确保结果为整数',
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
