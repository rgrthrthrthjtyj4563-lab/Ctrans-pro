#!/usr/bin/env node
/**
 * 工程边界自动守卫脚本（零第三方依赖）
 *
 * 子命令：
 *   pnpm guard:check     校对冻结区与共享层变更（已自动挂入 prebuild）
 *   pnpm guard:lock      为冻结区与守卫自身加上系统级只读锁（macOS chflags uchg）
 *   pnpm guard:unlock    解锁指定文件（支持路径或文件名关键词）或 --all 全部解锁
 *   pnpm guard:baseline  刷新当前已认可的基线哈希快照并重新锁定冻结区
 *   pnpm guard:status    查看当前物理锁与边界状态
 *
 * 授权临时放行共享层（单次命令生效）：
 *   GUARD_ALLOW=src/context/TaskDataContext.tsx pnpm build
 *   （多个文件用英文逗号分隔）
 */

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'boundary.config.json');
const SNAPSHOT_PATH = path.join(ROOT, 'boundary.snapshot.json');
const IS_MAC = process.platform === 'darwin';

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('[guard] 缺少 boundary.config.json');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** 递归展开目录通配符（支持 `dir/**` 与精确文件路径） */
function expandPatterns(patterns) {
  const result = new Set();
  for (const pattern of patterns) {
    if (pattern.endsWith('/**')) {
      const baseRel = pattern.slice(0, -3);
      const baseAbs = path.join(ROOT, baseRel);
      if (!fs.existsSync(baseAbs)) continue;
      walkFiles(baseAbs, (absPath) => {
        const name = path.basename(absPath);
        if (name === '.DS_Store' || name.startsWith('._')) return;
        result.add(toPosix(path.relative(ROOT, absPath)));
      });
    } else {
      const abs = path.join(ROOT, pattern);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        result.add(toPosix(pattern));
      }
    }
  }
  return [...result].sort();
}

function walkFiles(dir, onFile) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, onFile);
    else if (entry.isFile()) onFile(full);
  }
}

function sha256(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

function setImmutable(relPath, lock) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return;
  if (IS_MAC) {
    execFileSync('chflags', [lock ? 'uchg' : 'nouchg', abs]);
  } else {
    fs.chmodSync(abs, lock ? 0o444 : 0o644);
  }
}

function isLocked(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return false;
  if (IS_MAC) {
    const out = execFileSync('stat', ['-f', '%Sf', abs], { encoding: 'utf8' }).trim();
    return out.split(',').includes('uchg');
  }
  return (fs.statSync(abs).mode & 0o222) === 0;
}

function buildSnapshot(config) {
  const frozenFiles = expandPatterns(config.frozen);
  const guardedFiles = expandPatterns(config.guarded);
  const selfFiles = expandPatterns(config.selfProtected || []);
  const hashes = {};
  for (const f of [...frozenFiles, ...guardedFiles, ...selfFiles]) {
    hashes[f] = sha256(f);
  }
  return {
    updatedAt: new Date().toISOString(),
    frozenFiles,
    guardedFiles,
    selfFiles,
    hashes,
  };
}

function writeSnapshot(snapshot) {
  if (fs.existsSync(SNAPSHOT_PATH)) setImmutable('boundary.snapshot.json', false);
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  setImmutable('boundary.snapshot.json', true);
}

