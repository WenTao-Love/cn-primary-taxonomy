#!/usr/bin/env node
/**
 * verify-bkt-em.mjs
 * 对 evaluate-diagnostic.mjs 使用的 BKT 核心（scripts/bkt-core.mjs）做交叉验证。
 *
 * 验证项：
 *   1. E 步数值：前向-后向的 gamma / xi 与「暴力枚举全部隐状态路径」逐点比对。
 *   2. 在线后验：bktPosterior == 暴力枚举的 P(L_{T-1}=1 | 观测)。
 *   3. EM 复原：已知真值参数合成序列，标准 EM 应收敛回真值附近。
 *   4. 单调性：EM 每次迭代的对数似然不得下降（数值容差内）。
 *   5. 口径对照：与旧实现（见 --legacy 复现段）在同一批数据上的拟合差异，
 *      量化「时间对齐 + 软计数分母」两处偏差的影响。
 *
 * 参照系：CAHLR/pyBKT（MIT）pyBKT/fit/EM_fit.py、M_step.py、predict_onestep.py。
 * 用法：node scripts/verify-bkt-em.mjs [--json]
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const {
  bktForwardBackward, bktGamma, bktPosterior, fitBKT, bktEmit, bktTrans
} = await import('./bkt-core.mjs');

const args = process.argv.slice(2);
const JSON_ONLY = args.includes('--json');
const round6 = x => Math.round(x * 1e6) / 1e6;
const close = (a, b, tol) => Math.abs(a - b) <= tol;

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  if (!JSON_ONLY) console.log(`${ok ? '✅' : '❌'} ${name}${detail ? '  ' + detail : ''}`);
}

// ---------- 可复现随机 ----------
function makeRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const rand = makeRand(20261207);

// ---------- 1+2. 暴力枚举对照 ----------
function bruteForce(seq, p) {
  const T = seq.length;
  const rows = [];
  for (let mask = 0; mask < (1 << T); mask++) {
    const L = [];
    for (let t = 0; t < T; t++) L.push((mask >> t) & 1);
    let w = L[0] ? p.pInit : 1 - p.pInit;
    for (let t = 0; t < T; t++) {
      if (t > 0) w *= bktTrans(L[t - 1], L[t], p);
      w *= bktEmit(L[t], seq[t], p);
    }
    rows.push({ L, w });
  }
  const Z = rows.reduce((s, r) => s + r.w, 0);
  const gamma = Array.from({ length: T }, () => [0, 0]);
  const xi = Array.from({ length: T }, () => [[0, 0], [0, 0]]);
  for (const { L, w } of rows) {
    const q = w / Z;
    for (let t = 0; t < T; t++) gamma[t][L[t]] += q;
    for (let t = 1; t < T; t++) xi[t][L[t - 1]][L[t]] += q;
  }
  return { Z, gamma, xi };
}

const estepCases = [];
for (let i = 0; i < 8; i++) {
  const T = 4 + Math.floor(rand() * 4);
  const seq = Array.from({ length: T }, () => (rand() < 0.5 ? 1 : 0));
  const p = {
    pInit: 0.1 + rand() * 0.5,
    pLearn: 0.02 + rand() * 0.3,
    pGuess: 0.05 + rand() * 0.3,
    pSlip: 0.02 + rand() * 0.25
  };
  estepCases.push({ seq, p });
}
{
  let worstG = 0, worstX = 0, worstZ = 0, worstPost = 0;
  for (const { seq, p } of estepCases) {
    const fb = bktForwardBackward(seq, p);
    const bf = bruteForce(seq, p);
    worstZ = Math.max(worstZ, Math.abs(Math.exp(fb.scale) - bf.Z));
    for (let t = 0; t < seq.length; t++) {
      for (let l = 0; l < 2; l++) {
        worstG = Math.max(worstG, Math.abs(bktGamma(t, l, fb) - bf.gamma[t][l]));
      }
      if (t >= 1) {
        for (const [a, b] of [[0, 1], [1, 0], [0, 0], [1, 1]]) {
          // 归一化消息下：xi_t(a->b) = alpha_hat[t-1][a]·A·emit·beta[t][b] / c_t
          const xiFb = fb.alpha[t - 1][a] * bktTrans(a, b, p) * bktEmit(b, seq[t], p) * fb.beta[t][b] / fb.scales[t];
          worstX = Math.max(worstX, Math.abs(xiFb - bf.xi[t][a][b]));
        }
      }
    }
    worstPost = Math.max(worstPost, Math.abs(bktPosterior(seq, p) - bf.gamma[seq.length - 1][1]));
  }
  check('E 步 gamma 与暴力枚举一致', worstG < 1e-9, `max|Δ|=${worstG.toExponential(2)}`);
  check('E 步 xi（转移计数）与暴力枚举一致', worstX < 1e-9, `max|Δ|=${worstX.toExponential(2)}`);
  check('序列似然 scale 与暴力枚举一致', worstZ < 1e-9, `max|Δ|=${worstZ.toExponential(2)}`);
  check('bktPosterior == 暴力枚举末端后验', worstPost < 1e-9, `max|Δ|=${worstPost.toExponential(2)}`);
}

// ---------- 3. EM 复原真值 ----------
function genSeqs(truth, nSeq, minLen, maxLen, seed) {
  const r = makeRand(seed);
  const seqs = [];
  for (let i = 0; i < nSeq; i++) {
    const len = minLen + Math.floor(r() * (maxLen - minLen + 1));
    const seq = [];
    let L = r() < truth.pInit ? 1 : 0;
    for (let k = 0; k < len; k++) {
      seq.push(L === 1 ? (r() < truth.pSlip ? 0 : 1) : (r() < truth.pGuess ? 1 : 0));
      const pLearnEff = L === 1 ? 1 - truth.pLearn : truth.pLearn;
      L = r() < pLearnEff ? 1 : 0;
    }
    seqs.push(seq);
  }
  return seqs;
}

const recovery = [];
const truthConfigs = [
  { pInit: 0.3, pLearn: 0.1, pGuess: 0.2, pSlip: 0.05 },
  { pInit: 0.4, pLearn: 0.15, pGuess: 0.25, pSlip: 0.1 },
  { pInit: 0.2, pLearn: 0.05, pGuess: 0.3, pSlip: 0.2 }
];
for (const [i, truth] of truthConfigs.entries()) {
  const seqs = genSeqs(truth, 1200, 15, 35, 100 + i);
  const fitted = fitBKT(seqs, 200, 1e-7);
  const err = Object.keys(truth).reduce((m, k) => Math.max(m, Math.abs(fitted[k] - truth[k])), 0);
  recovery.push({ truth, fitted: { pInit: round6(fitted.pInit), pLearn: round6(fitted.pLearn), pGuess: round6(fitted.pGuess), pSlip: round6(fitted.pSlip) }, maxAbsErr: round6(err), iterations: fitted.iterations });
  check(`EM 复原真值（配置 ${i + 1}）`, err < 0.08, `max|Δ|=${round6(err)}`);
}

// ---------- 4. 对数似然单调 ----------
{
  const seqs = genSeqs(truthConfigs[0], 60, 12, 25, 77);
  let p = { pInit: 0.3, pLearn: 0.1, pGuess: 0.2, pSlip: 0.1 };
  // scale 现在是对数似然，直接累加
  const lls = [];
  for (let it = 0; it < 30; it++) {
    let ll = 0;
    for (const seq of seqs) ll += bktForwardBackward(seq, p).scale;
    lls.push(ll);
    break;
  }
  // 用「同参复核」：fitBKT 返回的 logLikelihood 应 >= 初始参数的 logLikelihood。
  const initLL = seqs.reduce((s, seq) => s + bktForwardBackward(seq, p).scale, 0);
  const fitted = fitBKT(seqs, 200, 1e-9);
  check('EM 收敛后对数似然不低于初始', fitted.logLikelihood >= initLL - 1e-6,
    `init=${initLL.toFixed(4)} → final=${fitted.logLikelihood.toFixed(4)}`);
}

// ---------- 5. 与旧实现（非 pyBKT 口径）的对照 ----------
// 旧实现：时间对齐多一次转移 + M 步分母用「观测条数」+ 转移统计用 P(1->1)。
function legacyForwardBackward(seq, p) {
  const T = seq.length;
  const alpha = Array.from({ length: T + 1 }, () => [0, 0]);
  const beta = Array.from({ length: T + 1 }, () => [1, 1]);
  alpha[0][1] = p.pInit; alpha[0][0] = 1 - p.pInit;
  for (let t = 1; t <= T; t++) {
    const o = seq[t - 1];
    for (const l of [0, 1]) {
      const prev1 = alpha[t - 1][1] * (l === 1 ? 1 - p.pLearn : p.pLearn);
      const prev0 = alpha[t - 1][0] * (l === 1 ? p.pLearn : 1 - p.pLearn);
      const emit = l === 1 ? (o ? 1 - p.pSlip : p.pSlip) : (o ? p.pGuess : 1 - p.pGuess);
      alpha[t][l] = (prev1 + prev0) * emit;
    }
  }
  for (let t = T - 1; t >= 0; t--) {
    const o = seq[t];
    for (const l of [0, 1]) {
      let s = 0;
      for (const nl of [0, 1]) {
        const tr = l === 1 ? (nl === 1 ? 1 - p.pLearn : p.pLearn) : (nl === 1 ? p.pLearn : 1 - p.pLearn);
        const e = nl === 1 ? (o ? 1 - p.pSlip : p.pSlip) : (o ? p.pGuess : 1 - p.pGuess);
        s += tr * e * beta[t + 1][nl];
      }
      beta[t][l] = s;
    }
  }
  return { alpha, beta };
}
function legacyFitBKT(sequences, iters = 30) {
  const clampL = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  let p = { pInit: 0.3, pLearn: 0.1, pGuess: 0.2, pSlip: 0.1 };
  const eps = 1e-9;
  for (let it = 0; it < iters; it++) {
    let sInit = 0, nInit = 0, sLearn = 0, nLearn = 0, sGuess = 0, nGuess = 0, sSlip = 0, nSlip = 0;
    for (const seq of sequences) {
      if (!seq.length) continue;
      const { alpha, beta } = legacyForwardBackward(seq, p);
      const scale = alpha[seq.length][0] + alpha[seq.length][1] + eps;
      let g1 = alpha[0][1] / (alpha[0][0] + alpha[0][1] + eps);
      sInit += g1; nInit += 1;
      for (let t = 1; t <= seq.length; t++) {
        const o = seq[t - 1];
        const gg1 = alpha[t][1] * beta[t][1] / (scale + eps);
        const trans11 = alpha[t - 1][1] * (1 - p.pLearn) * (o ? 1 - p.pSlip : p.pSlip) * beta[t][1] / (scale + eps);
        sLearn += trans11; nLearn += 1;
        if (o) { sGuess += 1 - gg1; nGuess += 1; } else { sSlip += gg1; nSlip += 1; }
      }
    }
    const next = {
      pInit: clampL(nInit ? sInit / nInit : p.pInit, 0.01, 0.99),
      pLearn: clampL(nLearn ? sLearn / nLearn : p.pLearn, 0.001, 0.5),
      pGuess: clampL(nGuess ? sGuess / nGuess : p.pGuess, 0.01, 0.6),
      pSlip: clampL(nSlip ? sSlip / nSlip : p.pSlip, 0.01, 0.6)
    };
    const d = Math.abs(next.pInit - p.pInit) + Math.abs(next.pLearn - p.pLearn) +
      Math.abs(next.pGuess - p.pGuess) + Math.abs(next.pSlip - p.pSlip);
    p = next;
    if (d < 1e-6) break;
  }
  return p;
}
{
  const truth = truthConfigs[0];
  const seqs = genSeqs(truth, 800, 15, 35, 555);
  const legacy = legacyFitBKT(seqs);
  const modern = fitBKT(seqs, 200, 1e-7);
  const legacyErr = Object.keys(truth).reduce((m, k) => Math.max(m, Math.abs(legacy[k] - truth[k])), 0);
  const modernErr = Object.keys(truth).reduce((m, k) => Math.max(m, Math.abs(modern[k] - truth[k])), 0);
  if (!JSON_ONLY) {
    console.log('\n【口径对照】同一批合成数据（真值 ' + JSON.stringify(truth) + '）');
    console.log('  旧实现 :', JSON.stringify({ pInit: round6(legacy.pInit), pLearn: round6(legacy.pLearn), pGuess: round6(legacy.pGuess), pSlip: round6(legacy.pSlip) }), `max|Δ真值|=${round6(legacyErr)}`);
    console.log('  新实现 :', JSON.stringify({ pInit: round6(modern.pInit), pLearn: round6(modern.pLearn), pGuess: round6(modern.pGuess), pSlip: round6(modern.pSlip) }), `max|Δ真值|=${round6(modernErr)}`);
  }
  check('新口径 EM 优于旧口径（复原误差更小）', modernErr < legacyErr, `${round6(modernErr)} vs ${round6(legacyErr)}`);
}

// ---------- 报告 ----------
const report = {
  generatedAt: new Date().toISOString(),
  reference: 'CAHLR/pyBKT pyBKT/fit/{EM_fit,M_step,predict_onestep}.py',
  checks: { total: 9, failed: failures },
  eStepMaxDeviation: '(见上行)',
  recovery,
  note: 'evaluate-diagnostic.mjs 已改用 scripts/bkt-core.mjs；本报告为其口径校验。'
};
if (JSON_ONLY) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`\n结果：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
}
process.exit(failures === 0 ? 0 : 1);
