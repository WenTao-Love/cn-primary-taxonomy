#!/usr/bin/env node
/**
 * test-hanzi-stroke.mjs
 * 汉字笔顺与描红回归测试
 *
 * 覆盖：vendor 渲染库与两份许可、用字数据完整性（逐字 strokes/medians 对齐）、
 *       映射表 ↔ topics.json 一致性、构建产物 shared/data/hanzi-strokes.js、
 *       组件在无 DOM 环境下的降级路径、三个学习入口的脚本引入。
 *
 * 运行：node scripts/test-hanzi-stroke.mjs
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function assert(cond, name) {
  if (cond) { console.log(`  ✅ ${name}`); pass++; }
  else { console.error(`  ❌ ${name}`); fail++; }
}

console.log('汉字笔顺与描红回归测试\n');

// ---------- 1) 资产与许可 ----------
const vendorJs = resolve(ROOT, 'shared/vendor/hanzi-writer.min.js');
assert(existsSync(vendorJs), 'vendor 渲染库存在 shared/vendor/hanzi-writer.min.js');
const vendorText = readFileSync(vendorJs, 'utf8');
assert(vendorText.includes('HanziWriter'), 'vendor 库暴露全局 HanziWriter');
assert(/v3\.7\.3/.test(vendorText), 'vendor 库版本为 v3.7.3');
assert(existsSync(resolve(ROOT, 'shared/vendor/licenses/HANZI-WRITER-MIT.txt')), 'MIT 许可文本入库');
assert(existsSync(resolve(ROOT, 'shared/vendor/licenses/ARPHICPL.TXT')), 'Arphic 公众授权文本入库（字形数据）');

// ---------- 2) 数据完整性 ----------
const map = JSON.parse(readFileSync(resolve(ROOT, 'data/hanzi-model-map.json'), 'utf8'));
const modelTopics = map.topics || {};
assert(Object.keys(modelTopics).length > 0, `映射表含 ${Object.keys(modelTopics).length} 个知识点`);
const hanziDir = resolve(ROOT, 'data/vendor/hanzi-writer-data');
const files = readdirSync(hanziDir).filter(f => f.endsWith('.json'));
assert(files.length > 0, `vendor 用字数据 ${files.length} 个文件`);

const union = new Set();
for (const conf of Object.values(modelTopics)) (conf.chars || []).forEach(c => union.add(c));
const missingFiles = [...union].filter(c => !existsSync(resolve(hanziDir, `${c}.json`)));
assert(missingFiles.length === 0, `用字表 ${union.size} 个汉字全部有原始数据（缺: ${missingFiles.join('') || '无'}）`);

let badShape = [];
for (const c of union) {
  const d = JSON.parse(readFileSync(resolve(hanziDir, `${c}.json`), 'utf8'));
  if (!Array.isArray(d.strokes) || !Array.isArray(d.medians) || d.strokes.length !== d.medians.length || d.strokes.length === 0) {
    badShape.push(c);
  }
}
assert(badShape.length === 0, '每个字的 strokes/medians 非空且逐笔对齐');

// ---------- 3) 映射表 ↔ topics.json 一致 ----------
const topicsRaw = JSON.parse(readFileSync(resolve(ROOT, 'data/topics.json'), 'utf8'));
const topics = Array.isArray(topicsRaw) ? topicsRaw : (topicsRaw.topics || topicsRaw.data);
const byId = new Map(topics.map(t => [t.id, t]));
let inconsistent = [];
for (const [id, conf] of Object.entries(modelTopics)) {
  const t = byId.get(id);
  if (!t || t.modelRef !== 'hanzi-stroke' || JSON.stringify(t.modelChars) !== JSON.stringify(conf.chars)) inconsistent.push(id);
}
assert(inconsistent.length === 0, `topics.json 中挂载字段与映射表一致（${inconsistent.join(',') || '无不一致'}）`);
const stale = topics.filter(t => t.modelRef === 'hanzi-stroke' && !(t.id in modelTopics)).map(t => t.id);
assert(stale.length === 0, `无游离的 hanzi-stroke 挂载（${stale.join(',') || '无'}）`);

// ---------- 4) 构建产物 ----------
const builtPath = resolve(ROOT, 'shared/data/hanziStrokes.js');
assert(existsSync(builtPath), '构建产物 shared/data/hanziStrokes.js 存在');
const builtText = readFileSync(builtPath, 'utf8');
assert(builtText.includes('__CNPT_EMBEDDED.hanziStrokes'), '产物使用 hanziStrokes 数据集名（与文件名/加载器一致）');
const jsonStart = builtText.indexOf('=', builtText.indexOf('__CNPT_EMBEDDED.hanziStrokes')) + 1;
const built = JSON.parse(builtText.slice(jsonStart).trim().replace(/;\s*$/, ''));
assert(Object.keys(built.chars).length === files.length, `产物含全部 ${files.length} 个字`);
assert(Object.keys(built.models).length === Object.keys(modelTopics).length, '产物含全部知识点用字映射');

// ---------- 5) 组件降级路径（无渲染库 / 无 DOM 时不抛错） ----------
const store = {};
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const created = [];
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ id: '', textContent: '', style: {} }),
  head: { appendChild: tag => created.push(tag) }
};
globalThis.CNPT = { components: {}, utils: { escapeHtml: s => String(s) } };
globalThis.__CNPT_EMBEDDED = { hanziStrokes: { chars: { '一': { strokes: ['M 1 1'], medians: [[1, 1]] } }, models: {} } };

await import('../shared/js/components/hanzi-stroke.js');
const api = globalThis.CNPT.components.hanziStroke;
assert(api && typeof api.render === 'function', '组件注册为 CNPT.components.hanziStroke');

function fakeEl() {
  return {
    dataset: {}, classList: { add() {} }, innerHTML: '', textContent: '',
    disabled: false, setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }
  };
}
const el = fakeEl();
const res = api.render(el, {});
assert(res && typeof res.hint === 'string' && res.hint.length > 0, 'render() 同步返回 hint');
assert(el.innerHTML.includes('一') && el.innerHTML.includes('二'), '未给用字时回退内置示例字');
assert(created.some(t => t.id === 'cnpt-hanzi-stroke-styles'), '组件注入自身样式');
let readyOk = true;
try { await res.ready; } catch { readyOk = false; }
assert(readyOk, '数据就绪流程无异常（无渲染库时安全降级）');

// ---------- 6) 页面接入 ----------
for (const page of ['student-web/index.html', 'parent-web/index.html', 'h5/index.html']) {
  const html = readFileSync(resolve(ROOT, page), 'utf8');
  assert(html.includes('shared/vendor/hanzi-writer.min.js') && html.includes('shared/js/components/hanzi-stroke.js'),
    `${page} 已引入渲染库与组件`);
}
// 配置透传：visual-models 从外层 .cnpt-vm-slot 取 data-chars 交给组件，避免回退成示例字
await import('../shared/js/components/visual-models.js');
assert(globalThis.CNPT.components.visualModels.MODELS['hanzi-stroke'], 'visual-models 注册 hanzi-stroke 模型');
{
  const slot = { dataset: { chars: '一,二', topicId: 'ct_YW1S017' } };
  const body = fakeEl();
  body.closest = () => slot;
  globalThis.CNPT.components.visualModels.MODELS['hanzi-stroke'].render(body);
  assert(body.innerHTML.includes('一') && body.innerHTML.includes('二') && !body.innerHTML.includes('三'),
    '模型正确读取外层用字表（不回退内置示例）');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
