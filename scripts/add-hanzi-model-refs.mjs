#!/usr/bin/env node
/**
 * add-hanzi-model-refs.mjs
 * 把 data/hanzi-model-map.json 里的「知识点 → 笔顺用字表」落到 data/topics.json：
 *   topic.modelRef   = 'hanzi-stroke'
 *   topic.modelChars = ['一','二',...]
 *
 * 幂等：重复执行结果一致；映射表里已删除的知识点会同步摘掉这两个字段（残留清理）。
 * 用法：node scripts/add-hanzi-model-refs.mjs [--dry-run]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAP_PATH = resolve(ROOT, 'data', 'hanzi-model-map.json');
const TOPICS_PATH = resolve(ROOT, 'data', 'topics.json');
const DRY = process.argv.includes('--dry-run');

const map = JSON.parse(readFileSync(MAP_PATH, 'utf8'));
const doc = JSON.parse(readFileSync(TOPICS_PATH, 'utf8'));
const isDict = doc && !Array.isArray(doc) && Array.isArray(doc.topics);
const topics = isDict ? doc.topics : doc;
if (!Array.isArray(topics)) {
  console.error('✗ topics.json 结构无法识别（应为数组或 {topics:[...]}）');
  process.exit(1);
}

const byId = new Map(topics.map(t => [t.id, t]));
let added = 0, updated = 0, removed = 0, missing = [];

for (const [topicId, conf] of Object.entries(map.topics || {})) {
  const topic = byId.get(topicId);
  if (!topic) { missing.push(topicId); continue; }
  const chars = Array.isArray(conf.chars) ? conf.chars.slice() : [];
  if (!chars.length) { missing.push(`${topicId}(空用字表)`); continue; }
  const sameChars = Array.isArray(topic.modelChars) &&
    topic.modelChars.length === chars.length &&
    topic.modelChars.every((c, i) => c === chars[i]);
  if (topic.modelRef === 'hanzi-stroke' && sameChars) continue;
  topic.modelRef = 'hanzi-stroke';
  topic.modelChars = chars;
  if (sameChars) updated++; else added++;
}

// 清理：不在映射表里的 hanzi-stroke 挂载（防止手工残留）
const validIds = new Set(Object.keys(map.topics || {}));
for (const t of topics) {
  if (t.modelRef === 'hanzi-stroke' && !validIds.has(t.id)) {
    delete t.modelRef;
    delete t.modelChars;
    removed++;
  }
}

if (missing.length) {
  console.warn(`⚠️ 映射表中有 ${missing.length} 个知识点在 topics.json 找不到: ${missing.join(', ')}`);
}

const out = JSON.stringify(doc, null, 2) + '\n';
if (DRY) {
  console.log(`[dry-run] 新增 ${added} / 更新 ${updated} / 清理 ${removed}`);
} else {
  writeFileSync(TOPICS_PATH, out, 'utf8');
  console.log(`✓ 新增 ${added} / 更新 ${updated} / 清理 ${removed}，共 ${validIds.size} 个知识点挂载汉字笔顺模型`);
}
