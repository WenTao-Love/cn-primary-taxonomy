#!/usr/bin/env node
/**
 * verify-fsrs-formulas.mjs
 * FSRS 公式口径交叉验证：项目实现 vs open-spaced-repetition/fsrs-rs 官方源码（逐式转写）。
 *
 * 对照来源（均为主分支实读，非二手转述）：
 *   - src/model_v6.rs：power_forgetting_curve_scalar / next_interval_scalar /
 *     stability_after_success_scalar / stability_after_failure_scalar /
 *     stability_short_term_scalar / init_difficulty_scalar / mean_reversion_scalar /
 *     next_difficulty_scalar / next_state_scalar / check_and_fill_parameters_fsrs6
 *   - src/inference_v6.rs：FSRS6_DEFAULT_DECAY=0.1542、FSRS6_DEFAULT_PARAMETERS[21]、
 *     以及官方单元测试向量（next_interval≈121.01551、short_term 边界、曲线取整）
 *   - src/model.rs：init_stability / step / 首评状态初始化语义
 *
 * 验证对象：
 *   1. shared/js/components/fsrs6-scheduler.js（运行时影子内核，浏览器/Node 通用）
 *   2. scripts/evaluate-fsrs-v6.mjs 的 makeFsrs6（离线评估模型，已导出）
 *   3. makeFsrs4 的 FSRS-4 基础公式（DECAY=-0.5、FACTOR=19/81、成功/失败稳定性）
 *
 * 已知口径差异（有意为之的调度器约定，非偏差）：
 *   - 运行时内核把 initDifficulty 截断到 [1,10]（离线模型保持官方无截断语义）；
 *   - 运行时把 intervalDays 整数化并下限 1 天；
 *   - 两者对 status quo 参数都满足官方公式，验证脚本分别对照。
 *
 * 用法：node scripts/verify-fsrs-formulas.mjs [--json]
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

await import('../shared/js/components/fsrs6-scheduler.js');
const S6 = globalThis.CNPT.fsrs6Scheduler;

const {
  makeFsrs4, makeFsrs6, migrate17to21, FSRS6_DEFAULT_W
} = await import('./evaluate-fsrs-v6.mjs');

const args = process.argv.slice(2);
const JSON_ONLY = args.includes('--json');
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  if (!JSON_ONLY) console.log(`${ok ? '✅' : '❌'} ${name}${detail ? '  ' + detail : ''}`);
}

// ---------------- 官方默认参数（inference_v6.rs） ----------------
const FSRS6_DEFAULT_DECAY = 0.1542;
const OFFICIAL_DEFAULTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
  0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
  FSRS6_DEFAULT_DECAY
];
const S_MIN = 0.0001, S_MAX = 36500, D_MIN = 1, D_MAX = 10;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

check('默认参数与官方 inference_v6.rs 一致',
  JSON.stringify(S6.DEFAULT_W) === JSON.stringify(OFFICIAL_DEFAULTS),
  `w20=${S6.DEFAULT_W[20]}`);

// ---------------- 参考实现（逐式转写 model_v6.rs） ----------------
function refPowerForgettingCurve(w, t, s) {
  const ss = Math.max(s, S_MIN);
  const decay = -w[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const tt = Math.max(0, Math.round(t));
  return Math.pow((tt / ss) * factor + 1, decay);
}
function refNextInterval(w, stability, desiredRetention) {
  const s = Math.max(stability, S_MIN);
  const dr = clamp(desiredRetention, 0.0001, 0.9999);
  const decay = -w[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  return clamp(s / factor * (Math.pow(dr, 1 / decay) - 1), 0, S_MAX);
}
function refStabilityAfterSuccess(w, s, r, d, rating) {
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  const v = s * (Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) *
    (Math.exp((1 - r) * w[10]) - 1) * hardPenalty * easyBonus + 1);
  return clamp(v, S_MIN, S_MAX);
}
function refStabilityAfterFailure(w, s, r, d) {
  const newSMin = s / Math.exp(w[17] * w[18]);
  const newS = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]);
  return clamp(Math.min(newS, newSMin), S_MIN, S_MAX);
}
function refStabilityShortTerm(w, s, rating) {
  const sinc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(s, -w[19]);
  const v = s * (rating >= 2 ? Math.max(1, sinc) : sinc);
  return clamp(v, S_MIN, S_MAX);
}
function refInitDifficulty(w, rating) {
  return w[4] - Math.exp(w[5] * (rating - 1)) + 1; // 官方此处不截断
}
function refMeanReversion(w, init, current) {
  return w[7] * init + (1 - w[7]) * current;
}
function refNextDifficulty(w, d, rating, clampInit = false) {
  const init = clampInit ? clamp(refInitDifficulty(w, 4), D_MIN, D_MAX) : refInitDifficulty(w, 4);
  const deltaD = -w[6] * (rating - 3);
  const newD = d + ((10 - d) / 9) * deltaD;
  return clamp(refMeanReversion(w, init, newD), D_MIN, D_MAX);
}
function refNextState(w, state, deltaT, rating) {
  const rt = clamp(Math.round(rating), 1, 4);
  const dt = Math.max(0, Math.round(deltaT));
  const s = clamp(state.stability, S_MIN, S_MAX);
  const d = clamp(state.difficulty, D_MIN, D_MAX);
  const r = refPowerForgettingCurve(w, dt, s);
  let stability;
  if (dt === 0) stability = refStabilityShortTerm(w, s, rt);
  else if (rt === 1) stability = refStabilityAfterFailure(w, s, r, d);
  else stability = refStabilityAfterSuccess(w, s, r, d, rt);
  return { stability, difficulty: refNextDifficulty(w, d, rt) };
}
function refMigrate17to21(p) {
  const out = p.slice();
  out[4] = out[5] * 2 + out[4];
  out[5] = Math.log(out[5] * 3 + 1) / 3;
  out[6] += 0.5;
  out.push(0, 0, 0, 0.5);
  return out;
}

// ---------------- 官方单元测试向量（model_v6.rs #[cfg(test)]） ----------------
{
  const w = OFFICIAL_DEFAULTS;
  const interval = refNextInterval(w, 121.01552, 0.9);
  check('官方单测：next_interval(121.01552, 0.9) ≈ 121.01551', Math.abs(interval - 121.01551) < 1e-4, `实际 ${interval.toFixed(5)}`);
  check('官方单测：short_term(S=1,rating=1) < 1', refStabilityShortTerm(w, 1, 1) < 1);
  check('官方单测：short_term(S=1,rating=2) == 1', refStabilityShortTerm(w, 1, 2) === 1);
  check('官方单测：short_term(S=S_MIN,rating=2) > S_MIN', refStabilityShortTerm(w, S_MIN, 2) > S_MIN);
  const rc = refPowerForgettingCurve(w, 0, 10) === refPowerForgettingCurve(w, 0.49, 10) &&
    refPowerForgettingCurve(w, 1, 10) === refPowerForgettingCurve(w, 0.51, 10);
  check('官方单测：遗忘曲线对 elapsed days 取整', rc);
  const s90 = refNextInterval(w, 12.345, 0.9);
  check('官方单测：R=0.9 时隔等于稳定性（s90 == S）', Math.abs(s90 - 12.345) < 1e-3, `s90=${s90.toFixed(4)}`);
}

// ---------------- 随机交叉对照：运行时内核 vs 参考 ----------------
function makeRand(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const rand = makeRand(20261207);
function randW() {
  // 在官方默认参数附近扰动，覆盖不同 decay / 惩罚 / 奖励组合
  const scale = 0.6 + rand() * 0.9;
  const w = OFFICIAL_DEFAULTS.map((v, i) => (i === 20 ? v * (0.5 + rand()) : v * scale));
  w[8] = Math.max(0.01, w[8]); w[10] = Math.max(0.01, w[10]); w[14] = Math.max(0.01, w[14]);
  w[18] = Math.min(0.9, Math.abs(w[18]));
  w[20] = Math.min(0.9, Math.abs(w[20]));
  return w;
}
function randLogUniform(lo, hi) { return Math.exp(lo + rand() * (hi - lo)); }

{
  let maxR = 0, maxI = 0, maxS = 0, maxD = 0, maxDModel = 0, nCases = 0;
  for (let i = 0; i < 300; i++) {
    const w = randW();
    const sched = S6.createScheduler({ w, desiredRetention: 0.9 });
    const model = makeFsrs6(w);
    for (let k = 0; k < 40; k++) {
      const S = randLogUniform(Math.log(0.05), Math.log(500));
      const D = 1 + rand() * 9;
      const dt = rand() < 0.25 ? 0 : randLogUniform(Math.log(0.1), Math.log(120));
      const rating = 1 + Math.floor(rand() * 4);
      // 1) 遗忘曲线
      const rRef = refPowerForgettingCurve(w, dt, S);
      maxR = Math.max(maxR, Math.abs(sched.retrievability(dt, S) - rRef), Math.abs(model.R(dt, S) - rRef));
      // 2) 间隔（运行时为整数天；离线为小数）
      const iRef = refNextInterval(w, S, 0.9);
      maxI = Math.max(maxI, Math.abs(model.interval(S) - iRef));
      const iRt = sched.intervalDays(S);
      if (Math.abs(iRt - Math.round(iRef)) > 1) maxI = Math.max(maxI, Math.abs(iRt - iRef));
      // 3) 状态推进
      const now = 1_900_000_000_000;
      // dt=0 表示当天复习：lastReview 取当前时刻（不能给 null，否则运行时按新卡处理）
      const card = { stability: S, difficulty: D, lastReview: now - dt * S6.DAY_MS };
      const rt = sched.step(card, rating, now);
      const rs = refNextState(w, { stability: S, difficulty: D }, dt, rating);
      const dc = clamp(D, D_MIN, D_MAX);
      const rsRaw = refNextDifficulty(w, dc, rating, false);
      const rsClamp = refNextDifficulty(w, dc, rating, true);
      maxS = Math.max(maxS, Math.abs(rt.stability - rs.stability));
      maxD = Math.max(maxD, Math.abs(rt.difficulty - rsClamp));
      // 离线模型与“官方无截断”参考逐位一致（截断只发生在运行时的调度约定里）
      maxDModel = Math.max(maxDModel, Math.abs(model.step(S, D, rating, dt, false).D - rsRaw));
      nCases++;
    }
  }
  check('运行时内核 retrievability == 参考实现', maxR < 1e-9, `max|Δ|=${maxR.toExponential(2)}`);
  check('离线模型 R(t,S) == 参考实现', maxR < 1e-9, `（同上合并统计）`);
  check('间隔公式（含整数化）== 参考实现', maxI < 1.0, `max|Δ|=${maxI.toFixed(4)}`);
  check('step 稳定性（运行时有 1e-4 取整）== 参考实现', maxS < 1e-3, `max|Δ|=${maxS.toExponential(2)} / ${nCases} 例`);
  check('step 难度（运行时有 1e-3 取整 + initD 截断约定）== 参考实现', maxD < 5e-4, `max|Δ|=${maxD.toExponential(2)}`);
  check('step 难度（离线模型）== 官方无截断参考', maxDModel < 1e-9, `max|Δ|=${maxDModel.toExponential(2)}`);
}

// ---------------- 17→21 迁移 ----------------
{
  const w17 = [0.4872, 1.4003, 3.7, 13.8, 5.16, 1.23, 0.897, 0.031, 1.647, 0.1367,
    1.046, 1.986, 0.12, 0.299, 2.293, 0.2318, 0.2935];
  const a = migrate17to21(w17);
  const b = refMigrate17to21(w17);
  const c = S6.migrate17to21(w17);
  const same = (x, y) => x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 1e-12);
  check('17→21 迁移（离线脚本）== 官方规则', same(a, b));
  check('17→21 迁移（运行时内核）== 官方规则', same(c, b));
}

// ---------------- FSRS-4 基础公式（fsrs-rs FSRS-4 口径） ----------------
{
  // FSRS-4：DECAY=-0.5，FACTOR=19/81；R=(1+FACTOR·t/S)^DECAY；I=S/FACTOR·(0.9^(1/DECAY)-1)
  const w = [0.4872, 1.4003, 3.7, 13.8, 5.16, 1.23, 0.897, 0.031, 1.647, 0.1367,
    1.046, 1.986, 0.12, 0.299, 2.293, 0.2318, 0.2935];
  const m4 = makeFsrs4(w);
  const FACTOR = 19 / 81, DECAY = -0.5;
  let maxErr = 0;
  for (const S of [0.1, 1, 5, 30, 200]) {
    for (const t of [0.5, 1, 3, 7, 30, 90]) {
      const expect = Math.pow(1 + FACTOR * t / S, DECAY);
      maxErr = Math.max(maxErr, Math.abs(m4.R(t, S) - expect));
    }
    const expectI = Math.max(1, Math.round(S / FACTOR * (Math.pow(0.9, 1 / DECAY) - 1)));
    maxErr = Math.max(maxErr, Math.abs(m4.interval(S) - expectI));
  }
  check('FSRS-4 遗忘曲线/间隔符合 DECAY=-0.5, FACTOR=19/81', maxErr < 1e-6, `max|Δ|=${maxErr.toExponential(2)}`);
  // FSRS-4 成功稳定性：S' = S·(1 + exp(w8)·(11-D)·S^(-w9)·(exp((1-R)·w10)-1)·hardPenalty·easyBonus)
  const S = 5, D = 5, dt = 1;
  const r = m4.R(dt, S);
  const expectSucc = S * (1 + Math.exp(w[8]) * (11 - D) * Math.pow(S, -w[9]) * (Math.exp((1 - r) * w[10]) - 1));
  const got = makeFsrs4(w).step(S, D, 3, dt, false).S;
  check('FSRS-4 成功稳定性公式（无 hard/easy 加成）', Math.abs(got - expectSucc) < 1e-9, `Δ=${Math.abs(got - expectSucc).toExponential(2)}`);
}

if (JSON_ONLY) console.log(JSON.stringify({ ok: failures === 0, failed: failures }));
else console.log(`\n结果：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
process.exit(failures === 0 ? 0 : 1);
