/*!
 * CN-Primary-Taxonomy · 共享组件：学习画像（学生端）
 *
 * 借鉴来源：
 *   - 《AI 自学数学账本》：首做正确率 / 独立答对率 / 信心校准 / 同类错误复发率
 *   - 探数蚁：多维错题归档 → 缺陷画像聚合
 *   - fsrs-rs：把复习统计纳入画像，而不只看掌握数量
 *
 * 纯聚合、只读 localStorage，不上传任何服务器。
 */
(function() {
  'use strict';

  const DEFECT_LABELS = {
    memory: '记忆背诵', language: '语言规则', concept: '概念理解',
    skill: '技能熟练', meta: '元认知', representation: '表征转换', other: '其他'
  };

  function safeJSON(raw, fallback) {
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  /**
   * 构建学习画像
   * @param {string} role
   * @param {object} [opts]
   * @param {object} [opts.storage] - CNPT.storage.create(role)
   * @param {Map} [opts.topicMap]     - 知识点索引
   * @param {Array} [opts.rcdHistory] - 根因诊断历史（不传则自行读取）
   * @param {object} [opts.fsrs]      - FSRS 引擎实例（不传则尝试创建）
   */
  function build(role, opts) {
    opts = opts || {};
    const storage = opts.storage || (window.CNPT && window.CNPT.storage ? window.CNPT.storage.create(role) : null);
    const topicMap = opts.topicMap || (window.CNPT && window.CNPT.indices ? window.CNPT.indices.getTopicMap() : new Map());
    const rcdKey = `cnpt-${role}-rcd-history`;
    const history = Array.isArray(opts.rcdHistory)
      ? opts.rcdHistory
      : safeJSON((typeof localStorage !== 'undefined' && localStorage.getItem(rcdKey)) || '[]', []);

    let fsrs = opts.fsrs || null;
    if (!fsrs && window.CNPT && window.CNPT.fsrs && window.CNPT.fsrs.create) {
      try { fsrs = window.CNPT.fsrs.create(role); } catch (e) { fsrs = null; }
    }

    // ---- 1) 掌握分布 ----
    const mastery = storage && storage.getMastery ? storage.getMastery() : {};
    let mastered = 0, learning = 0;
    for (const id in mastery) {
      if (mastery[id] === 'mastered') mastered++;
      else if (mastery[id]) learning++;
    }

    const latest = history.length ? history[history.length - 1] : null;
    let weak = 0, unstable = 0, untested = 0;
    if (latest && latest.statistics) {
      weak = latest.statistics.weakCount || 0;
      unstable = latest.statistics.unstableCount || 0;
      untested = latest.statistics.untestedCount || 0;
    }

    const totalTopics = topicMap.size || 0;
    const coverage = totalTopics ? Math.round(((mastered + learning) / totalTopics) * 100) : 0;

    // 按学科汇总掌握
    const bySubject = {};
    for (const [id, t] of topicMap) {
      const s = t.subject || '其他';
      bySubject[s] = bySubject[s] || { subject: s, mastered: 0, learning: 0, total: 0 };
      bySubject[s].total++;
      const st = mastery[id];
      if (st === 'mastered') bySubject[s].mastered++;
      else if (st) bySubject[s].learning++;
    }

    // ---- 2) 缺陷画像与趋势 ----
    const defectTotals = {};
    for (const rep of history) {
      const summary = (rep.defectSummary || []);
      for (const d of summary) {
        defectTotals[d.defectType] = (defectTotals[d.defectType] || 0) + (d.count || 1);
      }
    }
    const defectProfile = Object.keys(defectTotals).map(type => ({
      defectType: type,
      defectLabel: (latest && latest.defectTypeLabels && latest.defectTypeLabels[type]) || DEFECT_LABELS[type] || type,
      count: defectTotals[type]
    })).sort((a, b) => b.count - a.count);

    const recentReports = history.slice(-5).reverse().map(rep => ({
      date: rep.date || rep.finishedAt || '',
      target: (rep.target && rep.target.name) || '',
      weakCount: rep.statistics ? rep.statistics.weakCount : 0,
      unstableCount: rep.statistics ? rep.statistics.unstableCount : 0,
      hintCount: rep.statistics ? rep.statistics.hintCount : 0,
      selfCheckCount: rep.statistics ? rep.statistics.selfCheckCount : 0
    }));

    // ---- 3) 薄弱点 Top N（取最近一次报告的根因）----
    const topWeak = (latest && Array.isArray(latest.rootCauses) ? latest.rootCauses : []).slice(0, 5).map(r => ({
      id: r.topicId, name: r.name, subject: r.subject, grade: r.grade,
      defectType: r.defectType, defectLabel: r.defectLabel, crossGrade: !!r.crossGrade
    }));

    // ---- 4) 复习与元认知指标 ----
    let review = null;
    if (fsrs) {
      review = {
        firstAttempt: fsrs.getFirstAttemptAccuracy ? fsrs.getFirstAttemptAccuracy() : null,
        independent: fsrs.getIndependentAccuracy ? fsrs.getIndependentAccuracy() : null,
        calibration: fsrs.getCalibrationBias ? fsrs.getCalibrationBias() : null,
        recurrence: fsrs.getRecurrenceRate ? fsrs.getRecurrenceRate() : null,
        overview: fsrs.getOverview ? fsrs.getOverview() : null
      };
    }

    // ---- 5) 投入度 ----
    let engagement = { stars: 0, consecutiveDays: 0, todaySeconds: 0 };
    if (storage) {
      engagement.stars = storage.getStars ? storage.getStars() : 0;
      engagement.consecutiveDays = storage.getConsecutiveDays ? storage.getConsecutiveDays() : 0;
      const t = storage.getTodaySeconds ? storage.getTodaySeconds() : {};
      engagement.todaySeconds = (t.reviewSeconds || 0) + (t.newSeconds || 0);
    }

    // ---- 6) 可执行建议 ----
    const suggestions = [];
    if (!history.length && !Object.keys(mastery).length) {
      suggestions.push('先做一次「根因诊断」，系统会帮你找到最该补的那一个点。');
    }
    if (topWeak.length) {
      const w = topWeak[0];
      suggestions.push(`优先补「${w.name}」（${w.defectLabel}${w.crossGrade ? '，跨年级前置' : ''}）。`);
    }
    if (review && review.calibration && review.calibration.bias > 10) {
      suggestions.push(`信心偏高 ${review.calibration.bias}%：做题前先圈关键词，做完再验算一遍。`);
    }
    if (review && review.recurrence && review.recurrence.rate > 30) {
      suggestions.push(`有 ${review.recurrence.recurrentTopics} 个知识点 30 天内重复出错，先重做错题再学新内容。`);
    }
    if (engagement.consecutiveDays >= 3) {
      suggestions.push(`已连续学习 ${engagement.consecutiveDays} 天，保持节奏！`);
    }
    if (!suggestions.length) {
      suggestions.push('状态不错，按今日学习台的排期继续推进即可。');
    }

    return {
      generatedAt: Date.now(),
      overview: {
        mastered, learning, weak, unstable, untested,
        totalTopics, coverage
      },
      masteryBySubject: Object.values(bySubject).sort((a, b) => b.total - a.total),
      defectProfile,
      recentReports,
      topWeak,
      review,
      engagement,
      suggestions: suggestions.slice(0, 4)
    };
  }

  /** 渲染成 HTML（供各端直接放入弹层） */
  function renderHTML(profile) {
    const p = profile || {};
    const o = p.overview || {};
    const esc = (window.CNPT && window.CNPT.utils && window.CNPT.utils.escapeHtml)
      ? window.CNPT.utils.escapeHtml
      : (s => String(s == null ? '' : s));
    const stat = (n, label) => `<div class="lp-stat"><b>${n}</b><span>${label}</span></div>`;

    const reviewRows = [];
    if (p.review) {
      if (p.review.firstAttempt) reviewRows.push(`<div class="lp-row">🎯 首做正确率 <b>${p.review.firstAttempt.rate}%</b>（${p.review.firstAttempt.correct}/${p.review.firstAttempt.topics}）</div>`);
      if (p.review.independent) reviewRows.push(`<div class="lp-row">🧠 独立答对率 <b>${p.review.independent.rate}%</b>（不看提示）</div>`);
      if (p.review.calibration) reviewRows.push(`<div class="lp-row">⚖️ 信心校准 <b>${p.review.calibration.bias > 0 ? '+' : ''}${p.review.calibration.bias}%</b>（平均信心 ${p.review.calibration.avgConfidence}% · 实际 ${p.review.calibration.actualAccuracy}%）</div>`);
      if (p.review.recurrence) reviewRows.push(`<div class="lp-row">🔁 30 天复发率 <b>${p.review.recurrence.rate}%</b></div>`);
      if (p.review.overview) reviewRows.push(`<div class="lp-row">📇 在学卡片 <b>${p.review.overview.total}</b> · 到期 <b>${p.review.overview.due}</b></div>`);
    }

    return `
      <div class="lp">
        <div class="lp-stats">
          ${stat(o.mastered ?? 0, '已掌握')}
          ${stat(o.learning ?? 0, '学习中')}
          ${stat(o.weak ?? 0, '薄弱')}
          ${stat(o.unstable ?? 0, '不稳')}
          ${stat(o.untested ?? 0, '未测')}
        </div>
        ${o.totalTopics ? `<div class="lp-coverage">图谱覆盖 <b>${o.coverage}%</b>（已学 ${o.mastered + (o.learning || 0)} / ${o.totalTopics}）</div>` : ''}
        ${p.masteryBySubject && p.masteryBySubject.length ? `
          <div class="lp-block">
            <h4>📚 分学科学会进度</h4>
            ${p.masteryBySubject.slice(0, 6).map(s => `
              <div class="lp-subject"><span>${esc(s.subject)}</span>
                <div class="lp-bar"><i style="width:${s.total ? Math.round((s.mastered / s.total) * 100) : 0}%"></i></div>
                <em>${s.mastered}/${s.total}</em>
              </div>`).join('')}
          </div>` : ''}
        ${p.defectProfile && p.defectProfile.length ? `
          <div class="lp-block">
            <h4>🧬 缺陷画像（累计）</h4>
            ${p.defectProfile.map(d => `<div class="lp-row">${esc(d.defectLabel)} <b>${d.count}</b> 个知识点</div>`).join('')}
          </div>` : ''}
        ${p.topWeak && p.topWeak.length ? `
          <div class="lp-block">
            <h4>🔴 当前最该补</h4>
            ${p.topWeak.map(w => `<div class="lp-row">${esc(w.name)} <span>${esc(w.subject)} · ${w.grade}年级 · ${esc(w.defectLabel)}${w.crossGrade ? ' · ⏪跨年级' : ''}</span></div>`).join('')}
          </div>` : ''}
        ${reviewRows.length ? `<div class="lp-block"><h4>📈 复习与元认知</h4>${reviewRows.join('')}</div>` : ''}
        <div class="lp-block">
          <h4>🔥 投入</h4>
          <div class="lp-row">连续学习 <b>${p.engagement.consecutiveDays || 0}</b> 天 · 今日 <b>${Math.round((p.engagement.todaySeconds || 0) / 60)}</b> 分钟 · ⭐ ${p.engagement.stars || 0}</div>
        </div>
        ${p.recentReports && p.recentReports.length ? `
          <div class="lp-block">
            <h4>🗓️ 最近诊断</h4>
            ${p.recentReports.map(r => `<div class="lp-row">${esc(r.date || '—')} · ${esc(r.target || '—')} · 薄弱 <b>${r.weakCount}</b> · 提示 ${r.hintCount} · 自查 ${r.selfCheckCount}</div>`).join('')}
          </div>` : ''}
        <div class="lp-tips">
          ${p.suggestions.map(s => `<div class="lp-tip">💡 ${esc(s)}</div>`).join('')}
        </div>
      </div>`;
  }

  window.CNPT = window.CNPT || {};
  window.CNPT.components = window.CNPT.components || {};
  window.CNPT.components.learningProfile = { build, renderHTML, DEFECT_LABELS };
})();
