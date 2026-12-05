#!/usr/bin/env node
/**
 * test-budget-plan.mjs
 * 预算感知排期（fsrs-rs Cost-AdrPolicy 启发）回归测试
 *
 * 运行：node scripts/test-budget-plan.mjs
 * 覆盖：耗时/价值估算单调性、预算内贪心选卡、预算为 0、
 *       buildTodayPlan 返回排入/顺延与预计耗时。
 */
import assert from 'node:assert/strict';

const store = {};
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
globalThis.CNPT = {};
globalThis.CNPT.constants = {
  COLORS: {},
  LEARNING_BUDGET: { DAILY_MINUTES: 75, REVIEW_RATIO: 0.5, MIN_REVIEW_MINUTES: 10 },
  ERROR_REASONS: {}
};
globalThis.CNPT.utils = { localDateKey: () => '2026-12-05', escapeHtml: s => String(s == null ? '' : s) };
globalThis.CNPT.storage = {
  create(role) {
    return {
      role,
      getFsrsState() { try { return JSON.parse(store[`cnpt-${role}-fsrs`] || 'null'); } catch { return null; } },
      setFsrsState(s) { store[`cnpt-${role}-fsrs`] = JSON.stringify(s || {}); },
      getTodaySeconds() { try { return JSON.parse(store['cnpt-today'] || '{}'); } catch { return {}; } },
      getLowLevelMistakes() { return []; },
      addLowLevelMistake() {},
      clearLowLevelMistakes() {}
    };
  }
};

await import('../shared/js/components/fsrs-scheduler.js');
await import('../shared/js/components/fsrs6-scheduler.js');
await import('../shared/js/components/fsrs-engine.js');

const fsrs = globalThis.CNPT.fsrs;
const DAY_MS = 24 * 3600 * 1000;
const results = [];
function test(name, fn) {
  try { fn(); results.push(['PASS', name]); console.log('  ✓', name); }
  catch (e) { results.push(['FAIL', `${name}: ${e.message}`]); console.error('  ✗', name, '\n   ', e.message); }
}

console.log('\n预算感知排期测试\n');

const topics = [
  { id: 'A', name: '基础点', subject: '数学', grade: 7, difficulty: 1 },
  { id: 'B', name: '中等点', subject: '数学', grade: 8, difficulty: 3 },
  { id: 'C', name: '困难点', subject: '数学', grade: 9, difficulty: 5 }
];
const topicMap = new Map(topics.map(t => [t.id, t]));

function freshEngine(cards) {
  delete store['cnpt-student-fsrs'];
  delete store['cnpt-today'];
  fsrs._clearCache();
  const e = fsrs.create('student');
  e.cards = cards;
  return e;
}

const past = (days) => Date.now() - days * DAY_MS;

test('耗时估算：难度/错误/逾期越大越费时', () => {
  const e = freshEngine({});
  const cheap = e.estimateReviewCost(null, topics[0]);
  const heavy = e.estimateReviewCost(
    { consecutiveWrong: 3, nextReview: past(7) },
    topics[2]
  );
  assert.ok(heavy > cheap, `heavy(${heavy}) 应大于 cheap(${cheap})`);
  assert.ok(cheap >= 2.5 && heavy <= 12, '耗时在合理区间内');
});

test('价值估算：薄弱+逾期卡片价值更高', () => {
  const e = freshEngine({});
  const weak = e.estimateReviewValue({ stability: 1, consecutiveWrong: 3, nextReview: past(10), lastReview: past(10) });
  const solid = e.estimateReviewValue({ stability: 60, consecutiveWrong: 0, nextReview: past(1), lastReview: past(2) });
  assert.ok(weak > solid, `weak(${weak}) 应大于 solid(${solid})`);
  assert.equal(e.estimateReviewValue(null), 1, '无卡片时价值兜底为 1');
});

test('预算内贪心选卡：排入总耗时不超预算，其余顺延', () => {
  const e = freshEngine({
    A: { stability: 30, consecutiveWrong: 0, nextReview: past(1), lastReview: past(2) },
    B: { stability: 1, consecutiveWrong: 2, nextReview: past(9), lastReview: past(9) },
    C: { stability: 5, consecutiveWrong: 1, nextReview: past(3), lastReview: past(4) }
  });
  const r = e.selectReviewWithinBudget(['A', 'B', 'C'], topicMap, 8);
  const sum = r.selected.reduce((s, x) => s + x.cost, 0);
  assert.ok(sum <= 8, `排入总耗时 ${sum} 应 ≤ 8`);
  assert.ok(r.selected.length >= 1, '至少排入一张');
  assert.equal(r.selected.length + r.cropped.length, 3, '排入 + 顺延 = 候选总数');
  // B 最薄弱且逾期最久 → 价值/耗时比最高，应排第一
  assert.equal(r.selected[0].id, 'B', '最该复习的 B 排在第一位');
  assert.ok(r.cropped.every(c => c.id !== 'B'), 'B 已排入不进顺延');
});

