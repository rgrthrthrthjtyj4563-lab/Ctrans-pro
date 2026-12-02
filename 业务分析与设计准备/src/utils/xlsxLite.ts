/**
 * 精简 xlsx 读写（无第三方依赖）：xlsx 本质是 zip 包着的几段 XML。
 * - parseXlsx：解压（浏览器原生 DecompressionStream）后读第一张表，返回按列对齐的字符串矩阵；
 * - buildXlsx：生成最小可被 Excel / WPS 打开的 xlsx（行内字符串、zip 存储不压缩），用于下载导入模板。
 * 只服务「固定两列模板」这类原型导入场景，不追求覆盖全部 Excel 特性。
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解析 xlsx，请改用 Chrome / Edge / Safari 16.4+');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 按 zip 中央目录取条目（Excel 写出的文件带数据描述符，只有中央目录里的长度可靠） */
async function readZipEntries(bytes: Uint8Array<ArrayBuffer>): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 xlsx 文件');
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const entries = new Map<string, Uint8Array<ArrayBuffer>>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(off, true) !== 0x02014b50) throw new Error('xlsx 文件已损坏');
    const method = view.getUint16(off + 10, true);
    const csize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    // 本地文件头：30 字节固定头 + 文件名长度(26) + 扩展字段长度(28)
    const dataStart = localOff + 30 + view.getUint16(localOff + 26, true) + view.getUint16(localOff + 28, true);
    const data = bytes.subarray(dataStart, dataStart + csize);
    entries.set(name, method === 0 ? data : await inflate(data));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** 列号字母 → 下标（A→0、B→1…） */
function colIndex(ref: string): number {
  let idx = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    idx = idx * 26 + (code - 64);
  }
  return idx - 1;
}

/** 节点内全部 <t> 文本拼接（兼容富文本 <r><t> 片段） */
function textOf(node: Element | undefined): string {
  if (!node) return '';
  let out = '';
  for (const t of Array.from(node.getElementsByTagName('t'))) out += t.textContent ?? '';
  return out;
}

function parseXml(xml: Uint8Array): Document {
  return new DOMParser().parseFromString(dec.decode(xml), 'application/xml');
}

/** 读取第一张工作表：返回行矩阵（空单元格为空串，按列位置对齐） */
export async function parseXlsx(file: Blob): Promise<string[][]> {
  const entries = await readZipEntries(new Uint8Array(await file.arrayBuffer()));
  const sheetEntry = [...entries.keys()].find((k) => /^xl\/worksheets\/sheet1\.xml$/.test(k));
  if (!sheetEntry) throw new Error('xlsx 中未找到工作表');
  const shared: string[] = [];
  const sst = entries.get('xl/sharedStrings.xml');
  if (sst) {
    for (const si of Array.from(parseXml(sst).getElementsByTagName('si'))) shared.push(textOf(si));
  }
  const rows: string[][] = [];
  for (const row of Array.from(parseXml(entries.get(sheetEntry)!).getElementsByTagName('row'))) {
    const cells: string[] = [];
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const idx = colIndex(c.getAttribute('r') ?? '');
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0];
      cells[idx] = t === 's' ? shared[Number(v?.textContent)] ?? '' : t === 'inlineStr' ? textOf(c.getElementsByTagName('is')[0]) : v?.textContent ?? '';
    }
    rows.push(cells);
  }
  return rows;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 写一个 zip（存储方式，不压缩；仅 ASCII 条目名） */
function buildZip(files: Array<[string, string]>): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // 本地文件头签名
    lv.setUint16(4, 20, true); // 版本
    lv.setUint16(6, 0x0800, true); // UTF-8 文件名
    lv.setUint16(12, 0x21, true); // DOS 日期 1980-01-01
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const cen = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); // 中央目录签名
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cen.set(nameBytes, 46);
    parts.push(local, data);
    central.push(cen);
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // 目录结束签名
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const part of [...parts, ...central, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/** 生成单表 xlsx（字符串单元格，行内字符串写法） */
export function buildXlsx(rows: string[][]): Blob {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const colName = (i: number) => String.fromCharCode(65 + i);
  const sheetRows = rows
    .map((r, ri) => `<row r="${ri + 1}">${r
      .map((v, ci) => `<c r="${colName(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`)
      .join('')}</row>`)
    .join('');
  const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`;
  const bytes = buildZip([
    ['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')],
    ['_rels/.rels', xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')],
    ['xl/workbook.xml', xml('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="服务提供方名单" sheetId="1" r:id="rId1"/></sheets></workbook>')],
    ['xl/_rels/workbook.xml.rels', xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')],
    ['xl/worksheets/sheet1.xml', xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`)],
  ]);
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
