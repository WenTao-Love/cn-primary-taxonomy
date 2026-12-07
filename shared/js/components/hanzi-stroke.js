/*!
 * CN-Primary-Taxonomy · 汉字笔顺与描红共享组件
 * 借鉴 hanzi-writer（MIT）的交互范式：目标字轮廓 + 逐笔动画 + 描红跟写判定。
 * 渲染库已本地 vendor（shared/vendor/hanzi-writer.min.js，v3.7.3 / MIT）；
 * 字形数据取自 hanzi-writer-data@2.0.1（Arphic Public License），仅收录所需汉字子集，原样未改动。
 *
 * 使用方式：
 *   CNPT.components.hanziStroke.render(el, { chars: ['一','二'], topicId: 'ct_YW1S017' });
 *   chars 优先；缺省时按 topicId 从 __CNPT_EMBEDDED.hanziStrokes.models 取用字表。
 *   render 立即返回 { hint }，界面就绪走返回值的 ready Promise（数据按需加载）。
 */
(function() {
  'use strict';

  window.CNPT = window.CNPT || {};
  window.CNPT.components = window.CNPT.components || {};

  const FALLBACK_CHARS = ['一', '二', '三', '十', '人'];
  const STYLE_ID = 'cnpt-hanzi-stroke-styles';

  function esc(s) {
    if (window.CNPT?.utils?.escapeHtml) return CNPT.utils.escapeHtml(s);
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const tag = document.createElement('style');
    tag.id = STYLE_ID;
    tag.textContent = `
      .cnpt-hz { margin-top: 8px; }
      .cnpt-hz-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
      .cnpt-hz-chip { min-width: 34px; height: 34px; padding: 0 6px; font-size: 18px; line-height: 1;
        border-radius: 8px; border: 1px solid var(--cnpt-border, #e2e8f0); background: var(--cnpt-bg-card, #fff);
        color: var(--cnpt-text-main, #1e293b); cursor: pointer; }
      .cnpt-hz-chip:hover { border-color: var(--cnpt-primary, #3b82f6); }
      .cnpt-hz-chip[aria-pressed="true"] { background: rgba(59,130,246,0.12); border-color: var(--cnpt-primary, #3b82f6); font-weight: 700; }
      .cnpt-hz-stage { display: flex; gap: 12px; align-items: stretch; flex-wrap: wrap; }
      .cnpt-hz-canvas { flex: 0 0 auto; width: 200px; height: 200px; border: 1px solid var(--cnpt-border, #e2e8f0);
        border-radius: 10px; background: var(--cnpt-bg-card, #fff); overflow: hidden; touch-action: none; }
      .cnpt-hz-canvas svg { display: block; }
      .cnpt-hz-side { flex: 1 1 160px; display: flex; flex-direction: column; gap: 8px; justify-content: center; }
      .cnpt-hz-meta { font-size: 13px; color: var(--cnpt-text-sub, #475569); }
      .cnpt-hz-meta .cnpt-hz-char { font-size: 22px; font-weight: 700; color: var(--cnpt-text-main, #1e293b); margin-right: 8px; }
      .cnpt-hz-btn { padding: 6px 12px; font-size: 13px; border-radius: 8px; cursor: pointer;
        border: 1px solid var(--cnpt-border, #e2e8f0); background: var(--cnpt-bg-hover, rgba(59,130,246,0.05));
        color: var(--cnpt-text-main, #1e293b); }
      .cnpt-hz-btn:hover:not(:disabled) { border-color: var(--cnpt-primary, #3b82f6); }
      .cnpt-hz-btn:disabled { opacity: .55; cursor: default; }
      .cnpt-hz-tip { font-size: 12px; color: #b45309; min-height: 16px; margin: 0; }
      .cnpt-hz-empty { font-size: 13px; color: var(--cnpt-text-muted, #94a3b8); padding: 12px 0; }
    `;
    document.head.appendChild(tag);
  }

  // ---------------- 数据（按需加载） ----------------
  let dataPromise = null;
  function loadData() {
    if (dataPromise) return dataPromise;
    const embedded = window.__CNPT_EMBEDDED && window.__CNPT_EMBEDDED.hanziStrokes;
    if (embedded) {
      dataPromise = Promise.resolve(embedded);
      return dataPromise;
    }
    if (window.CNPT?.dataLoader?.loadDataset) {
      // 数据集名与 shared/data/hanziStrokes.js 及 __CNPT_EMBEDDED.hanziStrokes 一致
      dataPromise = window.CNPT.dataLoader.loadDataset('hanziStrokes').catch(err => {
        dataPromise = null; // 允许下次重试
        throw err;
      });
      return dataPromise;
    }
    dataPromise = Promise.reject(new Error('缺少数据加载器'));
    return dataPromise;
  }

  function resolveChars(el, opts) {
    const src = opts?.chars || (el.dataset && el.dataset.chars);
    if (src) {
      const arr = Array.isArray(src) ? src : String(src).split(/[,，\s]+/).filter(Boolean);
      if (arr.length) return arr.map(c => c.trim()).filter(Boolean);
    }
    const tid = opts?.topicId || (el.dataset && el.dataset.topicId);
    const models = window.__CNPT_EMBEDDED?.hanziStrokes?.models || {};
    if (tid && models[tid]?.chars?.length) return models[tid].chars.slice();
    return FALLBACK_CHARS.slice();
  }

  // ---------------- 渲染 ----------------
  // 记录在案的 writer，便于统一取消 quiz / 清理画布
  const live = [];

  function cleanupAll() {
    while (live.length) {
      const w = live.pop();
      try { if (w && typeof w.cancelQuiz === 'function') w.cancelQuiz(); } catch { /* noop */ }
    }
  }

  /**
   * 渲染组件。同步返回 { hint, ready }。
   * @param {HTMLElement} el 容器
   * @param {{chars?: string[], topicId?: string}} [opts]
   */
  function render(el, opts = {}) {
    injectStyles();
    if (!el) return { hint: '' };
    el.classList.add('cnpt-hz');

    const chars = resolveChars(el, opts);
    const seq = (el.__cnptHzSeq || 0) + 1;
    el.__cnptHzSeq = seq;

    el.innerHTML = `
      <div class="cnpt-hz-chips" role="group" aria-label="选择汉字">${chars.map((c, i) =>
        `<button type="button" class="cnpt-hz-chip" data-i="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}">${esc(c)}</button>`).join('')}</div>
      <div class="cnpt-hz-stage">
        <div class="cnpt-hz-canvas" role="img" aria-label="汉字「${esc(chars[0])}」笔顺演示"></div>
        <div class="cnpt-hz-side">
          <div class="cnpt-hz-meta"><span class="cnpt-hz-char">${esc(chars[0])}</span><span class="cnpt-hz-count"></span></div>
          <button type="button" class="cnpt-hz-btn" data-act="animate" disabled>▶ 播笔顺</button>
          <button type="button" class="cnpt-hz-btn" data-act="quiz" disabled>✍️ 我来写</button>
          <button type="button" class="cnpt-hz-btn" data-act="next">➡ 换一个字</button>
          <p class="cnpt-hz-tip">正在载入字形数据…</p>
        </div>
      </div>`;

    const canvas = el.querySelector('.cnpt-hz-canvas');
    const tip = el.querySelector('.cnpt-hz-tip');
    const count = el.querySelector('.cnpt-hz-count');
    const charLabel = el.querySelector('.cnpt-hz-char');
    const btns = Array.from(el.querySelectorAll('.cnpt-hz-btn'));
    const chips = Array.from(el.querySelectorAll('.cnpt-hz-chip'));
    const byAct = act => btns.find(b => b.dataset.act === act);

    let idx = 0;
    let data = null;
    let writer = null;
    let busy = false;

    function setTip(msg) { if (tip) tip.textContent = msg || ''; }

    function buildWriter(ch) {
      if (typeof window.HanziWriter?.create !== 'function') return null;
      if (!(ch in data.chars)) return null;
      // 清掉上一个 writer（含 quiz 状态与 SVG）
      if (writer) {
        try { writer.cancelQuiz(); } catch { /* noop */ }
        try { canvas.innerHTML = ''; } catch { /* noop */ }
      }
      const w = window.HanziWriter.create(canvas, ch, {
        width: 200,
        height: 200,
        padding: 8,
        showOutline: true,
        showCharacter: false,
        strokeColor: '#1e293b',
        radicalColor: '#3b82f6',
        drawingColor: '#3b82f6',
        outlineColor: '#cbd5e1',
        charDataLoader: (c, onComplete, onError) => {
          if (data.chars[c]) onComplete(data.chars[c]);
          else onError(new Error(`缺少字形数据: ${c}`));
        }
      });
      live.push(w);
      writer = w;
      return w;
    }

    function select(next, autoplay) {
      idx = (next + chars.length) % chars.length;
      const ch = chars[idx];
      chips.forEach((c, i) => c.setAttribute('aria-pressed', i === idx ? 'true' : 'false'));
      if (charLabel) charLabel.textContent = ch;
      if (count) count.textContent = '';
      setTip('');
      const w = buildWriter(ch);
      if (!w) { setTip('字形数据缺失，无法书写'); return; }
      if (count) count.textContent = `共 ${data.chars[ch].strokes.length} 笔`;
      btns.forEach(b => { b.disabled = false; });
      if (autoplay) play();
    }

    function play() {
      if (!writer || busy) return;
      busy = true;
      byAct('animate').disabled = true;
      setTip('看仔细：一笔一笔跟着来');
      try {
        writer.animateCharacter({
          onComplete: () => {
            busy = false;
            byAct('animate').disabled = false;
            setTip('再看一遍，然后点「我来写」');
          },
          onCancel: () => { busy = false; byAct('animate').disabled = false; }
        });
      } catch (err) {
        busy = false;
        byAct('animate').disabled = false;
        setTip('动画未能播放：' + (err.message || err));
      }
    }

    function startQuiz() {
      if (!writer || busy) return;
      busy = true;
      setTip('伸出手指（或鼠标）沿着虚线写，写完自动判断');
      try {
        writer.quiz({
          onComplete: () => {
            busy = false;
            setTip('🎉 全部写对！点「换一个字」继续练');
          },
          onMistake: () => {
            setTip('这一笔的走向不对，看看提示里的米字格');
          },
          showHintAfterMisses: 3
        });
      } catch (err) {
        busy = false;
        setTip('跟写未能开始：' + (err.message || err));
      }
    }

    // 防御式绑定：模板结构变动或极端环境下按钮缺失时不至于抛错
    function onBtn(act, fn) {
      const btn = byAct(act);
      if (btn) btn.addEventListener('click', fn);
      return btn;
    }
    chips.forEach(c => c.addEventListener('click', () => { if (!busy) select(Number(c.dataset.i), false); }));
    onBtn('animate', play);
    onBtn('quiz', startQuiz);
    onBtn('next', () => { if (!busy) select(idx + 1, false); });

    const ready = loadData()
      .then(d => {
        data = d;
        if (seq !== el.__cnptHzSeq) return; // 期间已被重渲染，丢弃本次结果
        if (!data || !data.chars) { setTip('字形数据为空'); return; }
        if (typeof window.HanziWriter?.create !== 'function') { setTip('未加载渲染库 shared/vendor/hanzi-writer.min.js'); return; }
        select(0, false);
      })
      .catch(err => {
        if (seq !== el.__cnptHzSeq) return;
        setTip('字形数据加载失败：' + (err.message || err));
      });

    return { hint: '先看笔顺动画，再点「我来写」描红；写错会有提示。', ready };
  }

  window.CNPT.components.hanziStroke = {
    render,
    loadData,
    injectStyles,
    stop: cleanupAll,
    FALLBACK_CHARS
  };
})();