function parseAllowEnv(name) {
  const raw = process.env[name] || '';
  return new Set(
    raw
      .split(',')
      .map((s) => toPosix(s.trim().replace(/^\.\//, '')))
      .filter(Boolean),
  );
}

function cmdLock() {
  const config = loadConfig();
  const frozenFiles = expandPatterns(config.frozen);
  const selfFiles = expandPatterns(config.selfProtected || []);
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    writeSnapshot(buildSnapshot(config));
    console.log('[guard] 已自动初始化基线快照 boundary.snapshot.json');
  } else {
    setImmutable('boundary.snapshot.json', true);
  }
  for (const f of [...frozenFiles, ...selfFiles]) {
    setImmutable(f, true);
  }
  console.log(`[guard] 已加物理只读锁（chflags uchg）：冻结区 ${frozenFiles.length} 个文件 + 守卫配置 ${selfFiles.length + 1} 个文件。`);
}

function cmdUnlock(args) {
  const config = loadConfig();
  const lockable = [
    ...expandPatterns(config.frozen),
    ...expandPatterns(config.selfProtected || []),
    ...(fs.existsSync(SNAPSHOT_PATH) ? ['boundary.snapshot.json'] : []),
  ];

  if (!args.length) {
    console.log('用法：');
    console.log('  pnpm guard:unlock <路径或文件名关键词>  解锁匹配的冻结文件');
    console.log('  pnpm guard:unlock --all                解锁全部冻结文件（如 git pull 前）');
    process.exit(1);
  }

  const targets = args.includes('--all')
    ? lockable
    : lockable.filter((f) => args.some((q) => f === toPosix(q) || f.includes(q)));

  if (!targets.length) {
    console.error(`[guard] 未匹配到任何锁定文件：${args.join(', ')}`);
    process.exit(1);
  }

  for (const f of targets) {
    setImmutable(f, false);
  }
  console.log(`[guard] 已解锁 ${targets.length} 个文件：`);
  for (const f of targets) console.log(`  - ${f}`);
  console.log('[guard] 修改完成确认无误后，请运行 pnpm guard:baseline 刷新基线并重新上锁。');
}

function cmdBaseline() {
  const config = loadConfig();
  const snapshot = buildSnapshot(config);
  writeSnapshot(snapshot);
  for (const f of [...snapshot.frozenFiles, ...snapshot.selfFiles]) {
    setImmutable(f, true);
  }
  console.log(
    `[guard] 基线已刷新（冻结区 ${snapshot.frozenFiles.length} 个文件已锁定，共享层 ${snapshot.guardedFiles.length} 个文件已记录指纹）。`,
  );
}

function cmdCheck() {
  const config = loadConfig();
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    console.error('[guard] 尚未初始化基线，请先运行 pnpm guard:baseline');
    process.exit(1);
  }

  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const allowGuarded = parseAllowEnv('GUARD_ALLOW');
  const allowFrozen = parseAllowEnv('GUARD_ALLOW_FROZEN');

  const currentFrozen = expandPatterns(config.frozen);
  const currentGuarded = expandPatterns(config.guarded);
  const currentSelf = expandPatterns(config.selfProtected || []);

  const frozenViolations = [];
  const guardedViolations = [];
  const selfViolations = [];
  const unlockedFrozen = [];

  // 检查守卫自身是否被篡改
  for (const f of currentSelf) {
    if (sha256(f) !== snapshot.hashes[f]) selfViolations.push(f);
  }

  // 检查冻结区：修改、删除、新增
  const baselineFrozenSet = new Set(snapshot.frozenFiles || []);
  for (const f of new Set([...baselineFrozenSet, ...currentFrozen])) {
    const curHash = sha256(f);
    const oldHash = snapshot.hashes[f] ?? null;
    if (curHash !== oldHash && !allowFrozen.has(f)) {
      frozenViolations.push({ file: f, reason: curHash === null ? '被删除' : oldHash === null ? '新增文件' : '内容被修改' });
    }
    if (curHash !== null && !isLocked(f)) {
      unlockedFrozen.push(f);
    }
  }

  // 检查共享层：修改或删除（未显式 GUARD_ALLOW 放行即阻断）
  const baselineGuardedSet = new Set(snapshot.guardedFiles || []);
  for (const f of new Set([...baselineGuardedSet, ...currentGuarded])) {
    const curHash = sha256(f);
    const oldHash = snapshot.hashes[f] ?? null;
    if (curHash !== oldHash && !allowGuarded.has(f)) {
      guardedViolations.push({ file: f, reason: curHash === null ? '被删除' : '内容被修改' });
    }
  }

  if (selfViolations.length || frozenViolations.length || guardedViolations.length) {
    console.error('\n================ [边界守卫拦截] ================');
    if (selfViolations.length) {
      console.error('\n❌ 守卫配置/脚本被修改（禁止 AI 自行绕过守卫）：');
      for (const f of selfViolations) console.error(`   - ${f}`);
    }
    if (frozenViolations.length) {
      console.error('\n❌ 触碰【冻结区】文件（严禁修改）：');
      for (const v of frozenViolations) console.error(`   - ${v.file}（${v.reason}）`);
    }
    if (guardedViolations.length) {
      console.error('\n❌ 未授权修改【共享层】文件：');
      for (const v of guardedViolations) console.error(`   - ${v.file}（${v.reason}）`);
      console.error(
        `\n👉 若已获用户明确授权修改上述共享层文件，请使用：\n   GUARD_ALLOW=${guardedViolations.map((v) => v.file).join(',')} pnpm build`,
      );
      console.error('   用户验收通过后，由用户运行 pnpm guard:baseline 更新基线。');
    }
    console.error('\n==================================================\n');
    process.exit(1);
  }

  if (allowGuarded.size) {
    console.log(`[guard] 本次按授权放行共享层：${[...allowGuarded].join(', ')}`);
  }
  if (unlockedFrozen.length) {
    console.warn(`[guard] 提示：有 ${unlockedFrozen.length} 个冻结文件当前未上物理锁，建议运行 pnpm guard:lock 重新锁定。`);
  }
  console.log(
    `[guard] 边界校验通过（冻结区 ${currentFrozen.length} 项完整，共享层 ${currentGuarded.length} 项合规）。`,
  );
}

function cmdStatus() {
  const config = loadConfig();
  const frozenFiles = expandPatterns(config.frozen);
  const guardedFiles = expandPatterns(config.guarded);
  const snapshot = fs.existsSync(SNAPSHOT_PATH)
    ? JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'))
    : null;

  const lockedCount = frozenFiles.filter((f) => isLocked(f)).length;
  console.log(`冻结区文件：${frozenFiles.length} 个（已上物理只读锁：${lockedCount}/${frozenFiles.length}）`);
  if (!snapshot) {
    console.log('基线快照：未初始化（请运行 pnpm guard:baseline）');
    return;
  }
  console.log(`基线时间：${snapshot.updatedAt}`);
  const changedGuarded = guardedFiles.filter((f) => sha256(f) !== snapshot.hashes[f]);
  const changedFrozen = frozenFiles.filter((f) => sha256(f) !== snapshot.hashes[f]);
  console.log(`冻结区变更：${changedFrozen.length ? changedFrozen.join(', ') : '无'}`);
  console.log(`共享层变更：${changedGuarded.length ? changedGuarded.join(', ') : '无'}`);
}

const [, , cmd = 'check', ...rest] = process.argv;
switch (cmd) {
  case 'lock':
    cmdLock();
    break;
  case 'unlock':
    cmdUnlock(rest);
    break;
  case 'baseline':
    cmdBaseline();
    break;
  case 'check':
    cmdCheck();
    break;
  case 'status':
    cmdStatus();
    break;
  default:
    console.error(`[guard] 未知命令: ${cmd}（支持: check | lock | unlock | baseline | status）`);
    process.exit(1);
}
