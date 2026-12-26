// 直流电机 · 互动讲堂 —— 浏览器端。零第三方依赖；所有计算来自同目录 engine.js。
import {
  STAGES, CONCEPTS, STATUS_LABELS, CURVE_PRESETS, DEFAULT_CURVE, DEFAULT_DYNAMIC,
  MOTOR, RATED_TORQUE, DYN_MODEL, solveCurve, solveMotor, simulateDynamic, solveSelection, clamp,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
let state = null;
let actionInFlight = false;
let pendingLab = null;
let labFlushTimer = null;
let labInFlight = false;

const ui = {
  boardSig: null,
  notesSig: null,
  quizSig: null,
  quizId: null,
  hintOpen: false,
  quizPending: false,
  labMode: null,
  mapOpen: false,
  selectedConcept: null,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  motor: { angle: 0, vel: 0, last: 0 },
};

/* ───────────────────────── 文本与公式排版 ───────────────────────── */
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function prose(value) {
  // 行内代码中的下划线保持原样；其余段落里的 U_a、T_em、Φ_N 排成下标，
  // 这样 AI 用纯文本写正文公式时也不会显示原始下划线。
  return escapeHtml(value).split(/(`[^`]+`)/g).map((part) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return `<code>${part.slice(1, -1)}</code>`;
    return part
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/([A-Za-zΦωτΔΩ])((?:_[A-Za-z0-9]{1,3})+)/g, (_m, base, tail) => `${base}${tail.replace(/_([A-Za-z0-9]{1,3})/g, '<sub>$1</sub>')}`)
      .replace(/\n/g, '<br>');
  }).join('');
}

/** 把课堂里的普通文本公式（E_a、T_em、Φ、ω）或常见 LaTeX 排成可读 HTML。输入是原始文本，函数内部负责转义。 */
function renderMath(rawInput) {
  let s = escapeHtml(String(rawInput ?? '').trim().replace(/^\$+|\$+$/g, '').replace(/^\\\(|\\\)$/g, ''));
  // LaTeX 分式与根式（支持一层嵌套的分子分母；不追求完整 TeX 兼容）
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '<span class="frac"><span class="num">$1</span><span class="den">$2</span></span>');
    if (next === s) break;
    s = next;
  }
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, '<span class="sqrt"><span class="radical">√</span><span class="radicand">$1</span></span>');
  s = s.replace(/\\text\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\mathrm\s*\{([^{}]*)\}/g, '$1');
  const commands = {
    Phi: 'Φ', phi: 'ϕ', omega: 'ω', Omega: 'Ω', tau: 'τ', Delta: 'Δ', delta: 'δ', alpha: 'α', beta: 'β', eta: 'η', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π',
    cdot: '·', times: '×', approx: '≈', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', propto: '∝', to: '→', rightarrow: '→', Rightarrow: '⇒', uparrow: '↑', downarrow: '↓', pm: '±', mp: '∓', ldots: '…', cdots: '⋯', infty: '∞', partial: '∂', quad: ' ', qquad: '  ', left: '', right: '', sin: 'sin', cos: 'cos', tan: 'tan', ln: 'ln', log: 'log', exp: 'exp', quad: ' ', text: '',
  };
  s = s.replace(/\\([A-Za-z]+)/g, (whole, cmd) => (commands[cmd] !== undefined ? commands[cmd] : cmd));
  s = s.replace(/\\[,;:! ]/g, ' ');
  // 上下标：先花括号，再单位置写法（T_em → T<sub>em</sub>，ω^2 → ω<sup>2</sup>）
  s = s.replace(/_\{([^{}]*)\}/g, '<sub>$1</sub>').replace(/\^\{([^{}]*)\}/g, '<sup>$1</sup>');
  s = s.replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>');
  s = s.replace(/\^([+\-]?[A-Za-z0-9]+)/g, '<sup>$1</sup>');
  return `<span class="math">${s}</span>`;
}

/** 段落正文：支持 **强调**、`行内代码` 与 $行内公式$。 */
function formatText(raw) {
  const parts = String(raw ?? '').split(/(\$[^$\n]+\$)/g);
  return parts.map((part) => {
    if (part.length > 2 && part.startsWith('$') && part.endsWith('$')) return renderMath(part.slice(1, -1));
    return prose(part);
  }).join('');
}

/* ───────────────────────── 白板 ───────────────────────── */
function emptyBoardHtml() {
  return [
    '<div class="board-empty">',
    '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="24" fill="none" stroke="#78948d" stroke-width="2" stroke-dasharray="4 5"/><circle cx="40" cy="40" r="8" fill="#d55f3a" opacity=".8"/><path d="M40 40 59 23" stroke="#334946" stroke-width="2.5" stroke-linecap="round"/><path d="M21 55c8 6 23 7 34-4" fill="none" stroke="#0d7372" stroke-width="2" stroke-linecap="round" stroke-dasharray="2 4"/></svg>',
    '<h2>这一页暂时是空白</h2>',
    '<p>对 AI 老师说一句：把下一幕写到白板上。<br>也可以让 TA 先抛一个问题给你。</p>',
    '</div>',
  ].join('');
}

function renderBlock(b) {
  if (!b || typeof b !== 'object') return '';
  if (b.type === 'lead') return `<p class="board-block board-lead" style="margin-top:12px">${formatText(b.text)}</p>`;
  if (b.type === 'note') return `<p class="board-block board-note">${formatText(b.text)}</p>`;
  if (b.type === 'formula') {
    return `<div class="board-block formula-solo">${renderMath(b.text)}${b.caption ? `<small class="formula-caption">${prose(b.caption)}</small>` : ''}</div>`;
  }
  if (b.type === 'formulas') {
    return `<div class="board-block formula-row">${(b.items || []).map((x) => `<div class="formula-chip">${renderMath(x)}</div>`).join('')}</div>`;
  }
  if (b.type === 'callout') {
    return `<aside class="board-block callout ${escapeHtml(b.tone || 'key')}">${b.title ? `<div class="callout-title">${prose(b.title)}</div>` : ''}<div class="callout-text">${formatText(b.text)}</div></aside>`;
  }
  if (b.type === 'points' || b.type === 'steps') {
    const cls = b.type === 'points' ? 'points-box' : 'steps-box';
    const listCls = b.type === 'points' ? 'point-list' : 'step-list';
    // 每条的富文本必须包在**一个** span 里：li 是 flex 容器，若把文本节点和
    // <strong>/<code> 直接作为子项，它们会被排成并排的 flex item（粗体换列）。
    const items = (b.items || []).map((x) => `<li${b.type === 'points' ? ' class="point-item"' : ''}><span class="point-text">${formatText(x)}</span></li>`).join('');
    return `<div class="board-block ${cls}">${b.title ? `<h4 class="block-subtitle">${prose(b.title)}</h4>` : ''}<ul class="${listCls}">${items}</ul></div>`;
  }
  if (b.type === 'compare') {
    return [
      '<div class="board-block compare-grid">',
      `<div class="compare-side"><h4>${prose(b.leftTitle || '左边')}</h4>${formatText(b.leftText)}</div>`,
      `<div class="compare-side"><h4>${prose(b.rightTitle || '右边')}</h4>${formatText(b.rightText)}</div>`,
      '</div>',
    ].join('');
  }
  if (b.type === 'code') {
    const lang = b.language ? escapeHtml(b.language) : 'text';
    return `<div class="board-block code-block">${b.title ? `<h4 class="block-subtitle">${prose(b.title)}</h4>` : ''}<div class="code-frame"><div class="code-bar"><i></i><i></i><i></i><span>${lang}</span></div><pre tabindex="0"><code>${escapeHtml(b.text || '')}</code></pre></div></div>`;
  }
  if (b.type === 'table') {
    const head = (b.headers || []).length ? `<thead><tr>${b.headers.map((h) => `<th scope="col">${formatText(h)}</th>`).join('')}</tr></thead>` : '';
    const rows = (b.rows || []).map((r) => `<tr>${r.map((cell) => `<td>${formatText(cell)}</td>`).join('')}</tr>`).join('');
    return `<div class="board-block table-block">${b.title ? `<h4 class="block-subtitle">${prose(b.title)}</h4>` : ''}<div class="table-scroll"><table><caption class="sr-only">${escapeHtml(b.title || '课堂表')}</caption>${head}<tbody>${rows}</tbody></table></div></div>`;
  }
  return '';
}

function renderBoard() {
  const b = state.board;
  const sig = `${state.courseId}|${state.currentPageId}|${b.revision}|${b.updatedAt}|${b.author}`;
  if (sig !== ui.boardSig) {
    ui.boardSig = sig;
    const paper = $('boardPaper');
    const hasContent = b.title || (b.blocks && b.blocks.length) || b.lead;
    if (!hasContent) {
      paper.innerHTML = emptyBoardHtml();
    } else {
      paper.innerHTML = [
        `<h1 class="board-title">${prose(b.title || '')}</h1>`,
        b.lead ? `<p class="board-lead">${formatText(b.lead)}</p>` : '',
        ...(b.blocks || []).map(renderBlock),
      ].join('');
    }
    paper.classList.remove('replay');
    void paper.offsetWidth;
    paper.classList.add('replay');
    $('boardScroll').scrollTop = 0;
  }
  const stage = (state.stages || []).find((s) => String(s.id) === String(state.stage));
  $('boardKicker').textContent = b.kicker || stage?.label || (state.kind === 'motor' ? `第 ${String(state.stage).padStart(2, '0')} 幕` : '共学讲堂');
  $('boardLive').className = `board-live ${b.author === 'ai' ? 'ai' : ''}`;
  $('boardLive').querySelector('span').textContent = b.author === 'ai' ? 'AI 实时共写' : '预置样稿';
  $('boardLive').title = b.updatedAt ? `最近更新 ${new Date(b.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : '';
}

// 学习者的便签是共写白板的另一半。它们独立于 AI 的 board，AI 整屏替换板书时不会丢。
function renderNotes(force = false) {
  const notes = Array.isArray(state.notes) ? state.notes : [];
  const sig = notes.map((n) => `${n.id}:${n.at}`).join('|');
  if (!force && sig === ui.notesSig) return;
  ui.notesSig = sig;
  const mount = $('notesMount');
  if (!notes.length) {
    mount.innerHTML = '';
    return;
  }
  mount.innerHTML = [
    '<section class="learner-notes" aria-label="学习者在白板上的笔记">',
    `<div class="learner-notes-head"><h3>共写 · 你的粉笔</h3><span>${notes.length} 条便签 · AI 会回读</span></div>`,
    ...notes.map((n, i) => [
      `<div class="learner-note" data-note-id="${escapeHtml(n.id)}">`,
      `<div class="learner-note-head"><span>你写的 · 便签 ${String(i + 1).padStart(2, '0')}</span>`,
      `<button type="button" data-remove-note="${escapeHtml(n.id)}" aria-label="擦掉这条笔记" title="擦掉这条笔记">×</button></div>`,
      `<div class="learner-note-text">${formatText(n.text)}</div></div>`,
    ].join('')),
    '</section>',
  ].join('');
}

/* ───────────────────────── 随堂题 ───────────────────────── */
function renderQuiz(force = false) {
  const q = state.quiz;
  const mount = $('quizMount');
  if (!q) {
    if (ui.quizSig !== null || force) {
      mount.innerHTML = '';
      ui.quizSig = null;
      ui.quizId = null;
      ui.hintOpen = false;
    }
    return;
  }
  if (ui.quizId !== q.id) {
    ui.quizId = q.id;
    ui.hintOpen = false;
  }
  const sig = JSON.stringify([q, ui.quizPending, ui.hintOpen]);
  if (!force && sig === ui.quizSig) return;
  ui.quizSig = sig;
  const answered = q.selected !== null;
  const locked = answered || ui.quizPending;
  const hasKey = q.correctIndex !== null && q.correctIndex !== undefined;
  const options = q.options.map((opt, i) => {
    let cls = 'quiz-option';
    let mark = '';
    if (answered) {
      const isSelected = q.selected === i;
      const isCorrect = hasKey && q.correctIndex === i;
      if (isSelected && isCorrect) { cls += ' correct'; mark = '✓'; }
      else if (isSelected && hasKey) { cls += ' wrong'; mark = '×'; }
      else if (isSelected) { cls += ' chosen-neutral'; mark = '●'; }
      else if (isCorrect) { cls += ' correct'; mark = '✓'; }
      else cls += ' dim';
    }
    return `<button type="button" class="${cls}" data-answer="${i}" ${locked ? 'disabled' : ''}><span class="opt-key">${LETTERS[i]}</span><span class="opt-text">${prose(opt)}</span><span class="opt-mark">${mark}</span></button>`;
  }).join('');
  let hint = '';
  if (q.hint && ui.hintOpen && !answered) hint = `<div class="quiz-hint">${prose(q.hint)}</div>`;
  let feedback = '';
  let after = '';
  if (answered) {
    const right = hasKey ? q.selected === q.correctIndex : null;
    if (right === true) {
      feedback = `<div class="quiz-feedback good"><strong>答对了，直觉很准。</strong><p>${q.explanation ? formatText(q.explanation) : '再回到对话，试着用自己的话把这条因果链讲给老师听。'}</p></div>`;
    } else if (right === false) {
      feedback = `<div class="quiz-feedback bad"><strong>差一点——这个选项里藏着一个常见误解。</strong><p>${q.explanation ? formatText(q.explanation) : `正确选项是 ${LETTERS[q.correctIndex]}。回到对话，让老师针对你的思路再拆一次。`}</p></div>`;
    } else {
      feedback = `<div class="quiz-feedback neutral"><strong>你的选择已记录。</strong><p>${q.explanation ? formatText(q.explanation) : '没有标准选项也没关系：回到对话，说出你的判断依据，再一起验证。'}</p></div>`;
    }
    after = '<div class="quiz-after">回到对话，把理由告诉老师——TA 会读取你刚才的选择。</div>';
  } else if (ui.quizPending) {
    after = '<div class="quiz-after">正在记录你的选择…</div>';
  } else {
    after = '<div class="quiz-after">先在心里预测，再点选项；选定后不可更改。</div>';
  }
  const foot = q.hint && !answered
    ? `<div class="quiz-foot"><span class="quiz-tip">选完回到对话，老师会看到你的选择</span><button type="button" class="quiz-hint-toggle" id="hintToggle">${ui.hintOpen ? '收起提示' : '给点提示'}</button></div>`
    : (answered ? '' : '<div class="quiz-foot"><span class="quiz-tip">选完回到对话，老师会看到你的选择</span></div>');
  mount.innerHTML = `<div class="quiz-card"><div class="quiz-top"><span class="quiz-tag">随堂一问</span><span class="quiz-top-hint">${answered ? '已完成作答' : '先预测，再点选'}</span></div><p class="quiz-question">${prose(q.question)}</p><div class="quiz-options">${options}</div>${hint}${foot}${feedback}${after}</div>`;
}

/* ───────────────────────── 顶部与学习地图 ───────────────────────── */
function renderHeader() {
  const stages = Array.isArray(state.stages) ? state.stages : [];
  const currentIndex = stages.findIndex((s) => String(s.id) === String(state.stage));
  const rail = stages.map((s, i) => {
    const cls = String(s.id) === String(state.stage) ? 'active' : i < currentIndex ? 'past' : '';
    const tip = s.title || s.label || s.short || '';
    return `<button type="button" class="stage-step ${cls}" data-open-map data-stage-id="${escapeHtml(String(s.id))}" title="${escapeHtml(tip)}"><span class="step-dot"></span><span class="step-label">${escapeHtml(s.short || s.label || '')}</span></button>`;
  }).join('');
  $('stageRail').innerHTML = rail;
  $('stageRail').hidden = stages.length === 0;
  const concepts = Array.isArray(state.concepts) ? state.concepts : [];
  const explored = concepts.filter((c) => state.progress?.[c.id]?.status && state.progress[c.id].status !== 'untouched').length;
  $('mapCount').textContent = `${explored}/${concepts.length}`;
  // 品牌栏说清楚「现在学的是哪门课」，而不是把电机写死。
  $('brandLead').textContent = state.title || '共学讲堂';
  $('brandLead').title = state.title || '';
  $('brandAccent').textContent = state.kind === 'motor' ? '互动讲堂' : '多页白板';
  $('brandSub').textContent = state.kind === 'motor'
    ? (state.subtitle || 'AI 共写白板 · 亲手做实验 · 看见自己的理解')
    : ((state.sources || []).length ? `资料：${state.sources.join(' · ')}` : (state.subtitle || 'AI 共写白板 · 随时回看旧页'));
  $('resetDemo').textContent = state.kind === 'motor' ? '重置为预置样稿' : '清空学习证据（保留课程页）';
  $('pageNav').hidden = !state.nav;
  renderPageNav();
}

/** 一条永久可见的「页导航」：上一页/下一页按教学顺序，后退/前进按真实访问历史。 */
function renderPageNav() {
  const nav = state.nav;
  if (!nav) { $('pageNav').innerHTML = ''; return; }
  const current = nav.pages.find((p) => p.current);
  const pageState = nav.total ? `第 ${nav.index} / ${nav.total} 页` : '还没有页';
  $('pageNav').innerHTML = [
    '<button type="button" class="page-where" data-nav="directory" title="打开页面目录，可跳到任意旧页">',
    `<span class="page-count">${pageState}</span><span class="page-title">${escapeHtml(current?.title || '等待 AI 写第一页')}</span><span class="page-dir-glyph">目录 ▾</span></button>`,
    '<div class="page-buttons">',
    `<button type="button" data-nav="back" ${nav.canBack ? '' : 'disabled'} title="沿你的浏览历史退回上一处查看的页">↶ 后退</button>`,
    `<button type="button" data-nav="forward" ${nav.canForward ? '' : 'disabled'} title="沿你的浏览历史前进到刚才离开的页">前进 ↷</button>`,
    '<span class="page-sep" aria-hidden="true"></span>',
    `<button type="button" data-nav="go" data-page-id="${escapeHtml(nav.prevId || '')}" ${nav.prevId ? '' : 'disabled'} title="按教学顺序看上一页">‹ 上一页</button>`,
    `<button type="button" data-nav="go" data-page-id="${escapeHtml(nav.nextId || '')}" ${nav.nextId ? '' : 'disabled'} title="按教学顺序看下一页">下一页 ›</button>`,
    '</div>',
  ].join('');
}

function pageTargetForConcept(concept) {
  const pages = state.nav?.pages || [];
  if (concept.pageId && pages.some((p) => p.id === concept.pageId)) return { page: pages.find((p) => p.id === concept.pageId), via: 'bound' };
  // 没有显式绑定时，优先回看最近一张携带该概念标签的自编页。
  const tagged = [...pages].reverse().find((p) => (p.conceptIds || []).includes(concept.id));
  return tagged ? { page: tagged, via: 'tag' } : null;
}

function renderMap() {
  if (!state) return;
  const progress = state.progress || {};
  const stages = Array.isArray(state.stages) ? state.stages : [];
  const concepts = Array.isArray(state.concepts) ? state.concepts : [];
  const nav = state.nav || { pages: [], index: 0, total: 0 };
  const status = (c) => {
    const raw = progress[c.id] || { status: 'untouched', note: '' };
    return { ...raw, status: STATUS_LABELS[raw.status] ? raw.status : 'untouched' };
  };
  $('mapTitle').textContent = state.kind === 'motor' ? '这堂课，你走到哪了？' : '这门课，你走到哪了？';

  const courses = state.courses || [];
  const shelf = courses.length > 1 || state.kind !== 'motor'
    ? `<section class="map-group atlas-shelf" aria-label="我的课程">
        <div class="map-group-head"><span class="num">LIB</span><h3>我的书架</h3><small>切到另一门课，再切回来也不会丢页</small></div>
        <div class="course-list">${courses.map((c) => `<button type="button" class="course-chip ${c.active ? 'active' : ''}" data-course-select="${escapeHtml(c.id)}" ${c.active ? 'aria-current="true"' : ''}><span>${escapeHtml(c.title)}</span><small>${c.pages} 页 · ${c.kind === 'motor' ? '带实验台' : '多页白板'}</small></button>`).join('')}</div>
      </section>`
    : '';

  const pageRows = nav.pages.length
    ? nav.pages.map((p) => `<button type="button" class="atlas-page ${p.current ? 'current' : ''}" data-map-page="${escapeHtml(p.id)}" ${p.current ? 'aria-current="page"' : ''}>
        <span class="atlas-page-no">${String(p.index).padStart(2, '0')}</span>
        <span class="atlas-page-copy"><strong>${escapeHtml(p.title)}</strong><small>${p.current ? '你在这里' : p.visited ? '本次已看过 · 点击回看' : '本次还没看 · 点击翻到'}</small></span>
        <span class="atlas-page-arrow">${p.current ? '●' : '↗'}</span>
      </button>`).join('')
    : '<div class="atlas-empty">还没有课堂页。回到对话，把第一份理解交给 AI 老师写上来。</div>';
  const pagesSection = `<section class="map-group atlas-pages" id="atlasPages" aria-label="页面目录">
      <div class="map-group-head"><span class="num">PAGES</span><h3>课堂页 · 随时回看</h3><small>${nav.total ? `第 ${nav.index} / ${nav.total} 页` : '暂无页面'}</small></div>
      <div class="atlas-page-list">${pageRows}</div>
    </section>`;

  const groups = stages.map((stage, index) => {
    const own = concepts.filter((c) => String(c.stage) === String(stage.id));
    if (!own.length) return '';
    const touched = own.filter((c) => status(c).status !== 'untouched').length;
    const list = own.map((c) => {
      const p = status(c);
      const target = pageTargetForConcept(c);
      const selected = ui.selectedConcept === c.id;
      return `<div class="concept-item ${selected ? 'open' : ''}">
        <button type="button" class="concept-row ${p.status} ${target ? 'has-page' : ''}" data-concept-id="${escapeHtml(c.id)}" aria-expanded="${selected}">
          <i class="dot ${p.status}"></i>
          <span class="concept-copy"><span class="concept-label">${escapeHtml(c.label)}</span>${p.note ? `<span class="concept-note">${escapeHtml(p.note)}</span>` : ''}</span>
          <span class="status-pill ${p.status}">${STATUS_LABELS[p.status]}</span>
        </button>
        ${selected ? `<div class="concept-detail">
          <p>${target ? `已关联到第 ${target.page.index} 页《${escapeHtml(target.page.title)}》。` : '这个知识点还没有单独的一页。可以回到对话，让 AI 老师用一页白板专门讲清它。'}</p>
          ${target ? `<button type="button" class="primary mini" data-map-page="${escapeHtml(target.page.id)}">回看第 ${target.page.index} 页 →</button>` : '<span class="detail-tip">在读回工具里报概念编号，或直接对老师说「重讲这个点」。</span>'}
        </div>` : ''}
      </div>`;
    }).join('');
    return `<section class="map-group"><div class="map-group-head"><span class="num">${String(index + 1).padStart(2, '0')}</span><h3>${escapeHtml(stage.label)}</h3><small>${touched}/${own.length} 已探索</small></div>${list}</section>`;
  }).join('');
  $('mapContent').innerHTML = `${shelf}${pagesSection}${groups || '<div class="atlas-empty">AI 老师还没有为这门课写大纲。对它说「先给这门课写学习地图」。</div>'}`;
}

function openMap(scrollTarget = null) {
  ui.mapOpen = true;
  renderMap();
  $('mapModal').hidden = false;
  document.body.style.overflow = 'hidden';
  const content = $('mapContent');
  content.scrollTop = 0;
  if (scrollTarget) {
    const target = $(scrollTarget);
    if (target) content.scrollTop = Math.max(0, target.offsetTop - content.offsetTop - 6);
  }
}

function closeMap() {
  ui.mapOpen = false;
  $('mapModal').hidden = true;
  document.body.style.overflow = '';
}

let toastTimer = null;
function showToast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ───────────────────────── 实验台：定义 ───────────────────────── */
const SLIDERS = {
  motor: [
    { key: 'U', label: '电枢电压', sym: 'U', min: 0, max: 240, step: 5, digits: 0, unit: 'V' },
    { key: 'phi', label: '主磁通', sym: 'Φ', min: 0.5, max: 1.2, step: 0.01, digits: 2, unit: '× ΦN' },
    { key: 'load', label: '负载转矩', sym: 'T<sub>L</sub>', min: 0, max: 110, step: 0.5, digits: 1, unit: 'N·m' },
  ],
  curve: [
    { key: 'U', label: '电枢电压', sym: 'U', min: 0, max: 240, step: 5, digits: 0, unit: 'V' },
    { key: 'phi', label: '主磁通', sym: 'Φ', min: 0.5, max: 1.2, step: 0.01, digits: 2, unit: '× ΦN' },
    { key: 'rAdd', label: '电枢串阻', sym: 'R<sub>add</sub>', min: 0, max: 3, step: 0.05, digits: 2, unit: 'Ω' },
    { key: 'load', label: '负载转矩', sym: 'T<sub>L</sub>', min: 0, max: 110, step: 0.5, digits: 1, unit: 'N·m' },
  ],
  scope: [
    { key: 'U', label: '阶跃电压', sym: 'U', min: 0, max: 36, step: 1, digits: 0, unit: 'V' },
    { key: 'J', label: '转动惯量', sym: 'J', min: 0.8, max: 8, step: 0.2, digits: 1, unit: 'kg·cm²' },
    { key: 'load', label: '负载转矩', sym: 'T<sub>L</sub>', min: 0, max: 1.2, step: 0.02, digits: 2, unit: 'N·m' },
  ],
  select: [
    { key: 'TL', label: '负载转矩', sym: 'T<sub>L</sub>', min: 0.05, max: 1, step: 0.01, digits: 2, unit: 'N·m' },
    { key: 'J', label: '负载惯量', sym: 'J', min: 0.2, max: 8, step: 0.1, digits: 1, unit: '×10⁻⁴ kg·m²' },
    { key: 'nL', label: '最高转速', sym: 'n<sub>L</sub>', min: 300, max: 3000, step: 50, digits: 0, unit: 'r/min' },
    { key: 'Tcycle', label: '运行周期', sym: 'T', min: 50, max: 400, step: 10, digits: 0, unit: 'ms' },
  ],
};
const CANDIDATES = [
  { key: 'ratedTorque', label: '额定转矩', min: 0.1, max: 3, step: 0.05, digits: 2, unit: 'N·m' },
  { key: 'maxTorque', label: '最大转矩', min: 0.2, max: 6, step: 0.1, digits: 2, unit: 'N·m' },
  { key: 'ratedSpeed', label: '额定转速', min: 500, max: 6000, step: 50, digits: 0, unit: 'r/min' },
];

function sliderHtml(def, value) {
  const pct = clamp((value - def.min) / (def.max - def.min) * 100, 0, 100);
  return [
    `<div class="slider-row" data-row="${def.key}">`,
    `<div class="slider-top"><label class="slider-label" for="sl-${def.key}"><span class="slider-sym">${def.sym}</span>${def.label}</label>`,
    `<output class="slider-output" data-out="${def.key}" for="sl-${def.key}">${fmtNum(value, def.digits)}<small>${def.unit}</small></output></div>`,
    `<input id="sl-${def.key}" type="range" data-param="${def.key}" min="${def.min}" max="${def.max}" step="${def.step}" value="${value}" style="--p:${pct.toFixed(1)}%" aria-label="${def.label}">`,
    '</div>',
  ].join('');
}

function fmtNum(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits).replace(/^-0(\.0+)?$/, (m) => m.slice(1));
}

function motorSvgHtml() {
  const coils = Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45} 180 108)"><rect x="170.5" y="57" width="19" height="25" rx="5.5" fill="#cf805f" stroke="#f4b990" stroke-width="1"/><circle cx="180" cy="69.5" r="2.2" fill="#fff4da" opacity=".88"/></g>`).join('');
  return [
    '<svg class="motor-svg" id="motorSvg" viewBox="0 0 360 220" role="img" aria-label="直流电机横截面示意：左右主磁极、电枢绕组、换向器与电刷">',
    '<defs><radialGradient id="motorCore" cx="40%" cy="32%" r="78%"><stop offset="0" stop-color="#286766"/><stop offset="1" stop-color="#103235"/></radialGradient>',
    '<linearGradient id="poleN" x1="0" x2="1"><stop offset="0" stop-color="#b85a43"/><stop offset="1" stop-color="#f09a70"/></linearGradient>',
    '<linearGradient id="poleS" x1="0" x2="1"><stop offset="0" stop-color="#4cabb2"/><stop offset="1" stop-color="#267b8d"/></linearGradient></defs>',
    '<circle cx="180" cy="108" r="82" fill="none" stroke="#2e5b5b" stroke-width="15"/>',
    '<circle cx="180" cy="108" r="90" fill="none" stroke="rgba(107,214,202,.13)" stroke-width="1"/>',
    '<text x="180" y="11" text-anchor="middle" style="fill:#8aa8a1;font-size:8px;letter-spacing:.08em">主磁场 N → S</text>',
    '<rect x="92" y="77" width="29" height="62" rx="11" fill="url(#poleN)" stroke="rgba(255,225,205,.38)" stroke-width="1"/>',
    '<rect x="239" y="77" width="29" height="62" rx="11" fill="url(#poleS)" stroke="rgba(185,238,238,.3)" stroke-width="1"/>',
    '<text x="106.5" y="113" text-anchor="middle" style="fill:#321b14;font-family:var(--serif);font-size:16px;font-weight:800">N</text>',
    '<text x="253.5" y="113" text-anchor="middle" style="fill:#0b262d;font-family:var(--serif);font-size:16px;font-weight:800">S</text>',
    '<g id="rotorGroup" transform="rotate(0 180 108)">',
    '<circle cx="180" cy="108" r="50" fill="url(#motorCore)" stroke="#63c7be" stroke-width="1.8"/>',
    '<circle cx="180" cy="108" r="32" fill="none" stroke="rgba(107,214,202,.13)" stroke-width="1"/>',
    coils,
    '<circle cx="180" cy="108" r="13" fill="#d67a54" stroke="#ffd9bb" stroke-width="1.5"/>',
    '<path d="M180 95.5V120.5" stroke="#743522" stroke-width="1.5" opacity=".8"/>',
    '<circle cx="180" cy="108" r="3.1" fill="#fff2dc"/>',
    '</g>',
    '<circle id="rotorHalo" cx="180" cy="108" r="53" fill="none" stroke="#f29b66" stroke-width="3" opacity="0" style="transition:opacity .25s"/>',
    '<g id="brushSet"><path d="M158 111h8v7h-8zM194 111h8v7h-8z" fill="#a8bcb8"/><rect x="163" y="123" width="11" height="14" rx="2.5" fill="#d5e0db"/><rect x="186" y="123" width="11" height="14" rx="2.5" fill="#d5e0db"/></g>',
    '<text x="180" y="216" text-anchor="middle" style="fill:#89a69f;font-size:8px">换向器 + 电刷：让电枢电流始终朝一个方向出转矩</text>',
    '</svg>',
  ].join('');
}

function buildMotorLab() {
  return [
    '<div class="motor-hero">',
    `<div class="motor-stage"><span class="motor-badge" id="motorBadge">静止</span>${motorSvgHtml()}</div>`,
    '<div class="motor-side">',
    '<div class="motor-reading speed"><span>转速 n</span><strong><span id="motorN">—</span><em>r/min</em></strong></div>',
    '<div class="motor-reading"><span>电枢电流 I</span><strong><span id="motorI">—</span><em>A</em></strong></div>',
    '<div class="motor-reading accent"><span>电磁转矩 T</span><strong><span id="motorT">—</span><em>N·m</em></strong></div>',
    '<div class="motor-reading"><span>反电势 E</span><strong><span id="motorE">—</span><em>V</em></strong></div>',
    '</div>',
    '</div>',
    '<div class="motor-annot"><span><i style="background:#e98162"></i>N 极</span><span><i style="background:#4bb0bb"></i>S 极</span><span><i style="background:#d67a54"></i>电枢绕组</span><span><i style="background:#d5e0db"></i>换向器 / 电刷</span></div>',
    `<div class="lab-controls">${SLIDERS.motor.map((d) => sliderHtml(d, state.lab.motor[d.key])).join('')}</div>`,
    '<div class="polarity-row"><button type="button" class="polarity-button" id="polarityButton"></button><span class="polarity-note">只把电压反接，磁场不变：<br>转矩与转速为何会反向？</span></div>',
    '<div class="lab-insight" id="motorInsight"></div>',
  ].join('');
}

function buildCurveLab() {
  const presets = CURVE_PRESETS.map((p) => `<button type="button" class="preset-button" data-preset="${p.id}">${escapeHtml(p.label)}</button>`).join('');
  return [
    '<div class="chart-head"><div class="chart-title">机械特性 <span>n – T</span></div><div class="chart-legend"><span class="legend-item"><i class="legend-swatch current"></i>当前特性</span><span class="legend-item" data-legend="ghost"><i class="legend-swatch ghost"></i>额定基准</span></div></div>',
    '<svg class="plot" id="curvePlot" viewBox="0 0 420 204" role="img" aria-label="电枢电压控制下的转速-转矩机械特性曲线"></svg>',
    `<div class="preset-row" role="group" aria-label="课堂典型工况">${presets}</div>`,
    `<div class="lab-controls">${SLIDERS.curve.map((d) => sliderHtml(d, state.lab.curve[d.key])).join('')}</div>`,
    '<div class="metric-strip">',
    '<div class="metric cool"><span>理想空载转速 n₀</span><strong id="curveN0">—</strong><em>r/min</em></div>',
    '<div class="metric hot"><span>工作转速 n</span><strong id="curveN">—</strong><em>r/min</em></div>',
    '<div class="metric"><span>转速降 Δn</span><strong id="curveDn">—</strong><em>r/min</em></div>',
    '<div class="metric"><span>电枢电流 I</span><strong id="curveI">—</strong><em>A</em></div>',
    '</div>',
    '<div class="lab-insight" id="curveInsight"></div>',
  ].join('');
}

function buildScopeLab() {
  return [
    '<div class="chart-head"><div class="chart-title">电枢电压阶跃响应 <span>t – n / i</span></div><div class="chart-legend"><span class="legend-item"><i class="legend-swatch speed"></i>转速 n</span><span class="legend-item"><i class="legend-swatch amp"></i>电流 i</span><span class="legend-item"><i class="legend-swatch ghost"></i>基准惯量 J₀</span></div></div>',
    '<div class="scope-wrap"><svg class="plot" id="scopePlot" viewBox="0 0 420 214" role="img" aria-label="不同转动惯量下的转速与电枢电流阶跃响应"></svg></div>',
    `<div class="lab-controls">${SLIDERS.scope.map((d) => sliderHtml(d, state.lab.scope[d.key])).join('')}</div>`,
    '<div class="metric-strip scope-metrics">',
    '<div class="metric cool"><span>机电时间常数 τₘ</span><strong id="scopeTauM">—</strong><em>ms</em></div>',
    '<div class="metric"><span>电气时间常数 τₑ</span><strong id="scopeTauE">—</strong><em>ms</em></div>',
    '<div class="metric gold"><span>升至 63.2% 用时</span><strong id="scopeRise">—</strong><em>ms</em></div>',
    '<div class="metric hot"><span>稳态转速</span><strong id="scopeRpm">—</strong><em>r/min</em></div>',
    '</div>',
    '<div class="lab-insight" id="scopeInsight"></div>',
    '<div class="lab-formula">τ<sub>m</sub> = J R / (K<sub>e</sub> K<sub>t</sub>)　　τ<sub>e</sub> = L / R　　（R = 1.2 Ω，L = 4 mH，Kₑ = Kₜ = 0.08）</div>',
  ].join('');
}

function buildSelectLab() {
  return [
    '<div class="select-hero"><span class="verdict-seal" id="selectSeal">…</span><div class="select-verdict"><strong id="selectHeadline"></strong><span id="selectSummary"></span></div></div>',
    '<div class="duty-bar" aria-label="周期四个阶段占比"><i class="d-accel"></i><i class="d-hold"></i><i class="d-decel"></i><i class="d-rest"></i></div>',
    '<div class="duty-labels"><span>加速 20%</span><span>匀速 20%</span><span>减速 20%</span><span>停歇 40%</span></div>',
    '<div class="torque-cards">',
    '<div class="torque-card"><span>加速峰值</span><strong id="selAccel">—</strong><em>N·m</em></div>',
    '<div class="torque-card"><span>匀速保持</span><strong id="selHold">—</strong><em>N·m</em></div>',
    '<div class="torque-card"><span>减速制动</span><strong id="selDecel">—</strong><em>N·m</em></div>',
    '<div class="torque-card rms"><span>周期有效值</span><strong id="selRms">—</strong><em>N·m · 发热依据</em></div>',
    '</div>',
    '<div class="select-controls">',
    SLIDERS.select.map((d) => sliderHtml(d, state.lab.select[d.key])).join(''),
    '</div>',
    '<div class="candidate-box"><div class="candidate-title"><span>候选电机体检</span><small>可直接改数字，看它能否过关</small></div><div class="candidate-fields">',
    CANDIDATES.map((d) => `<div class="num-field"><label for="cand-${d.key}">${d.label}</label><div><input id="cand-${d.key}" type="number" inputmode="decimal" data-candidate="${d.key}" min="${d.min}" max="${d.max}" step="${d.step}" value="${state.lab.select[d.key]}" aria-label="${d.label}"><span>${d.unit}</span></div></div>`).join(''),
    '</div></div>',
    '<div class="check-list" id="selectChecks"></div>',
    '<div class="lab-insight" id="selectInsight"></div>',
  ].join('');
}

const LAB_BUILDERS = { motor: buildMotorLab, curve: buildCurveLab, scope: buildScopeLab, select: buildSelectLab };

/* ───────────────────────── 实验台：图形绘制 ───────────────────────── */
const clampUnit = (v) => Math.max(0, Math.min(1, v));
const escSvg = escapeHtml;

function niceCeil(raw) {
  if (!(raw > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(raw));
  const f = raw / exp;
  const nice = f <= 1 ? 1 : f <= 1.2 ? 1.2 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10;
  return nice * exp;
}

function drawCurve() {
  const svg = $('curvePlot');
  if (!svg) return;
  const p = state.lab.curve;
  const c = solveCurve(p);
  const base = solveCurve({ U: 220, phi: 1, rAdd: 0, load: p.load });
  const W = 420, H = 204, L = 37, R = 12, T = 13, B = 25;
  const PW = W - L - R, PH = H - T - B;
  const xMax = 120;
  const yMax = Math.max(2000, Math.ceil(c.n0 * 1.06 / 500) * 500);
  const X = (t) => L + PW * clamp(t / xMax, 0, 1);
  const Y = (n) => T + PH * (1 - clamp(n / yMax, 0, 1));
  const P = [];
  // 背景与网格
  P.push(`<rect class="plot-bg" x="${L}" y="${T}" width="${PW}" height="${PH}" rx="6"/>`);
  for (let i = 1; i <= 4; i += 1) {
    const y = T + PH * i / 4;
    P.push(`<line class="grid-line" x1="${L}" y1="${y}" x2="${L + PW}" y2="${y}"/>`);
    P.push(`<text class="tick-label" x="${L - 5}" y="${y + 3}" text-anchor="end">${Math.round(yMax * (1 - i / 4))}</text>`);
    const x = L + PW * i / 4;
    P.push(`<line class="grid-line" x1="${x}" y1="${T}" x2="${x}" y2="${T + PH}"/>`);
    P.push(`<text class="tick-label" x="${x}" y="${T + PH + 13}" text-anchor="middle">${Math.round(xMax * i / 4)}</text>`);
  }
  P.push(`<text class="tick-label" x="${L - 5}" y="${T + PH + 13}" text-anchor="end">0</text>`);
  P.push(`<text class="tick-label" x="${L - 5}" y="${T + 8}" text-anchor="end">${yMax}</text>`);
  P.push(`<line class="axis" x1="${L}" y1="${T}" x2="${L}" y2="${T + PH}"/><line class="axis" x1="${L}" y1="${T + PH}" x2="${L + PW}" y2="${T + PH}"/>`);
  P.push(`<text class="axis-label" x="${L + 6}" y="${T + 11}" style="fill:#83d8cf">n / (r·min⁻¹)</text>`);
  P.push(`<text class="axis-label" x="${L + PW}" y="${H - 3}" text-anchor="end">T / (N·m)</text>`);
  // 基准曲线（额定电压、额定磁通、无串阻）
  const differs = Math.abs(base.n0 - c.n0) > 0.6 || Math.abs(base.stallTorque - c.stallTorque) > 0.1;
  const pathFor = (sol) => {
    if (sol.U <= 1e-9) return '';
    const pts = [];
    const xEnd = Math.min(xMax, sol.stallTorque);
    const segments = 36;
    for (let i = 0; i <= segments; i += 1) {
      const tq = xEnd * i / segments;
      // 直接由电压方程得到该负载转矩下的稳态转速
      const w = Math.max(0, sol.omega0 - sol.R * tq / (sol.K * sol.K));
      pts.push(`${X(tq).toFixed(1)},${Y(w * 60 / (2 * Math.PI)).toFixed(1)}`);
    }
    return pts.join(' ');
  };
  if (differs) {
    const pts = pathFor(base);
    if (pts) P.push(`<polyline class="line-ghost" points="${pts}"/>`);
  }
  const ghostLegend = svg.closest('.chart-head')?.querySelector('[data-legend="ghost"]');
  if (ghostLegend) ghostLegend.style.display = differs ? '' : 'none';
  const pts = pathFor(c);
  if (pts) {
    const first = pts.split(' ')[0];
    P.push(`<polygon points="${first} ${pts} ${X(Math.min(xMax, c.stallTorque)).toFixed(1)},${T + PH} ${L},${T + PH}" fill="url(#curveFill)"/>`);
    P.push(`<polyline class="line-current" points="${pts}"/>`);
  }
  // 理想空载点、工作点、堵转点
  if (c.U > 0) {
    const x0 = X(0), y0 = Y(c.n0);
    P.push(`<circle class="dot-ideal" cx="${x0}" cy="${y0}" r="3.3"/>`);
    if (c.stallTorque <= xMax + 0.01) P.push(`<circle class="dot-stall" cx="${X(c.stallTorque)}" cy="${T + PH}" r="3.2"/>`);
  }
  const opT = clamp(p.load, 0, xMax);
  const ox = X(opT), oy = Y(c.n);
  P.push(`<line class="guide" x1="${L}" y1="${oy.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}"/>`);
  P.push(`<line class="guide" x1="${ox.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${T + PH}"/>`);
  P.push(`<circle class="dot-current" cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="4.3"/>`);
  // 工作点标签贴近但不越界
  const labelText = c.stalled ? '堵转' : `${fmtNum(c.n, 0)} r/min`;
  const labelW = labelText.length * 6.7 + 12;
  const labelX = ox + 8 + labelW > L + PW ? ox - labelW - 5 : ox + 8;
  const labelY = Math.max(T + 3, oy - 19);
  P.push(`<g><rect x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" width="${labelW.toFixed(1)}" height="15" rx="4" fill="rgba(25,58,62,.92)" stroke="rgba(205,235,225,.14)"/><text x="${labelX + 5}" y="${labelY + 10}" style="fill:#ffe1ca;font-size:8.5px">${escSvg(labelText)}</text></g>`);
  svg.innerHTML = `<defs><linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f29b66" stop-opacity=".2"/><stop offset="1" stop-color="#f29b66" stop-opacity="0"/></linearGradient></defs>${P.join('')}`;
}

function drawScope() {
  const svg = $('scopePlot');
  if (!svg) return;
  const p = state.lab.scope;
  const cur = simulateDynamic(p);
  const baseline = simulateDynamic({ ...p, J: DEFAULT_DYNAMIC.J });
  const W = 420, H = 214, L = 39, R = 29, T = 17, B = 27;
  const PW = W - L - R, PH = H - T - B;
  const maxN = Math.max(cur.steadyRpm, baseline.steadyRpm, ...cur.samples.map((s) => s.omega * 60 / (2 * Math.PI)), ...baseline.samples.map((s) => s.omega * 60 / (2 * Math.PI)));
  const maxI = Math.max(cur.peakCurrent, baseline.peakCurrent, 1e-6);
  const nMax = Math.max(60, niceCeil(maxN * 1.06 / 4) * 4);
  const iMax = Math.max(0.1, niceCeil(maxI * 1.08));
  const tMax = cur.tMax;
  const X = (t) => L + PW * clamp(t / tMax, 0, 1);
  const Yn = (n) => T + PH * (1 - clamp(n / nMax, 0, 1));
  const Yi = (i) => T + PH * (1 - clamp(i / iMax, 0, 1));
  const P = [];
  P.push(`<rect class="plot-bg" x="${L}" y="${T}" width="${PW}" height="${PH}" rx="6"/>`);
  for (let i = 1; i <= 4; i += 1) {
    const y = T + PH * i / 4;
    P.push(`<line class="grid-line" x1="${L}" y1="${y}" x2="${L + PW}" y2="${y}"/>`);
    P.push(`<text class="tick-label" x="${L - 5}" y="${y + 3}" text-anchor="end" style="fill:#7bd4cc">${fmtNum(nMax * (1 - i / 4), nMax >= 400 ? 0 : 1)}</text>`);
    P.push(`<text class="tick-label" x="${L + PW + 5}" y="${y + 3}" text-anchor="start" style="fill:#f0b084">${fmtNum(iMax * (1 - i / 4), iMax >= 10 ? 0 : iMax >= 2 ? 1 : 2)}</text>`);
    const x = L + PW * i / 4;
    P.push(`<line class="grid-line" x1="${x}" y1="${T}" x2="${x}" y2="${T + PH}"/>`);
    P.push(`<text class="tick-label" x="${x}" y="${T + PH + 13}" text-anchor="middle">${Math.round(tMax * 1000 * i / 4)}</text>`);
  }
  P.push(`<text class="tick-label" x="${L - 5}" y="${T + PH + 13}" text-anchor="end">0</text>`);
  P.push(`<text class="tick-label" x="${L - 5}" y="${T + 8}" text-anchor="end" style="fill:#7bd4cc">${fmtNum(nMax, nMax >= 400 ? 0 : 1)}</text>`);
  P.push(`<text class="tick-label" x="${L + PW + 5}" y="${T + PH + 13}" text-anchor="start" style="fill:#f0b084">0</text>`);
  P.push(`<line class="axis" x1="${L}" y1="${T}" x2="${L}" y2="${T + PH}"/><line class="axis" x1="${L + PW}" y1="${T}" x2="${L + PW}" y2="${T + PH}"/><line class="axis" x1="${L}" y1="${T + PH}" x2="${L + PW}" y2="${T + PH}"/>`);
  P.push(`<text class="axis-label" x="${L + 5}" y="${T + 9}" style="fill:#6bd6ca">n / (r·min⁻¹)</text>`);
  P.push(`<text class="axis-label" x="${W - 3}" y="${T + 9}" text-anchor="end" style="fill:#f29b66">i / A</text>`);
  P.push(`<text class="axis-label" x="${L + PW}" y="${H - 3}" text-anchor="end">t / ms</text>`);
  const toPoints = (samples, fn) => samples.map((s) => `${X(s.t).toFixed(1)},${fn(s).toFixed(1)}`).join(' ');
  const differs = Math.abs(p.J - DEFAULT_DYNAMIC.J) > 0.001;
  if (differs) P.push(`<polyline class="line-ghost" points="${toPoints(baseline.samples, (s) => Yn(s.omega * 60 / (2 * Math.PI)))}"/>`);
  P.push(`<polyline fill="none" stroke="#6bd6ca" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${toPoints(cur.samples, (s) => Yn(s.omega * 60 / (2 * Math.PI)))}"/>`);
  P.push(`<polyline fill="none" stroke="#f29b66" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${toPoints(cur.samples, (s) => Yi(s.current))}"/>`);
  svg.innerHTML = P.join('');
}

/* ───────────────────────── 实验台：同步读数 ───────────────────────── */
function syncSliders() {
  const mode = state.lab.mode;
  const p = state.lab[mode];
  for (const def of SLIDERS[mode]) {
    const input = $('labBody').querySelector(`input[type="range"][data-param="${def.key}"]`);
    if (!input) continue;
    if (Number(input.value) !== Number(p[def.key])) input.value = p[def.key];
    const pct = clamp((p[def.key] - def.min) / (def.max - def.min) * 100, 0, 100);
    input.style.setProperty('--p', `${pct.toFixed(1)}%`);
    const out = $('labBody').querySelector(`output[data-out="${def.key}"]`);
    if (out) out.innerHTML = `${fmtNum(p[def.key], def.digits)}<small>${def.unit}</small>`;
  }
}

function syncMotor() {
  const p = state.lab.motor;
  const m = solveMotor(p);
  if (!$('motorN')) return;
  $('motorN').textContent = fmtNum(m.omegaRpmSigned, m.stalled ? 0 : 1);
  $('motorI').textContent = fmtNum(m.current, 2);
  $('motorT').textContent = fmtNum(m.torque, 2);
  $('motorE').textContent = fmtNum(m.backEmf, 1);
  const badge = $('motorBadge');
  if (m.stalled) {
    badge.textContent = m.U > 0 ? '堵转 · 转不起来' : '静止 · 没有电压';
    badge.className = 'motor-badge stall';
  } else if (!m.running) {
    badge.textContent = '静止';
    badge.className = 'motor-badge';
  } else {
    badge.textContent = m.direction > 0 ? '电动运行 · 正转' : '电动运行 · 反转';
    badge.className = 'motor-badge';
  }
  const halo = $('rotorHalo');
  if (halo) halo.setAttribute('opacity', String(clamp(Math.abs(m.current) / MOTOR.IN * 0.42, 0, 0.68)));
  const brushSet = $('brushSet');
  if (brushSet) brushSet.setAttribute('opacity', m.U > 0 ? '1' : '0.5');
  const polar = $('polarityButton');
  if (polar) {
    polar.innerHTML = `电枢两端 <b>${p.polarity > 0 ? '+' : '−'} ／ ${p.polarity > 0 ? '−' : '+'}</b> · 点击反接`;
    polar.title = '把电枢电压反接（磁场方向不变）';
  }
  let insight;
  let warn = false;
  if (m.U <= 0) {
    insight = p.load > 0 ? '<b>没有电枢电压，就没有电磁转矩。</b>带着负载时转子会被负载按住，所以转速为 0。' : '<b>电枢没有加电压</b>：电流为 0，电机静止。给电压，看看它为什么不会越转越快。';
    warn = p.load > 0;
  } else if (m.stalled) {
    insight = `<b>⚠ 堵转状态。</b>负载 ${fmtNum(p.load, 1)} N·m 已超过堵转转矩 ${fmtNum(m.stallTorque, 1)} N·m，转子被按住；反电势为 0，电压几乎全加在电枢电阻上，电流达到 ${fmtNum(m.current, 1)} A。`;
    warn = true;
  } else if (m.overRated) {
    insight = `<b>⚠ 电流已超过额定值 41.4 A。</b>当前 ${fmtNum(m.current, 1)} A，电磁转矩 ${fmtNum(m.torque, 2)} N·m。可以短时过载，但不能当作长期工作点。`;
    warn = true;
  } else if (p.load === 0) {
    insight = '<b>理想空载：</b>没有负载转矩，转速升到理想空载转速，电枢电流为 0。<b>改变极性</b>，看看转向怎样变化。';
  } else {
    insight = `<b>转速稳定的原因：</b>电磁转矩 ${fmtNum(m.torque, 2)} N·m 正好与负载平衡；反电势 ${fmtNum(m.backEmf, 1)} V 抵消了大部分电压，只留下 ${fmtNum(m.armatureDrop, 1)} V 产生电流。`;
  }
  const box = $('motorInsight');
  if (box) { box.innerHTML = insight; box.className = `lab-insight${warn ? ' warn' : ''}`; }
}

function syncCurve() {
  const p = state.lab.curve;
  const c = solveCurve(p);
  if (!$('curvePlot')) return;
  $('curveN0').textContent = fmtNum(c.n0, 0);
  $('curveN').textContent = c.stalled ? '0' : fmtNum(c.n, 0);
  $('curveDn').textContent = fmtNum(c.deltaN, 0);
  $('curveI').textContent = fmtNum(c.current, 1);
  for (const b of $('labBody').querySelectorAll('[data-preset]')) {
    const preset = CURVE_PRESETS.find((x) => x.id === b.dataset.preset);
    const active = preset && ['U', 'phi', 'rAdd', 'load'].every((k) => Math.abs(Number(p[k]) - Number(preset.params[k])) < 0.006);
    b.classList.toggle('active', Boolean(active));
  }
  let insight = '';
  let warn = false;
  if (c.U <= 0) {
    insight = '<b>电压为 0：</b>没有反电势，也没有电磁转矩，电机停在原地，工作点落在横轴。';
  } else if (c.stalled) {
    insight = `<b>⚠ 当前负载 ${fmtNum(p.load, 1)} N·m ≥ 堵转转矩 ${fmtNum(c.stallTorque, 1)} N·m：</b>特性曲线与负载没有交点，电机堵转，转速为 0，电流升到 ${fmtNum(c.current, 1)} A。`;
    warn = true;
  } else if (Math.abs(p.U - 220) < 0.01 && Math.abs(p.phi - 1) < 0.001 && p.rAdd === 0) {
    insight = `<b>看斜率：</b>Ra 越小、磁通越强，直线越“硬”。带载后只掉 ${fmtNum(c.deltaN, 0)} r/min：理想空载 ${fmtNum(c.n0, 0)} → 工作转速 ${fmtNum(c.n, 0)} r/min。`;
  } else if (p.phi < 0.999) {
    insight = `<b>弱磁：</b>理想空载转速升到 ${fmtNum(c.n0, 0)} r/min，但同样的 Ra / (Ke Kt Φ²) 让斜率更陡；带同样负载转速只到 ${fmtNum(c.n, 0)} r/min。调压是平移，弱磁是“抬高起点、同时变软”。`;
  } else if (p.rAdd > 0.001) {
    insight = `<b>串电阻：</b>n₀ 仍是 ${fmtNum(c.n0, 0)} r/min，但斜率变陡，带载转速掉到 ${fmtNum(c.n, 0)} r/min。转速下降靠的是 Radd 上多出的压降与铜耗；轻载/空载时几乎看不出差别。`;
  } else if (p.U < 220) {
    insight = `<b>降压调速：</b>机械特性向下平移，n₀ 从 ${fmtNum((220 / c.K) * 60 / (2 * Math.PI), 0)} 降到 ${fmtNum(c.n0, 0)} r/min，斜率不变，带载转速为 ${fmtNum(c.n, 0)} r/min。拖动负载的能力基本保持，这是直流电机调速的常用办法。`;
  } else {
    insight = `<b>观察三个点：</b>青色理想空载点 (0, ${fmtNum(c.n0, 0)})、橙色工作点 (${fmtNum(p.load, 1)}, ${fmtNum(c.n, 0)})、横轴上的堵转点 (${fmtNum(c.stallTorque, 1)}, 0)。改变 U，看看哪个点、哪条线会动。`;
  }
  const box = $('curveInsight');
  if (box) { box.innerHTML = insight; box.className = `lab-insight${warn ? ' warn' : ''}`; }
  drawCurve();
}

function syncScope() {
  const p = state.lab.scope;
  const s = simulateDynamic(p);
  if (!$('scopePlot')) return;
  $('scopeTauM').textContent = fmtNum(s.tauM * 1000, 1);
  $('scopeTauE').textContent = fmtNum(s.tauE * 1000, 2);
  $('scopeRise').textContent = s.riseTime === null ? '—' : fmtNum(s.riseTime * 1000, 1);
  $('scopeRpm').textContent = fmtNum(s.steadyRpm, 0);
  const baseline = simulateDynamic({ ...p, J: DEFAULT_DYNAMIC.J });
  let insight = '';
  let warn = false;
  if (s.steadyRpm < 1) {
    insight = '<b>电机没有转起来。</b>电磁转矩不足以克服负载，转速停在 0，电流最终也归零——反电势没有建立。增大阶跃电压或减小负载再试试。';
    warn = true;
  } else if (p.J > DEFAULT_DYNAMIC.J + 0.001) {
    insight = `<b>惯量增加到 ${fmtNum(p.J, 1)} kg·cm²：</b>τm 从 ${fmtNum(baseline.tauM * 1000, 1)} ms 增到 ${fmtNum(s.tauM * 1000, 1)} ms，上升时间从 ${fmtNum(baseline.riseTime * 1000, 1)} ms 拉长到 ${fmtNum(s.riseTime * 1000, 1)} ms；但稳态转速仍是 ${fmtNum(s.steadyRpm, 0)} r/min。惯量拖慢的是过渡过程，不改变最终的电压平衡。`;
  } else if (p.J < DEFAULT_DYNAMIC.J - 0.001) {
    insight = `<b>惯量减小到 ${fmtNum(p.J, 1)} kg·cm²：</b>τm 从 ${fmtNum(baseline.tauM * 1000, 1)} ms 缩到 ${fmtNum(s.tauM * 1000, 1)} ms，升到 63.2% 只需 ${fmtNum(s.riseTime * 1000, 1)} ms，最快也快不过这根虚线（基准 J₀ = 2.0）。`;
  } else {
    insight = `<b>先看电压差，再看转速：</b>阶跃瞬间电流冲到起始值 ${fmtNum(s.startingCurrent, 1)} A，随后随反电势建立而下降；转速按 τm 缓慢上升。J 改变 τm，U 改变最终的稳态转速。`;
  }
  const box = $('scopeInsight');
  if (box) { box.innerHTML = insight; box.className = `lab-insight${warn ? ' warn' : ''}`; }
  drawScope();
}

function syncSelect() {
  const p = state.lab.select;
  const s = solveSelection(p);
  if (!$('selectSeal')) return;
  for (const def of CANDIDATES) {
    const input = $(`cand-${def.key}`);
    if (input && document.activeElement !== input) input.value = p[def.key];
  }
  $('selAccel').textContent = fmtNum(s.torqueAccel, 3);
  $('selHold').textContent = fmtNum(s.torqueHold, 3);
  $('selDecel').textContent = fmtNum(s.torqueDecel, 3);
  $('selRms').textContent = fmtNum(s.torqueRms, 3);
  $('selectSeal').textContent = s.pass ? '✓' : '!';
  $('selectSeal').className = `verdict-seal ${s.pass ? 'pass' : 'fail'}`;
  const missing = [];
  if (!s.checks.ratedTorque) missing.push('额定转矩不足以承受周期有效值');
  if (!s.checks.maxTorque) missing.push('最大转矩不足以覆盖峰值需求');
  if (!s.checks.ratedSpeed) missing.push('额定转速低于任务最高转速');
  $('selectHeadline').textContent = s.pass ? '三项校验通过，这台电机可以胜任' : `这台电机还不能胜任：${missing.length} 项不通过`;
  $('selectSummary').innerHTML = s.pass
    ? `<b>周期有效值 ${fmtNum(s.torqueRms, 3)} N·m</b> 低于额定转矩 ${fmtNum(p.ratedTorque, 2)} N·m；峰值 ${fmtNum(s.peakTorque, 3)} N·m 也在最大转矩 ${fmtNum(p.maxTorque, 2)} N·m 以内。`
    : `当前周期需要有效值 <b>${fmtNum(s.torqueRms, 3)} N·m</b>、峰值 <b>${fmtNum(s.peakTorque, 3)} N·m</b>、最高 ${fmtNum(p.nL, 0)} r/min。`;
  const row = (ok, title, detail) => `<div class="check-row"><span class="check-mark ${ok ? 'ok' : 'no'}">${ok ? '✓' : '×'}</span><div><b>${title}</b><small>${detail}</small></div></div>`;
  $('selectChecks').innerHTML = [
    row(s.checks.ratedTorque, `发热校验：额定转矩 ${fmtNum(p.ratedTorque, 2)} N·m ${s.checks.ratedTorque ? '≥' : '<'} 周期有效值 ${fmtNum(s.torqueRms, 3)} N·m`, `负载率 ${fmtNum(s.ratedLoad, 1)}% · ${s.checks.ratedTorque ? `余量 ${fmtNum(p.ratedTorque - s.torqueRms, 3)} N·m` : `还差 ${fmtNum(s.torqueRms - p.ratedTorque, 3)} N·m`}`),
    row(s.checks.maxTorque, `瞬时过载：最大转矩 ${fmtNum(p.maxTorque, 2)} N·m ${s.checks.maxTorque ? '≥' : '<'} 峰值需求 ${fmtNum(s.peakTorque, 3)} N·m`, `负载率 ${fmtNum(s.ratedPeak, 1)}% · ${s.checks.maxTorque ? `余量 ${fmtNum(p.maxTorque - s.peakTorque, 3)} N·m` : `还差 ${fmtNum(s.peakTorque - p.maxTorque, 3)} N·m`}`),
    row(s.checks.ratedSpeed, `转速范围：额定转速 ${fmtNum(p.ratedSpeed, 0)} r/min ${s.checks.ratedSpeed ? '≥' : '<'} 任务最高 ${fmtNum(p.nL, 0)} r/min`, s.checks.ratedSpeed ? `高出 ${fmtNum(p.ratedSpeed - p.nL, 0)} r/min，还没碰上限` : `低 ${fmtNum(p.nL - p.ratedSpeed, 0)} r/min，不能只看最大转矩`),
  ].join('');
  let insight;
  let warn = false;
  if (s.pass) {
    insight = '<b>记住分工：</b>有效值决定“会不会太热”，最大值决定“加/减速带不带得动”，额定转速决定“够不够快”。通过的是这道题设定的周期与三项校验。';
  } else if (!s.checks.ratedTorque && !s.checks.maxTorque) {
    insight = '<b>两个转矩都不够。</b>先看周期有效值：减小负载/惯量，或把周期放慢（加速度会降）。再单独检查短时加速的峰值——它不能用有效值代替。';
    warn = true;
  } else if (!s.checks.ratedTorque) {
    insight = '<b>先看发热：</b>周期有效值超过了额定转矩。尝试把负载或惯量调小，或换额定转矩更大的电机；注意最大转矩够不等于长期不过热。';
    warn = true;
  } else if (!s.checks.maxTorque) {
    insight = '<b>先看瞬时：</b>加速或制动时需要的峰值转矩超过了电机最大转矩。可减小惯量、延长加速时间（增大周期）或换最大转矩更大的电机。';
    warn = true;
  } else {
    insight = '<b>问题在转速：</b>转矩够了，但额定转速赶不上任务最高转速。换更高转速的电机，或在减速比上想办法——别把“最大转矩够”当成“转速也够”。';
    warn = true;
  }
  const box = $('selectInsight');
  if (box) { box.innerHTML = insight; box.className = `lab-insight${warn ? ' warn' : ''}`; }
}

function syncLab() {
  if (!state || !state.lab || !$('labBody').children.length) return;
  syncSliders();
  const mode = state.lab.mode;
  if (mode === 'motor') syncMotor();
  else if (mode === 'curve') syncCurve();
  else if (mode === 'scope') syncScope();
  else if (mode === 'select') syncSelect();
}

function updateLabTabs() {
  for (const btn of $('labTabs').querySelectorAll('button')) {
    const selected = btn.dataset.mode === state.lab.mode;
    btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    btn.tabIndex = selected ? 0 : -1;
  }
}

function renderLab() {
  if (!state) return;
  const hasLab = state.kind === 'motor' && !!state.lab;
  $('app').classList.toggle('is-generic', !hasLab);
  $('labPane').hidden = !hasLab;
  if (!hasLab) return;
  const mode = state.lab.mode;
  updateLabTabs();
  if (ui.labMode !== mode || !$('labBody').children.length) {
    ui.labMode = mode;
    $('labBody').innerHTML = LAB_BUILDERS[mode]();
    $('labScroll').scrollTop = 0;
    // 重新挂载动画：实验台从新的模式进入
    const body = $('labBody');
    body.style.animation = 'none';
    void body.offsetWidth;
    body.style.animation = '';
  }
  syncLab();
}

/* ───────────────────────── 电机转子动画 ───────────────────────── */
function motorFrame(now) {
  if (state && state.lab && state.lab.mode === 'motor') {
    const group = $('rotorGroup');
    if (group) {
      const m = solveMotor(state.lab.motor);
      const target = ui.reducedMotion ? 0 : clamp(m.omegaRpmSigned * 0.36, -1080, 1080);
      if (!ui.motor.last) ui.motor.last = now;
      const dt = Math.min(0.05, Math.max(0, (now - ui.motor.last) / 1000));
      ui.motor.last = now;
      ui.motor.vel += (target - ui.motor.vel) * Math.min(1, dt * 4.5);
      if (Math.abs(ui.motor.vel) < 0.02 && Math.abs(target) < 0.02) ui.motor.vel = 0;
      ui.motor.angle = (ui.motor.angle + ui.motor.vel * dt) % 360;
      group.setAttribute('transform', `rotate(${ui.motor.angle.toFixed(2)} 180 108)`);
    }
  } else {
    ui.motor.last = 0;
    ui.motor.vel = 0;
  }
  requestAnimationFrame(motorFrame);
}

/* ───────────────────────── 状态与网络 ───────────────────────── */
function setConnection(ok) {
  const live = $('boardLive');
  if (!state) return;
  if (!ok) {
    live.className = 'board-live offline';
    live.querySelector('span').textContent = '连接中断 · 重试中';
  } else {
    renderHeader();
    const b = state.board;
    live.className = `board-live ${b.author === 'ai' ? 'ai' : ''}`;
    live.querySelector('span').textContent = b.author === 'ai' ? 'AI 实时共写' : '预置样稿';
  }
}

function setState(next, force = false) {
  if (!next) return;
  const switched = state && (next.courseId !== state.courseId || next.kind !== state.kind);
  if (switched) resetUiForCourse();
  if (state && !switched && !force && next.version <= state.version) return;
  state = next;
  renderHeader();
  renderBoard();
  renderNotes();
  renderQuiz();
  renderLab();
  if (ui.mapOpen) renderMap();
}

function resetUiForCourse() {
  ui.boardSig = null;
  ui.notesSig = null;
  ui.quizSig = null;
  ui.quizId = null;
  ui.hintOpen = false;
  ui.quizPending = false;
  ui.labMode = null;
  ui.selectedConcept = null;
  ui.mapOpen = false;
  $('labBody').innerHTML = '';
  $('notesMount').innerHTML = '';
  $('quizMount').innerHTML = '';
  $('mapModal').hidden = true;
  document.body.style.overflow = '';
}

async function requestAction(body) {
  let res;
  try {
    res = await fetch('api/action', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error('连不上课堂服务，请稍后重试');
  }
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !data || !data.ok) throw new Error(data?.error || '操作没有成功');
  return data;
}

async function refresh(force = false) {
  if (!force && (labInFlight || pendingLab || actionInFlight)) return;
  try {
    const res = await fetch('api/state', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error('bad status');
    const data = await res.json();
    if (!data?.ok || !data.state) throw new Error('bad payload');
    if (!force && (labInFlight || pendingLab || actionInFlight)) return;
    setConnection(true);
    const isNew = !state || data.state.courseId !== state.courseId || data.state.kind !== state.kind || data.state.version > state.version;
    if (isNew) setState(data.state, force || !state);
  } catch {
    setConnection(false);
  }
}

async function flushLab() {
  labFlushTimer = null;
  if (labInFlight || !pendingLab) return;
  const req = pendingLab;
  pendingLab = null;
  labInFlight = true;
  try {
    const data = await requestAction({ type: 'lab.update', mode: req.mode, params: req.params });
    if (pendingLab || actionInFlight) {
      // 还有没发出去的滑块改动：保留本地乐观值，只把版本号对齐。
      if (data.state.version > state.version) state.version = data.state.version;
    } else if (data.state.version >= state.version) {
      setState(data.state, data.state.version === state.version);
    }
  } catch (err) {
    showToast(err.message);
    await refresh(true);
  } finally {
    labInFlight = false;
    if (pendingLab) labFlushTimer = setTimeout(flushLab, 60);
  }
}

function queueLabUpdate(mode, key, value) {
  if (!pendingLab || pendingLab.mode !== mode) pendingLab = { mode, params: {} };
  pendingLab.params[key] = value;
  clearTimeout(labFlushTimer);
  labFlushTimer = setTimeout(flushLab, 70);
}

async function runAction(body) {
  if (actionInFlight) return;
  actionInFlight = true;
  try {
    const data = await requestAction(body);
    setConnection(true);
    if (!pendingLab && !labInFlight) setState(data.state, true);
    else if (data.state.version > state.version) state.version = data.state.version;
  } catch (err) {
    showToast(err.message);
    await refresh(true);
  } finally {
    actionInFlight = false;
  }
}

/* ───────────────────────── 用户交互 ───────────────────────── */
$('mapButton').addEventListener('click', () => openMap());
$('mapModal').addEventListener('click', (event) => {
  if (event.target.closest('[data-close-map]')) closeMap();
});
$('mapContent').addEventListener('click', async (event) => {
  if (!state || actionInFlight) return;
  const courseBtn = event.target.closest('[data-course-select]');
  if (courseBtn) {
    const id = courseBtn.dataset.courseSelect;
    if (id === state.courseId) return;
    await runAction({ type: 'course.select', courseId: id });
    const now = state.courses?.find((c) => c.active);
    showToast(`已切到《${now?.title || '新课程'}》`);
    return;
  }
  const pageBtn = event.target.closest('[data-map-page]');
  if (pageBtn) {
    const page = state.nav?.pages.find((p) => p.id === pageBtn.dataset.mapPage);
    closeMap();
    if (!page) return;
    if (page.current) { showToast(`你正在这一页：${page.title}`); return; }
    await runAction({ type: 'page.go', pageId: page.id });
    showToast(`回到第 ${page.index} 页《${page.title}》`);
    return;
  }
  const conceptBtn = event.target.closest('[data-concept-id]');
  if (conceptBtn) {
    const concept = state.concepts.find((c) => c.id === conceptBtn.dataset.conceptId);
    if (!concept) return;
    const target = pageTargetForConcept(concept);
    if (target) {
      closeMap();
      if (target.page.current) { showToast(`这一页正在讲：${concept.label}`); return; }
      await runAction({ type: 'page.go', pageId: target.page.id });
      showToast(`回看第 ${target.page.index} 页：${concept.label}`);
      return;
    }
    // 没有对应页也不是“点了没反应”：展开这个知识点的现状、证据和下一步。
    ui.selectedConcept = ui.selectedConcept === concept.id ? null : concept.id;
    renderMap();
  }
});
$('pageNav').addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-nav]');
  if (!btn || !state || btn.disabled || actionInFlight) return;
  const act = btn.dataset.nav;
  if (act === 'directory') { openMap('atlasPages'); return; }
  if (act === 'back') await runAction({ type: 'page.back' });
  else if (act === 'forward') await runAction({ type: 'page.forward' });
  else if (act === 'go' && btn.dataset.pageId) await runAction({ type: 'page.go', pageId: btn.dataset.pageId });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && ui.mapOpen) closeMap();
});
$('resetDemo').addEventListener('click', async () => {
  const kind = state?.kind;
  closeMap();
  await runAction({ type: 'demo.reset' });
  showToast(kind === 'motor' ? '已回到预置样稿' : '已清空学习证据，课程页仍保留');
});
$('stageRail').addEventListener('click', (event) => {
  if (event.target.closest('[data-open-map]')) openMap();
});

