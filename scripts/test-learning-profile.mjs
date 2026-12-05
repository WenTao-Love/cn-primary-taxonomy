#!/usr/bin/env node
/**
 * test-learning-profile.mjs
 * 学习画像聚合组件回归测试
 *
 * 运行：node scripts/test-learning-profile.mjs
 * 覆盖：掌握分布、缺陷画像累计、薄弱点、复习指标注入、投入度、建议生成、HTML 渲染。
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
  STORAGE_KEYS: { student: { mastery: 'cnpt-student-mastery' } }
};
globalThis.CNPT.utils = {
  localDateKey: () => '2026-12-05',
  escapeHtml: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
};
globalThis.CNPT.storage = {
  create() {
    return {
      getMastery: () => JSON.parse(store['cnpt-student-mastery'] || '{}'),
      getStars: () => parseInt(store['cnpt-student-stars'] || '0', 10),
      getConsecutiveDays: () => parseInt(store['cnpt-student-days'] || '0', 10),
      getTodaySeconds: () => JSON.parse(store['cnpt-today'] || '{}')
    };
  }
};

await import('../shared/js/components/learning-profile.js');
const lp = globalThis.CNPT.components.learningProfile;

const results = [];
function test(name, fn) {
  try { fn(); results.push(['PASS', name]); console.log('  ✓', name); }
  catch (e) { results.push(['FAIL', `${name}: ${e.message}`]); console.error('  ✗', name, '\n   ', e.message); }
}

console.log('\n学习画像测试\n');

const topicMap = new Map([
  ['A', { id: 'A', name: '用字母表示数', subject: '数学', grade: 7 }],
  ['B', { id: 'B', name: '一元一次方程', subject: '数学', grade: 7 }],
  ['C', { id: 'C', name: '问候词汇识记', subject: '英语', grade: 3 }]
]);

const history = [
  {
    date: '2026-12-01', target: { name: '二次函数' },
    statistics: { weakCount: 2, unstableCount: 1, untestedCount: 3, hintCount: 1, selfCheckCount: 2 },
    defectSummary: [{ defectType: 'skill', count: 2 }, { defectType: 'concept', count: 1 }],
    rootCauses: [
      { topicId: 'B', name: '一元一次方程', subject: '数学', grade: 7, defectType: 'skill', defectLabel: '技能熟练', crossGrade: true }
    ]
  },
  {
    date: '2026-12-04', target: { name: '时态' },
    statistics: { weakCount: 1, unstableCount: 0, untestedCount: 1, hintCount: 0, selfCheckCount: 1 },
    defectSummary: [{ defectType: 'language', count: 1 }, { defectType: 'skill', count: 1 }],
    rootCauses: [
      { topicId: 'C', name: '问候词汇识记', subject: '英语', grade: 3, defectType: 'memory', defectLabel: '记忆背诵', crossGrade: false }
    ]
  }
];

test('空数据也能构建画像且不抛异常', () => {
  const p = lp.build('student', { storage: null, topicMap, rcdHistory: [], fsrs: null });
  assert.equal(p.overview.mastered, 0);
  assert.ok(Array.isArray(p.suggestions) && p.suggestions.length >= 1, '无数据时给出引导建议');
});

test('掌握分布与覆盖率统计正确', () => {
  store['cnpt-student-mastery'] = JSON.stringify({ A: 'mastered', B: 'learning' });
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: null });
  assert.equal(p.overview.mastered, 1, '已掌握 1');
  assert.equal(p.overview.learning, 1, '学习中 1');
  assert.equal(p.overview.totalTopics, 3, '总知识点 3');
  assert.equal(p.overview.coverage, 67, '覆盖率 67%');
  delete store['cnpt-student-mastery'];
});

test('薄弱/不稳/未测取自最近一次报告，薄弱点 Top N 带跨学段标注', () => {
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: null });
  assert.equal(p.overview.weak, 1, '最近报告薄弱 1');
  assert.equal(p.overview.unstable, 0, '最近报告不稳 0');
  assert.equal(p.topWeak[0].id, 'C', '取最近报告的根因');
  assert.equal(p.topWeak[0].defectLabel, '记忆背诵', '薄弱点带缺陷标签');
});

test('缺陷画像按累计次数排序', () => {
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: null });
  assert.equal(p.defectProfile[0].defectType, 'skill', 'skill 累计 3 次排第一');
  assert.equal(p.defectProfile[0].count, 3, '累计计数跨报告合并');
  assert.ok(p.defectProfile.some(d => d.defectType === 'language'), '含语言类缺陷');
});

test('最近诊断列表带提示/自查计数', () => {
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: null });
  assert.equal(p.recentReports.length, 2, '保留最近记录');
  assert.equal(p.recentReports[0].date, '2026-12-04', '新的在前');
  assert.equal(p.recentReports[0].selfCheckCount, 1, '自查计数进入画像');
});

test('FSRS 指标注入（首做正确率 / 校准 / 复发）', () => {
  const fakeFsrs = {
    getFirstAttemptAccuracy: () => ({ rate: 80, correct: 4, topics: 5 }),
    getIndependentAccuracy: () => ({ rate: 75, count: 4, correct: 3 }),
    getCalibrationBias: () => ({ avgConfidence: 80, actualAccuracy: 60, bias: 20 }),
    getRecurrenceRate: () => ({ recurrentTopics: 2, totalTopics: 5, rate: 40 }),
    getOverview: () => ({ total: 5, due: 2 })
  };
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: fakeFsrs });
  assert.equal(p.review.firstAttempt.rate, 80);
  assert.equal(p.review.calibration.bias, 20);
  assert.ok(p.suggestions.some(s => s.indexOf('信心偏高') !== -1), '高估自己时给出验算建议');
  assert.ok(p.suggestions.some(s => s.indexOf('重复出错') !== -1), '复发率高时给出重做错题建议');
});

test('投入度：连续天数 / 今日分钟 / 星星', () => {
  store['cnpt-student-stars'] = '12';
  store['cnpt-student-days'] = '4';
  store['cnpt-today'] = JSON.stringify({ reviewSeconds: 600, newSeconds: 300 });
  const p = lp.build('student', { topicMap, rcdHistory: [], fsrs: null });
  assert.equal(p.engagement.stars, 12);
  assert.equal(p.engagement.consecutiveDays, 4);
  assert.equal(Math.round(p.engagement.todaySeconds / 60), 15);
  assert.ok(p.suggestions.some(s => s.indexOf('连续学习 4 天') !== -1), '连续打卡被鼓励');
  delete store['cnpt-student-stars']; delete store['cnpt-student-days']; delete store['cnpt-today'];
});

test('renderHTML 输出关键区块且转义安全', () => {
  store['cnpt-student-mastery'] = JSON.stringify({ A: 'mastered' });
  const p = lp.build('student', { topicMap, rcdHistory: history, fsrs: null });
  p.suggestions.push('<script>alert(1)</script>');
  const html = lp.renderHTML(p);
  assert.ok(html.indexOf('lp-stats') !== -1 && html.indexOf('缺陷画像') !== -1, '包含统计与缺陷区块');
  assert.ok(html.indexOf('&lt;script&gt;') !== -1, '建议文本被 HTML 转义');
  delete store['cnpt-student-mastery'];
});

const pass = results.filter(r => r[0] === 'PASS').length;
const fail = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n共 ${results.length} 项 · 通过 ${pass} · 失败 ${fail}`);
if (fail) process.exitCode = 1;
else console.log('✓ 学习画像测试全部通过');
