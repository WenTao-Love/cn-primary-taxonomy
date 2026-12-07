#!/usr/bin/env node
/**
 * a11y-smoke.mjs
 * 关键页面的无障碍冒烟闸：用 axe-core（MPL-2.0，已 vendor 在 shared/vendor/axe.min.js）
 * 在 jsdom 里对构建产物做静态扫描，只把 serious / critical 违规计为失败。
 *
 * 依赖：jsdom 仅用于本地/CI 的无头 DOM，属开发期依赖，装在 .tmp/a11y（.gitignore 内）：
 *   npm install --prefix .tmp/a11y jsdom
 * 缺依赖时脚本会给出提示并以退出码 2 结束（不算“通过”）。
 *
 * 用法：
 *   node scripts/a11y-smoke.mjs                     # 默认关键页面
 *   node scripts/a11y-smoke.mjs --pages a.html,b.html
 *   node scripts/a11y-smoke.mjs --pages a.html,b.html
 *   node scripts/a11y-smoke.mjs --json
 *
 * 已知边界（诚实声明）：
 *   - 不加载外部 CSS/JS，「color-contrast」类依赖渲染结果的规则被显式禁用；
 *     颜色对比度需要在真机/浏览器回归里补（见 docs 第五批报告）。
 *   - 只做静态一次性扫描，不覆盖运行时动态渲染后的 DOM。
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const AXE_PATH = resolve(ROOT, 'shared/vendor/axe.min.js');

const DEFAULT_PAGES = [
  'index.html',
  'h5/index.html',
  'cn-primary-taxonomy-student.html',
  'cn-primary-taxonomy-parent.html'
];

const args = process.argv.slice(2);
const JSON_ONLY = args.includes('--json');
const pagesArg = (args.find(a => a.startsWith('--pages=')) || '').split('=')[1];
const PAGES = pagesArg ? pagesArg.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_PAGES;

let failures = 0;
function log(ok, name, detail = '') {
  if (!ok) failures++;
  if (!JSON_ONLY) console.log(`${ok ? '✅' : '❌'} ${name}${detail ? '  ' + detail : ''}`);
}

// ---------- jsdom（开发期依赖） ----------
async function loadJsdom() {
  const require = createRequire(import.meta.url);
  const candidates = [
    resolve(ROOT, '.tmp/a11y/node_modules/jsdom'),
    resolve(ROOT, 'node_modules/jsdom')
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try { return require(p); } catch { /* 继续找 */ }
  }
  return null;
}

const jsdom = await loadJsdom();
if (!jsdom) {
  console.error('缺少 jsdom（开发期依赖）。请先执行：npm install --prefix .tmp/a11y jsdom');
  process.exit(2);
}
const { JSDOM } = jsdom;

if (!existsSync(AXE_PATH)) {
  console.error('缺少 shared/vendor/axe.min.js');
  process.exit(2);
}
const axeSource = readFileSync(AXE_PATH, 'utf8');

// 依赖外部渲染结果的规则：离线静态扫描无法覆盖，显式关闭而不是假装通过
const DISABLED_RULES = ['color-contrast'];

const summary = [];
for (const page of PAGES) {
  const file = resolve(ROOT, page);
  if (!existsSync(file)) {
    log(false, `${page} 存在`, '文件不存在');
    continue;
  }
  const html = readFileSync(file, 'utf8');
  const dom = new JSDOM(html, {
    url: 'https://cnpt.local/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  try {
    window.eval(axeSource);
  } catch (e) {
    log(false, `${basename(page)} axe 注入`, String(e.message || e));
    window.close();
    continue;
  }
  let result;
  try {
    result = await window.axe.run(window.document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      rules: Object.fromEntries(DISABLED_RULES.map(id => [id, { enabled: false }]))
    });
  } catch (e) {
    log(false, `${basename(page)} axe 运行`, String(e.message || e));
    window.close();
    continue;
  }
  const bad = result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  const byRule = new Map();
  for (const v of bad) byRule.set(v.id, (byRule.get(v.id) || 0) + v.nodes.length);
  const detail = [...byRule.entries()].map(([k, n]) => `${k}×${n}`).join(' ');
  log(bad.length === 0, `${page} 无 serious/critical 违规`,
    bad.length ? `${bad.length} 条规则 / ${detail}` : `${result.violations.length} 条提示级`);
  summary.push({ page, violations: bad.length, byRule: Object.fromEntries(byRule) });
  window.close();
}

if (JSON_ONLY) console.log(JSON.stringify({ ok: failures === 0, failed: failures, pages: summary }, null, 2));
else console.log(`\n结果：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
process.exit(failures === 0 ? 0 : 1);
