#!/usr/bin/env node
/**
 * verify-sw.mjs
 * Service Worker 治理闸：不启动真实浏览器，做静态可验证的检查。
 *
 *   1. sw.js 语法可解析（node --check 同义，用 vm 编译）。
 *   2. 预缓存清单里的每个路径在仓库中都真实存在（防止 addAll/预缓存集体 404）。
 *   3. 缓存名同时带结构版本与构建戳（发版即失效）。
 *   4. 运行时缓存有「过期 + 条数上限」清理（防止无限膨胀）。
 *   5. 导航路由是 networkFirst（先 fetch 后 cache.match），不得 cacheFirst
 *      —— 这是旧实现「发版后永远看到旧页面」的根因，这里做成硬性断言。
 *
 * 用法：node scripts/verify-sw.mjs [--json]
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SW_PATH = resolve(ROOT, 'sw.js');

const args = process.argv.slice(2);
const JSON_ONLY = args.includes('--json');
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  if (!JSON_ONLY) console.log(`${ok ? '✅' : '❌'} ${name}${detail ? '  ' + detail : ''}`);
}

if (!existsSync(SW_PATH)) {
  console.error('缺少 sw.js');
  process.exit(2);
}
const src = readFileSync(SW_PATH, 'utf8');

// 1. 语法可编译
{
  let ok = true, err = '';
  try { new vm.Script(src, { filename: 'sw.js' }); } catch (e) { ok = false; err = String(e.message || e); }
  check('sw.js 语法可编译', ok, err);
}

// 2. 预缓存清单文件均存在
{
  const lists = [...src.matchAll(/const (CORE_FILES|WEEKLY_FILES) = \[([\s\S]*?)\];/g)];
  const urls = [];
  for (const [, , body] of lists) {
    for (const m of body.matchAll(/['"]([^'"]+)['"]/g)) urls.push(m[1]);
  }
  const missing = urls.filter(u => {
    const p = u === '/' ? 'index.html' : u.replace(/^\//, '');
    return !existsSync(resolve(ROOT, p));
  });
  check('预缓存清单路径均存在', missing.length === 0 && urls.length > 0,
    missing.length ? `缺失 ${missing.join(', ')}` : `${urls.length} 条`);
}

// 3. 缓存名含版本 + 构建戳
{
  const hasVersionedName = /cnpt-precache-\$\{CACHE_VERSION\}-\$\{stamp\}/.test(src) &&
    /cnpt-runtime-\$\{CACHE_VERSION\}-\$\{stamp\}/.test(src);
  check('缓存名带结构版本 + 构建戳', hasVersionedName);
}

// 4. 过期与条数上限
{
  check('运行时缓存有过期清理',
    /RUNTIME_MAX_AGE_MS\s*=\s*7 \* 24 \* 3600 \* 1000/.test(src) &&
    /now - r\.ts > maxAgeMs/.test(src));
  check('运行时缓存有条数上限（LRU）',
    /RUNTIME_MAX_ENTRIES\s*=\s*120/.test(src) && /alive\.slice\(0, overflow\)/.test(src));
}

// 5. 导航必须 networkFirst（源码顺序：导航分支内 fetch 在 cache.match 之前）
{
  const navBranch = src.split('if (isNavigation(request))')[1] || '';
  const branchBody = navBranch.split('return;')[0] || '';
  const fetchIdx = branchBody.indexOf('fetch(request)');
  const matchIdx = branchBody.indexOf('cache.match(request)');
  check('导航路由为 networkFirst（先 fetch 后 match）',
    fetchIdx > -1 && matchIdx > -1 && fetchIdx < matchIdx,
    `fetch@${fetchIdx} match@${matchIdx}`);
}

if (JSON_ONLY) console.log(JSON.stringify({ ok: failures === 0, failed: failures }, null, 2));
else console.log(`\n结果：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
process.exit(failures === 0 ? 0 : 1);