$('labTabs').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-mode]');
  if (!btn || !state || !state.lab || btn.dataset.mode === state.lab.mode) return;
  runAction({ type: 'lab.mode', mode: btn.dataset.mode });
});
$('labTabs').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  const btns = [...$('labTabs').querySelectorAll('button')];
  const i = btns.indexOf(document.activeElement);
  if (i < 0) return;
  event.preventDefault();
  const next = btns[(i + (event.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length];
  next.focus();
  next.click();
});

$('labBody').addEventListener('input', (event) => {
  const el = event.target;
  if (!state || !state.lab || !(el instanceof HTMLInputElement)) return;
  if (el.type === 'range' && el.dataset.param) {
    const mode = state.lab.mode;
    const key = el.dataset.param;
    const value = Number(el.value);
    if (!Number.isFinite(value)) return;
    state.lab[mode][key] = value;
    queueLabUpdate(mode, key, value);
    syncLab();
  }
});
$('labBody').addEventListener('change', (event) => {
  const el = event.target;
  if (!state || !state.lab || !(el instanceof HTMLInputElement)) return;
  if (el.dataset.candidate) {
    const key = el.dataset.candidate;
    const value = Number(el.value);
    if (!Number.isFinite(value)) { syncLab(); return; }
    state.lab.select[key] = value;
    queueLabUpdate('select', key, value);
    syncLab();
  }
});
$('labBody').addEventListener('click', (event) => {
  if (!state || !state.lab) return;
  const preset = event.target.closest('[data-preset]');
  if (preset) { runAction({ type: 'lab.preset', preset: preset.dataset.preset }); return; }
  if (event.target.closest('#polarityButton')) {
    const next = state.lab.motor.polarity < 0 ? 1 : -1;
    state.lab.motor.polarity = next;
    queueLabUpdate('motor', 'polarity', next);
    syncLab();
  }
});

