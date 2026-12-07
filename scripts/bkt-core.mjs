/**
 * bkt-core.mjs
 * 贝叶斯知识追踪（BKT）四参数基础模型：前向-后向、在线后验、EM 参数学习。
 *
 * 口径对齐 CAHLR/pyBKT（MIT，https://github.com/CAHLR/pyBKT）：
 *   - 时间对齐：L_0 ~ prior；o_t ~ Emit(L_t)；L_{t+1} ~ Trans(L_t)。
 *     即首次观测由先验状态直接发射，两次观测之间恰好一次「学会」转移
 *     （pyBKT pyBKT/fit/EM_fit.py: alpha[:,0] = initial_distn * likelihoods[:,0]）。
 *   - E 步软计数（pyBKT/fit/EM_fit.py inner()）：
 *       trans_softcounts[j][i] += xi_t(i->j)，再按行归一 ⇒ learns = P(0->1)
 *       emission_softcounts[state][obs] += gamma_t(state)，再按行归一
 *       ⇒ guesses = P(obs=1|L=0)，slips = P(obs=0|L=1)
 *       init_softcounts += gamma_0
 *   - M 步（pyBKT/fit/M_step.py）：按「状态占用期望」而非「观测条数」做分母。
 *   - 在线预测（pyBKT/fit/predict_onestep.py）：P(L_{t+1}) = A · P(L_t | o_0..o_t)，
 *     本模块的 bktPosterior 返回 P(L_{T-1} | 全部观测)（= alpha[T-1] 归一化），
 *     与 predict_onestep 的 filtered message 口径一致（不含末尾多算的一次转移）。
 *
 * 与 pyBKT 的已知差异（有意保留，属实现层选择）：
 *   - pyBKT 还有 forgets / multilearn / multigs 等变体与 fixed 参数机制，
 *     本模块只实现基础四参数变体（等价于 pyBKT forgets=False、无 multigs）。
 *   - pyBKT 不做截断（靠 fixed/初值控制退化）；本模块为离线基准的数值稳定做了
 *     轻微截断（见 BOUNDS），真实场景参数远离边界时无影响。
 *
 * 数值实现：前向消息按步归一化（每步 c_t = Σ_l alpha_unnorm[t][l]），
 * 总似然 P(o) = Π_t c_t，对数似然为 Σ log c_t。这样长度 ≥ 数百的序列不会
 * 下溢（未归一化实现会在 ~500 步后把 scale 压到 1e-150 以下，且 `scale + eps`
 * 会直接掩盖真实似然，使 EM 目标函数变成常数而假收敛——该缺陷已于 2026-12-07 修复）。
 */