test('预算为 0：不排入任何复习，全部顺延', () => {
  const e = freshEngine({ A: { stability: 1, consecutiveWrong: 2, nextReview: past(5), lastReview: past(5) } });
  const r = e.selectReviewWithinBudget(['A'], topicMap, 0);
  assert.equal(r.selected.length, 0, '预算 0 不排入');
  assert.equal(r.cropped.length, 1, '候选进入顺延');
  assert.equal(r.totalCost, 0, '总耗时 0');
});

test('预算极小：仍保底排入最优先的一张', () => {
  const e = freshEngine({ A: { stability: 1, consecutiveWrong: 2, nextReview: past(5), lastReview: past(5) } });
  const r = e.selectReviewWithinBudget(['A'], topicMap, 0.5);
  assert.equal(r.selected.length, 1, '预算不足也保底一张');
});

test('buildTodayPlan：预算充足时全部排入且带耗时字段', () => {
  const e = freshEngine({
    A: { stability: 30, consecutiveWrong: 0, nextReview: past(1), lastReview: past(2) },
    B: { stability: 2, consecutiveWrong: 1, nextReview: past(4), lastReview: past(5) }
  });
  const plan = e.buildTodayPlan({ topicMap, getIncoming: () => [], isMastered: () => false });
  assert.equal(plan.review.length, 2, '到期 2 个');
  assert.equal(plan.reviewScheduled.length, 2, '预算充足全排入');
  assert.equal(plan.reviewCropped.length, 0, '无顺延');
  assert.ok(plan.reviewTotalCostMinutes > 0, '有预计耗时');
  assert.ok(plan.reviewScheduled.every(t => typeof t._cost === 'number' && t._cost > 0), '每张排入卡带 _cost');
  assert.ok(/先复习 2 个/.test(plan.summary), '摘要含排入数量');
  assert.equal(typeof plan.newLearnCostMinutes, 'number', '新学预计耗时为数字');
});

test('buildTodayPlan：复习预算耗尽时裁剪并顺延', () => {
  const e = freshEngine({
    A: { stability: 1, consecutiveWrong: 2, nextReview: past(8), lastReview: past(9) },
    B: { stability: 3, consecutiveWrong: 1, nextReview: past(3), lastReview: past(4) },
    C: { stability: 6, consecutiveWrong: 0, nextReview: past(1), lastReview: past(2) }
  });
  store['cnpt-today'] = JSON.stringify({ reviewSeconds: 36 * 60 }); // 已用 36 分，剩 1.5 分
  const plan = e.buildTodayPlan({ topicMap, getIncoming: () => [], isMastered: () => false });
  assert.equal(plan.review.length, 3, '到期仍是 3 个');
  assert.ok(plan.reviewScheduled.length < 3, '预算不足发生裁剪');
  assert.ok(plan.reviewCropped.length > 0, '存在顺延卡片');
  assert.ok(plan.reviewBudgetCapped === false, '尚未完全封顶');
  assert.ok(plan.summary.indexOf('顺延') !== -1 || plan.summary.indexOf('先复习') !== -1, '摘要说明排期结果');
});

test('buildTodayPlan：已完全封顶时摘要提示顺延', () => {
  const e = freshEngine({ A: { stability: 1, consecutiveWrong: 2, nextReview: past(8), lastReview: past(9) } });
  store['cnpt-today'] = JSON.stringify({ reviewSeconds: 75 * 60 });
  const plan = e.buildTodayPlan({ topicMap, getIncoming: () => [], isMastered: () => false });
  assert.equal(plan.reviewScheduled.length, 0, '封顶后不再排入');
  assert.equal(plan.reviewCropped.length, 1, '全部顺延');
  assert.ok(plan.reviewBudgetCapped === true, '标记已封顶');
  assert.ok(plan.summary.indexOf('顺延到明天') !== -1, '摘要提示顺延');
});

const pass = results.filter(r => r[0] === 'PASS').length;
const fail = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n共 ${results.length} 项 · 通过 ${pass} · 失败 ${fail}`);
if (fail) process.exitCode = 1;
else console.log('✓ 预算感知排期测试全部通过');