// ── 共写白板：学习者亲手写的便签 ──────────────────────────
const noteInput = $('noteInput');
const updateNoteCounter = () => { $('noteCounter').textContent = `${noteInput.value.length}/240`; };
noteInput.addEventListener('input', updateNoteCounter);
noteInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    $('noteForm').requestSubmit();
  }
});
$('noteForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state || actionInFlight) return;
  const text = noteInput.value.trim();
  if (!text) { showToast('先写下一句话，再放到白板上'); noteInput.focus(); return; }
  actionInFlight = true;
  $('noteSend').disabled = true;
  try {
    const data = await requestAction({ type: 'note.add', text });
    setConnection(true);
    setState(data.state, true);
    noteInput.value = '';
    updateNoteCounter();
    const cards = $('notesMount').querySelectorAll('.learner-note');
    const last = cards[cards.length - 1];
    if (last) last.scrollIntoView({ block: 'nearest', behavior: ui.reducedMotion ? 'auto' : 'smooth' });
    showToast('已写到白板。现在可以告诉老师你的想法，或在对话里提问');
  } catch (err) {
    showToast(err.message);
  } finally {
    actionInFlight = false;
    $('noteSend').disabled = false;
    noteInput.focus();
  }
});
$('notesMount').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-remove-note]');
  if (!btn || actionInFlight) return;
  runAction({ type: 'note.remove', id: btn.dataset.removeNote });
});

$('quizMount').addEventListener('click', async (event) => {
  if (!state) return;
  if (event.target.closest('#hintToggle')) {
    ui.hintOpen = !ui.hintOpen;
    renderQuiz(true);
    return;
  }
  const btn = event.target.closest('[data-answer]');
  if (!btn || ui.quizPending || !state.quiz || state.quiz.selected !== null) return;
  const index = Number(btn.dataset.answer);
  ui.quizPending = true;
  renderQuiz(true);
  try {
    const data = await requestAction({ type: 'quiz.answer', quizId: state.quiz.id, index });
    ui.quizPending = false;
    setState(data.state, true);
  } catch (err) {
    ui.quizPending = false;
    showToast(err.message);
    renderQuiz(true);
    await refresh(true);
  }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });

async function boot() {
  await refresh(true);
  if (!state) setConnection(false);
  requestAnimationFrame(motorFrame);
  setInterval(() => refresh(), 850);
}
boot();