export const BKT_BOUNDS = {
  pInit: [0.001, 0.999],
  pLearn: [0.001, 0.999],
  pGuess: [0.001, 0.999],
  pSlip: [0.001, 0.999]
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** 发射概率 P(o | L=l) */
export function bktEmit(l, o, p) {
  return l === 1 ? (o ? 1 - p.pSlip : p.pSlip) : (o ? p.pGuess : 1 - p.pGuess);
}

/** 转移概率 P(L_{t+1}=to | L_t=from)，无 forget */
export function bktTrans(from, to, p) {
  return from === 1
    ? (to === 1 ? 1 - p.pLearn : p.pLearn)
    : (to === 1 ? p.pLearn : 1 - p.pLearn);
}

/**
 * 前向-后向消息（按步归一化版）。
 * @param {number[]} seq 0/1 观测序列
 * @param {{pInit:number,pLearn:number,pGuess:number,pSlip:number}} p
 * @returns {{alpha:number[][], beta:number[][], scale:number, scales:number[]}}
 *   alpha[t][l] = P(o_0..o_t, L_t=l) / Π_{i≤t} c_i （归一化滤波消息）
 *   beta[t][l]  = P(o_{t+1..T-1} | L_t=l) / Π_{i>t} c_i （归一化后向消息）
 *   scales[t]   = 第 t 步归一化常数 c_t；scale = Σ_t log c_t = log P(o)
 *   由此：gamma_t(l) = alpha·beta（已归一）；xi_t(a->b) = alpha[t-1][a]·A·emit·beta[t][b] / c_t
 */
export function bktForwardBackward(seq, p) {
  const T = seq.length;
  if (!T) return { alpha: [], beta: [], scale: 0, scales: [] };
  const alpha = Array.from({ length: T }, () => [0, 0]);
  const scales = new Array(T);
  for (let l = 0; l < 2; l++) {
    alpha[0][l] = (l === 1 ? p.pInit : 1 - p.pInit) * bktEmit(l, seq[0], p);
  }
  let c = alpha[0][0] + alpha[0][1];
  if (!(c > 0)) c = 1e-12;
  alpha[0][0] /= c; alpha[0][1] /= c; scales[0] = c;
  for (let t = 1; t < T; t++) {
    const row = [0, 0];
    for (let l = 0; l < 2; l++) {
      let s = 0;
      for (let pl = 0; pl < 2; pl++) s += alpha[t - 1][pl] * bktTrans(pl, l, p);
      row[l] = s * bktEmit(l, seq[t], p);
    }
    c = row[0] + row[1];
    if (!(c > 0)) c = 1e-12;
    row[0] /= c; row[1] /= c; scales[t] = c;
    alpha[t][0] = row[0]; alpha[t][1] = row[1];
  }
  const beta = Array.from({ length: T }, () => [0, 0]);
  beta[T - 1][0] = beta[T - 1][1] = 1;
  for (let t = T - 2; t >= 0; t--) {
    for (let l = 0; l < 2; l++) {
      let s = 0;
      for (let nl = 0; nl < 2; nl++) {
        s += bktTrans(l, nl, p) * bktEmit(nl, seq[t + 1], p) * beta[t + 1][nl];
      }
      beta[t][l] = s / scales[t + 1];
    }
  }
  let scale = 0;
  for (const ct of scales) scale += Math.log(ct);
  return { alpha, beta, scale, scales };
}

/** gamma_t(l) = P(L_t=l | 全部观测)；无有效质量时返回 null */
export function bktGamma(t, l, fb) {
  const { alpha, beta } = fb;
  if (!alpha[t]) return null;
  const g0 = alpha[t][0] * beta[t][0];
  const g1 = alpha[t][1] * beta[t][1];
  const z = g0 + g1;
  if (!(z > 0)) return null;
  return l === 0 ? g0 / z : g1 / z;
}

/** 序列末端的掌握后验 P(L_{T-1}=1 | o_0..o_{T-1}) */
export function bktPosterior(seq, p) {
  const fb = bktForwardBackward(seq, p);
  if (!fb.alpha.length) return p.pInit;
  const g = bktGamma(fb.alpha.length - 1, 1, fb);
  return g == null ? p.pInit : clamp(g, 0, 1);
}

/**
 * EM 参数学习（标准 Corbett–Anderson / pyBKT 口径）。
 * @param {number[][]} sequences 每条知识点的 0/1 作答序列
 * @param {number} [iters=100]
 * @param {number} [tol=1e-6] 对数似然收敛阈值（绝对差）
 * @returns {{pInit,pLearn,pGuess,pSlip,iterations,logLikelihood}}
 */
export function fitBKT(sequences, iters = 100, tol = 1e-6) {
  let p = { pInit: 0.3, pLearn: 0.1, pGuess: 0.2, pSlip: 0.1 };
  const eps = 1e-12;
  let prevLL = null;
  let ll = 0;
  let it = 0;
  for (; it < iters; it++) {
    let sInit = 0, nSeq = 0;
    let xi01 = 0, occPrev0 = 0;                    // learns 的分子/分母
    let c0_o1 = 0, occ0 = 0, c1_o0 = 0, occ1 = 0;  // emissions
    ll = 0;
    for (const seq of sequences) {
      if (!seq.length) continue;
      const fb = bktForwardBackward(seq, p);
      ll += fb.scale;
      sInit += bktGamma(0, 1, fb);
      nSeq += 1;
      for (let t = 0; t < seq.length; t++) {
        const g1 = bktGamma(t, 1, fb);
        const gz = bktGamma(t, 0, fb);
        occ0 += gz; occ1 += g1;
        if (seq[t]) c0_o1 += gz; else c1_o0 += g1;
        if (t >= 1) {
          // xi_t(0->1) = alpha_hat[t-1][0]·A(0->1)·emit(o_t,1)·beta[t][1] / c_t
          const xi = fb.alpha[t - 1][0] * p.pLearn * bktEmit(1, seq[t], p) * fb.beta[t][1] / fb.scales[t];
          xi01 += xi;
          occPrev0 += bktGamma(t - 1, 0, fb);
        }
      }
    }
    const B = BKT_BOUNDS;
    const next = {
      pInit: clamp(nSeq ? sInit / nSeq : p.pInit, B.pInit[0], B.pInit[1]),
      pLearn: clamp(occPrev0 > eps ? xi01 / occPrev0 : p.pLearn, B.pLearn[0], B.pLearn[1]),
      pGuess: clamp(occ0 > eps ? c0_o1 / occ0 : p.pGuess, B.pGuess[0], B.pGuess[1]),
      pSlip: clamp(occ1 > eps ? c1_o0 / occ1 : p.pSlip, B.pSlip[0], B.pSlip[1])
    };
    const delta = Math.abs(next.pInit - p.pInit) + Math.abs(next.pLearn - p.pLearn) +
      Math.abs(next.pGuess - p.pGuess) + Math.abs(next.pSlip - p.pSlip);
    p = next;
    if (prevLL != null && Math.abs(ll - prevLL) <= tol) { it++; break; }
    prevLL = ll;
  }
  return { ...p, iterations: it, logLikelihood: ll };
}

/** 便于报告阅读：只取四个参数 */
export function bktParamsOnly(fitted) {
  return { pInit: fitted.pInit, pLearn: fitted.pLearn, pGuess: fitted.pGuess, pSlip: fitted.pSlip };
}
