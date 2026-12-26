// 课堂状态与规则：白板、实验台、随堂题、学习地图。
// 宿主工具和 HTTP 路由都改这一份状态；浏览器只通过 JSON API 读写。

import {
  STAGES, CONCEPTS, STATUS_LABELS, LAB_MODES,
  DEFAULT_MOTOR, DEFAULT_CURVE, DEFAULT_DYNAMIC, SELECT_DEFAULTS,
  telemetry, clamp,
} from './engine.js';

const STAGE_KICKER = (stage) => {
  const s = STAGES.find((x) => x.id === stage) || STAGES[1];
  return `第 ${String(s.id).padStart(2, '0')} 幕 · ${s.label}`;
};

const SEED_QUESTION = {
  id: 'sample-q1',
  question: '把电枢电压突然从 220 V 降到 110 V，负载转矩保持不变。电枢电流会怎样？',
  options: [
    '立即减半，然后稳定在新的值',
    '先变小，随后回升到接近 41 A',
    '先变大，等转速降下来再变小',
  ],
  correctIndex: 1,
  hint: '电流紧跟的是电压差 (U − E_a)。转速能在一瞬间突变吗？',
  explanation: '电压落下来的瞬间，转速和反电势还来不及变，所以电枢电流先减小。转速下降以后反电势跟着变小，电流又回升；当电磁转矩重新等于 53.77 N·m 的负载转矩时，电流回到约 41.4 A，转速约 687 r/min。',
};

const SEED_BOARD = {
  kicker: '第 02 幕 · 转矩与反电势',
  title: '它为什么不会越转越快？',
  lead: '给电枢接上 220 V，电机先猛冲一下，随后停在一个转速上。拉住它的不只有摩擦，还有一个它自己“发出来”的电压——反电势。',
  blocks: [
    {
      type: 'formulas',
      items: ['U = E_a + R_a I_a', 'E_a = K_e Φ ω', 'T_em = K_t Φ I_a'],
    },
    {
      type: 'callout', tone: 'key', title: '一条会自己踩刹车的反馈链',
      text: '转速 ω ↑ → 反电势 E_a ↑ → 有效电压 (U − E_a) ↓ → 电流 I_a ↓ → 转矩 T_em ↓，直到与负载平衡。',
    },
  ],
};

export function createInitialState() {
  const now = Date.now();
  const state = {
    version: 1,
    updatedAt: now,
    courseId: 'dc-motor',
    kind: 'motor',
    title: '直流电机',
    subtitle: 'AI 共写白板 · 亲手做实验 · 看见自己的理解',
    sources: ['自动控制实践 1 · 第 3、4、5 章：直流电机的原理、特性、动特性与选择'],
    stages: structuredClone(STAGES),
    concepts: structuredClone(CONCEPTS),
    createdAt: now,
    pageSeq: 1,
    pages: [],
    currentPageId: null,
    history: [],
    historyIndex: -1,
    stage: 2,
    board: {
      ...structuredClone(SEED_BOARD),
      revision: 1,
      author: 'sample',
      updatedAt: now,
    },
    lab: {
      mode: 'curve',
      motor: { ...DEFAULT_MOTOR },
      curve: { ...DEFAULT_CURVE },
      scope: { ...DEFAULT_DYNAMIC },
      select: { ...SELECT_DEFAULTS },
    },
    quiz: { ...structuredClone(SEED_QUESTION), selected: null, answeredAt: null },
    progress: Object.fromEntries(CONCEPTS.map((c) => [c.id, {
      status: ({ c1: 'seen', c2: 'seen', c4: 'seen' })[c.id] || 'untouched',
      note: '',
      updatedAt: null,
      source: 'sample',
    }])),
    // 学习者是白板的另一位作者：这些便签由学习者亲手写入，AI 换板时不清除。
    notes: [],
    events: [],
  };
  const first = capturePage(state, { id: 'm-seed', createdAt: now });
  state.pages.push(first);
  state.currentPageId = first.id;
  state.history.push(first.id);
  state.historyIndex = 0;
  return state;
}

function bump(state, kind, detail = '') {
  state.version += 1;
  state.updatedAt = Date.now();
  state.events.push({ at: state.updatedAt, kind, detail: String(detail).slice(0, 160) });
  if (state.events.length > 30) state.events.splice(0, state.events.length - 30);
  syncActivePage(state);
}

/* ───────────────────────── 书页：旧址可回访 ─────────────────────────
 * state 顶层的 stage / board / quiz / lab 永远表示“当前正在看的那一页”；
 * pages 保存每一页的完整快照。学习者的便签与学习地图属于整门课，不随翻页丢失。 */
function capturePage(state, meta = {}) {
  const at = meta.createdAt || Date.now();
  return {
    id: meta.id || `page-${meta.seq || state.pageSeq || 1}`,
    stage: state.stage,
    board: structuredClone(state.board),
    quiz: structuredClone(state.quiz ?? null),
    lab: state.lab ? structuredClone(state.lab) : null,
    conceptIds: Array.isArray(meta.conceptIds) ? [...meta.conceptIds] : [],
    createdAt: at,
    updatedAt: at,
  };
}

export function ensurePages(state) {
  if (!Array.isArray(state.pages)) state.pages = [];
  if (!Number.isInteger(state.pageSeq)) state.pageSeq = state.pages.length + 1;
  if (!Array.isArray(state.history)) state.history = [];
  if (!state.pages.length || !state.pages.some((p) => p.id === state.currentPageId)) {
    const first = capturePage(state, { id: state.pages.length ? `page-${state.pageSeq}` : 'page-1', seq: state.pageSeq });
    state.pageSeq = Math.max(state.pageSeq, state.pages.length + 1) + 1;
    state.pages.push(first);
    state.currentPageId = first.id;
    state.history = [first.id];
    state.historyIndex = 0;
  }
  if (!Number.isInteger(state.historyIndex) || state.historyIndex < 0) state.historyIndex = state.history.length - 1;
  if (!state.history.length) { state.history = [state.currentPageId]; state.historyIndex = 0; }
  return state;
}

function syncActivePage(state) {
  if (!Array.isArray(state.pages) || !state.currentPageId) return;
  const page = state.pages.find((p) => p.id === state.currentPageId);
  if (!page) return;
  page.stage = state.stage;
  page.board = structuredClone(state.board);
  page.quiz = structuredClone(state.quiz ?? null);
  if (state.lab) page.lab = structuredClone(state.lab);
  page.updatedAt = Date.now();
}

function loadPage(state, page) {
  state.currentPageId = page.id;
  state.stage = page.stage;
  state.board = structuredClone(page.board);
  state.quiz = structuredClone(page.quiz ?? null);
  if (page.lab) state.lab = structuredClone(page.lab);
}

/** 在浏览历史末尾记一笔；从旧页分叉出新页时丢弃原来的前进分支。 */
function recordVisit(state, pageId) {
  if (state.history[state.historyIndex] === pageId) return;
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(pageId);
  if (state.history.length > 80) state.history.splice(0, state.history.length - 80);
  state.historyIndex = state.history.length - 1;
}

/** 翻到某页（push）或沿浏览历史后退/前进（back/forward）。返回真实页码信息。 */
export function navigatePage(state, args = {}) {
  ensurePages(state);
  const dir = args.direction || 'push';
  let targetId = state.currentPageId;
  if (dir === 'back') {
    if (state.historyIndex <= 0) return { changed: false, reason: '已经是最早的浏览记录' };
    targetId = state.history[state.historyIndex - 1];
  } else if (dir === 'forward') {
    if (state.historyIndex >= state.history.length - 1) return { changed: false, reason: '已经是最新的浏览记录' };
    targetId = state.history[state.historyIndex + 1];
  } else if (dir === 'push') {
    targetId = String(args.pageId || '');
  } else throw new Error('未知翻页方向');
  const target = state.pages.find((p) => p.id === targetId);
  if (!target) throw new Error('这一页不存在，可能已被重置');
  if (target.id === state.currentPageId) return { changed: false, pageId: target.id };
  syncActivePage(state);
  if (dir === 'back') state.historyIndex -= 1;
  else if (dir === 'forward') state.historyIndex += 1;
  else recordVisit(state, target.id);
  loadPage(state, target);
  bump(state, dir === 'push' ? 'ui.page.go' : `ui.page.${dir}`, `${target.id} ${target.board.title || ''}`.trim());
  return { changed: true, pageId: target.id };
}

const txt = (value, max = 1600) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const stringItems = (value, maxItems = 8, maxLen = 360) => (
  Array.isArray(value) ? value.map((x) => txt(x, maxLen)).filter(Boolean).slice(0, maxItems) : []
);

const BLOCK_TYPES = new Set(['lead', 'formula', 'formulas', 'points', 'steps', 'callout', 'compare', 'note', 'code', 'table']);

export function normalizeBlocks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).map((item) => {
    if (!item || typeof item !== 'object') return null;
    const type = txt(item.type, 24);
    if (!BLOCK_TYPES.has(type)) return null;
    if (type === 'lead') return { type, text: txt(item.text) };
    if (type === 'note') return { type, text: txt(item.text) };
    if (type === 'formula') return { type, text: txt(item.text, 240), caption: txt(item.caption, 100) };
    if (type === 'formulas') return { type, items: stringItems(item.items, 4, 100) };
    if (type === 'code') {
      return { type, title: txt(item.title, 100), language: txt(item.language, 24), text: txt(item.text, 6000) };
    }
    if (type === 'table') {
      const headers = stringItems(item.headers, 6, 80);
      const rows = Array.isArray(item.rows)
        ? item.rows.slice(0, 14).map((r) => stringItems(r, 6, 220)).filter((r) => r.some(Boolean))
        : [];
      return { type, title: txt(item.title, 100), headers, rows };
    }
    if (type === 'points' || type === 'steps') {
      return { type, title: txt(item.title, 100), items: stringItems(item.items, 8, 420) };
    }
    if (type === 'callout') {
      const tone = ['key', 'warn', 'tip'].includes(item.tone) ? item.tone : 'key';
      return { type, tone, title: txt(item.title, 90), text: txt(item.text, 1000) };
    }
    return {
      type: 'compare',
      leftTitle: txt(item.leftTitle, 60), leftText: txt(item.leftText, 420),
      rightTitle: txt(item.rightTitle, 60), rightText: txt(item.rightText, 420),
    };
  }).filter((b) => {
    if (!b) return false;
    if (b.type === 'formulas') return b.items.length > 0;
    if (b.type === 'points' || b.type === 'steps') return b.items.length > 0;
    if (b.type === 'compare') return Boolean(b.leftText || b.rightText);
    if (b.type === 'formula') return Boolean(b.text);
    if (b.type === 'callout') return Boolean(b.text);
    if (b.type === 'code') return Boolean(b.text);
    if (b.type === 'table') return b.headers.length > 0 || b.rows.length > 0;
    return Boolean(b.text);
  });
}

export function setBoard(state, args = {}) {
  const action = args.action || 'show';
  if (action === 'clear') {
    state.board = { kicker: STAGE_KICKER(state.stage), title: '', lead: '', blocks: [], revision: state.board.revision + 1, author: 'ai', updatedAt: Date.now() };
    state.quiz = null;
    bump(state, 'board.clear');
    return { ok: true, board: state.board };
  }
  if (action !== 'show') throw new Error('motor_whiteboard 的 action 只能是 show 或 clear');
  const blocks = normalizeBlocks(args.blocks);
  const title = txt(args.title, 120);
  if (!title && blocks.length === 0) throw new Error('白板需要 title 或 blocks 至少一项');
  const requestedStage = Number(args.stage);
  if (Number.isInteger(requestedStage) && requestedStage >= 1 && requestedStage <= STAGES.length) state.stage = requestedStage;
  const stageChanged = Number.isInteger(requestedStage) && requestedStage >= 1 && requestedStage <= STAGES.length;
  state.board = {
    kicker: txt(args.kicker, 80) || STAGE_KICKER(state.stage),
    title: title || state.board.title,
    lead: txt(args.lead, 900),
    blocks,
    revision: state.board.revision + 1,
    author: 'ai',
    updatedAt: Date.now(),
  };
  if (!args.keepQuiz) state.quiz = null;
  // 电机课堂的每次 show 都成为一张可回访的新页；旧页与旧随堂题留在原处。
  // 学习者的便签、学习地图仍然属于整门课，不因翻页或新页被冲掉。
  ensurePages(state);
  const pageId = `m-${state.pageSeq}`;
  state.pageSeq += 1;
  const page = capturePage(state, { id: pageId, conceptIds: Array.isArray(args.conceptIds) ? args.conceptIds : [] });
  state.pages.push(page);
  state.currentPageId = page.id;
  recordVisit(state, page.id);
  bump(state, 'board.show', `stage=${state.stage}; blocks=${blocks.length}; revision=${state.board.revision}; page=${page.id}`);
  return { ok: true, board: state.board, page };
}

const LAB_RANGES = {
  motor: { U: [0, 240], phi: [0.5, 1.2], rAdd: [0, 4], load: [0, 110], polarity: [-1, 1] },
  curve: { U: [0, 240], phi: [0.5, 1.2], rAdd: [0, 4], load: [0, 110] },
  scope: { U: [0, 36], J: [0.8, 8], load: [0, 1.2] },
  select: {
    TL: [0.05, 1], J: [0.2, 8], nL: [300, 3000], Tcycle: [50, 400],
    ratedTorque: [0.1, 3], maxTorque: [0.2, 6], ratedSpeed: [500, 6000],
  },
};

function sanitizeParams(mode, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return {};
  const out = {};
  for (const [key, [lo, hi]] of Object.entries(LAB_RANGES[mode])) {
    if (!(key in patch)) continue;
    const n = Number(patch[key]);
    if (!Number.isFinite(n)) continue;
    out[key] = key === 'polarity' ? (n < 0 ? -1 : 1) : clamp(n, lo, hi);
  }
  return out;
}

export function setLab(state, args = {}) {
  const action = args.action || 'set';
  if (action === 'read') return { ok: true, snapshot: snapshot(state) };
  if (action !== 'set') throw new Error('motor_lab 的 action 只能是 set 或 read');
  const mode = args.mode === undefined ? state.lab.mode : String(args.mode);
  if (!(mode in LAB_RANGES)) throw new Error(`未知的实验台模式：${mode}。可选 motor / curve / scope / select`);
  state.lab.mode = mode;
  const patch = sanitizeParams(mode, args.params);
  Object.assign(state.lab[mode], patch);
  bump(state, 'lab.set', `${mode} ${JSON.stringify(patch)}`);
  return {
    ok: true,
    mode,
    modeLabel: LAB_MODES[mode],
    params: state.lab[mode],
    telemetry: telemetry(mode, state.lab[mode]),
  };
}

export function askQuiz(state, args = {}) {
  const question = txt(args.question, 500);
  const options = stringItems(args.options, 5, 180);
  if (!question) throw new Error('随堂题需要 question');
  if (options.length < 2 || options.length > 4) throw new Error('options 需要 2–4 个选项');
  let correctIndex = null;
  if (args.correctIndex !== undefined && args.correctIndex !== null) {
    const idx = Number(args.correctIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) throw new Error('correctIndex 必须在选项下标范围内');
    correctIndex = idx;
  }
  const id = `q${state.version}-${Date.now().toString(36)}`;
  state.quiz = {
    id, question, options, correctIndex,
    hint: txt(args.hint, 420),
    explanation: txt(args.explanation, 1000),
    selected: null,
    answeredAt: null,
  };
  bump(state, 'quiz.ask', id);
  return { ok: true, quiz: state.quiz };
}

export function markProgress(state, args = {}) {
  const action = args.action || 'mark';
  const concepts = Array.isArray(state.concepts) && state.concepts.length ? state.concepts : CONCEPTS;
  if (action === 'reset') {
    for (const c of concepts) {
      if (args.concept && args.concept !== c.id) continue;
      state.progress[c.id] = { status: 'untouched', note: '', updatedAt: null, source: 'reset' };
    }
    bump(state, 'progress.reset', args.concept || 'all');
    return { ok: true, progress: state.progress };
  }
  if (action !== 'mark') throw new Error('学习地图工具的 action 只能是 mark 或 reset');
  const concept = concepts.find((c) => c.id === args.concept || c.label === args.concept);
  if (!concept) throw new Error(`未知知识点：${args.concept}。可用 id：${concepts.map((c) => `${c.id}=${c.label}`).join('；')}`);
  const status = String(args.status || 'seen');
  if (!['seen', 'practiced', 'mastered', 'review'].includes(status)) throw new Error('status 只能是 seen / practiced / mastered / review');
  state.progress[concept.id] = { status, note: txt(args.note, 240), updatedAt: Date.now(), source: 'ai' };
  bump(state, 'progress.mark', `${concept.id}=${status}`);
  return { ok: true, concept: concept.id, label: concept.label, status, statusLabel: STATUS_LABELS[status], note: state.progress[concept.id].note };
}

/** UI 侧事件（不是模型工具）：调滑块、切模式、点选项。 */
export function applyUiAction(state, action) {
  if (!action || typeof action !== 'object') throw new Error('无效操作');
  if (action.type === 'lab.mode') {
    if (!(action.mode in LAB_RANGES)) throw new Error('未知实验台模式');
    state.lab.mode = action.mode;
    bump(state, 'ui.lab.mode', action.mode);
    return { ok: true };
  }
  if (action.type === 'lab.update') {
    const mode = action.mode in LAB_RANGES ? action.mode : state.lab.mode;
    const patch = sanitizeParams(mode, action.params);
    if (Object.keys(patch).length === 0) throw new Error('没有可更新的参数');
    Object.assign(state.lab[mode], patch);
    bump(state, 'ui.lab.update', `${mode} ${JSON.stringify(patch)}`);
    return { ok: true };
  }
  if (action.type === 'lab.preset') {
    if (!state.lab.curve) throw new Error('实验台尚未初始化');
    const presets = {
      rated: { ...DEFAULT_CURVE },
      'half-voltage': { ...DEFAULT_CURVE, U: 110 },
      'weak-field': { ...DEFAULT_CURVE, phi: 0.9 },
      'series-resistor': { ...DEFAULT_CURVE, rAdd: 1.65 },
    };
    const preset = presets[action.preset];
    if (!preset) throw new Error('未知预设');
    state.lab.curve = { ...preset };
    state.lab.mode = 'curve';
    bump(state, 'ui.lab.preset', action.preset);
    return { ok: true };
  }
  if (action.type === 'quiz.answer') {
    if (!state.quiz) throw new Error('当前没有随堂题');
    if (String(action.quizId) !== String(state.quiz.id)) throw new Error('这道题已经更新了，请刷新后再答');
    if (state.quiz.selected !== null) throw new Error('这道题已经作答，不能重复提交');
    const idx = Number(action.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.quiz.options.length) throw new Error('选项下标无效');
    state.quiz.selected = idx;
    state.quiz.answeredAt = Date.now();
    bump(state, 'ui.quiz.answer', `${state.quiz.id}=${idx}`);
    return { ok: true };
  }
  // 共写白板：学习者从右侧输入框写下的预测、疑问或草稿。与 AI 板书分开保存，
  // 这样 AI 重写整屏时不会把学习者的原话冲掉；快照会把它回传给 AI。
  if (action.type === 'note.add') {
    if (!Array.isArray(state.notes)) state.notes = [];
    const text = txt(action.text, 240);
    if (!text) throw new Error('先写下一句话，再放到白板上');
    if (state.notes.length >= 20) throw new Error('白板上已有 20 条笔记，先擦掉一条再写');
    const note = {
      id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      text,
      at: Date.now(),
    };
    state.notes.push(note);
    bump(state, 'ui.note.add', text);
    return { ok: true, note };
  }
  if (action.type === 'note.remove') {
    const id = String(action.id || '');
    const index = (state.notes || []).findIndex((n) => n.id === id);
    if (index < 0) throw new Error('这条笔记已经不在白板上了');
    const [removed] = state.notes.splice(index, 1);
    bump(state, 'ui.note.remove', removed.text);
    return { ok: true };
  }
  if (action.type === 'demo.reset') {
    // 通用自编课程没有“预置样稿”可回：重置只清空学习证据，已完成的书页原样保留。
    if (state.kind && state.kind !== 'motor') {
      for (const c of state.concepts || []) {
        state.progress[c.id] = { status: 'untouched', note: '', updatedAt: null, source: 'reset' };
      }
      bump(state, 'ui.progress.reset', 'all');
      return { ok: true };
    }
    const fresh = createInitialState();
    fresh.version = state.version + 1;
    fresh.updatedAt = Date.now();
    fresh.events.push({ at: fresh.updatedAt, kind: 'ui.demo.reset', detail: '' });
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, fresh);
    return { ok: true };
  }
  throw new Error(`未知操作：${action.type}`);
}

function quizForLearner(quiz) {
  if (!quiz) return null;
  return quiz;
}

function describeBoardWhiteboard(state) {
  const b = state.board;
  return `白板第 ${b.revision} 版${b.author === 'ai' ? '（AI 刚写入）' : '（预置样稿）'}：《${b.title || '（空白）'}》· ${b.kicker || ''}`;
}

function formatParams(mode, p) {
  if (mode === 'motor') return `U=${p.U} V；Φ=${p.phi}×ΦN；串入电阻=${p.rAdd} Ω；负载转矩=${p.load} N·m；极性=${p.polarity < 0 ? '反接' : '正接'}`;
  if (mode === 'curve') return `U=${p.U} V；Φ=${p.phi}×ΦN；串入电阻=${p.rAdd} Ω；负载转矩=${p.load} N·m`;
  if (mode === 'scope') return `阶跃电压 U=${p.U} V；转动惯量 J=${p.J} kg·cm²；负载转矩=${p.load} N·m`;
  return `负载转矩=${p.TL} N·m；负载惯量=${p.J}×10⁻⁴ kg·m²；最高转速=${p.nL} r/min；周期=${p.Tcycle} ms；候选额定转矩=${p.ratedTorque} N·m；候选最大转矩=${p.maxTorque} N·m；候选额定转速=${p.ratedSpeed} r/min`;
}

function formatTelemetry(mode, t) {
  if (mode === 'motor') {
    return `转速 n=${t.n} r/min${t.stalled ? '（堵转）' : t.running ? '' : '（静止）'}；电枢电流 I=${t.current} A；电磁转矩 T=${t.torque} N·m；反电势 E=${t.backEmf} V${t.overRated ? '；⚠ 电流超过额定值 41.4 A' : ''}`;
  }
  if (mode === 'curve') {
    return `理想空载转速 n0=${t.n0} r/min；工作转速 n=${t.n} r/min（转速降 Δn=${t.deltaN}）；电枢电流 I=${t.current} A；电磁转矩=${t.torque} N·m；反电势 E=${t.backEmf} V；电枢压降=${t.armatureDrop} V；堵转转矩=${t.stallTorque} N·m；输出功率=${t.outputPower} W；效率=${t.efficiency}%${t.stalled ? '；⚠ 当前堵转' : ''}${t.overRated ? '；⚠ 电流超过额定值 41.4 A' : ''}`;
  }
  if (mode === 'scope') {
    return `τm=${(t.tauM * 1000).toFixed(1)} ms；τe=${(t.tauE * 1000).toFixed(2)} ms；最终转速=${t.steadyRpm} r/min；最终电流=${t.steadyCurrent} A；起始冲击电流≈${t.startingCurrent} A；峰值电流=${t.peakCurrent} A；升至稳态 63.2% 的时间=${t.riseTime === null ? '—' : (t.riseTime * 1000).toFixed(1) + ' ms'}；约 4τm=${(t.settleTime * 1000).toFixed(1)} ms；稳态电磁转矩=${t.steadyTorque} N·m`;
  }
  if (mode === 'select') {
    const yn = (v) => (v ? '通过' : '不通过');
    return `最高角速度=${t.omegaMax} rad/s；角加速度=${t.alpha} rad/s²；加速峰值转矩=${t.torqueAccel} N·m；匀速=${t.torqueHold} N·m；减速转矩=${t.torqueDecel} N·m；峰值需求=${t.peakTorque} N·m；周期有效值=${t.torqueRms} N·m；候选额定转矩负载率=${t.ratedLoad}%（${yn(t.checks.ratedTorque)}）；候选最大转矩负载率=${t.ratedPeak}%（${yn(t.checks.maxTorque)}）；候选转速=${yn(t.checks.ratedSpeed)}；综合=${t.pass ? '通过' : '不通过'}`;
  }
  return '';
}

export function snapshot(state) {
  const stage = STAGES.find((s) => s.id === state.stage) || STAGES[0];
  const mode = state.lab.mode;
  const params = state.lab[mode];
  const t = telemetry(mode, params);
  const quiz = quizForLearner(state.quiz);
  let quizText = '当前没有随堂题。';
  if (quiz) {
    const lines = [
      `题号 ${quiz.id}：${quiz.question}`,
      ...quiz.options.map((opt, i) => `  ${String.fromCharCode(65 + i)}. ${opt}`),
    ];
    if (quiz.hint) lines.push(`提示：${quiz.hint}`);
    if (quiz.selected === null) {
      lines.push('作答状态：未作答。请等待学习者在白板上点击选项，不要替他作答。');
      if (quiz.correctIndex !== null) lines.push(`（备课信息）正确选项：${String.fromCharCode(65 + quiz.correctIndex)}`);
      if (quiz.explanation) lines.push(`（作答后才显示的解析）${quiz.explanation}`);
    } else {
      const right = quiz.correctIndex === null ? null : quiz.selected === quiz.correctIndex;
      lines.push(`作答状态：学习者选择了 ${String.fromCharCode(65 + quiz.selected)}. ${quiz.options[quiz.selected]}`);
      if (right !== null) lines.push(`判定：${right ? '正确' : '错误'}（正确选项：${String.fromCharCode(65 + quiz.correctIndex)}）`);
      if (quiz.explanation) lines.push(`解析：${quiz.explanation}`);
    }
    quizText = lines.join('\n');
  }
  const map = CONCEPTS.map((c) => {
    const p = state.progress[c.id];
    return `${c.id} ${c.label}：${STATUS_LABELS[p.status]}${p.note ? `（${p.note}）` : ''}`;
  }).join('\n');
  return [
    '【直流电机互动讲堂 · 课堂快照】',
    `学习幕：stage=${stage.id}，${STAGE_KICKER(stage.id)}；标题：${stage.title}`,
    describeBoardWhiteboard(state),
    state.board.lead ? `白板导语：${state.board.lead}` : '',
    `实验台：${LAB_MODES[mode]}（mode=${mode}）`,
    `参数：${formatParams(mode, params)}`,
    `实时读数：${formatTelemetry(mode, t)}`,
    '【随堂题】',
    quizText,
    '【学习者在白板上写的】',
    ...(Array.isArray(state.notes) && state.notes.length
      ? state.notes.map((n, i) => `${i + 1}. ${n.text.replace(/\n/g, ' / ')}`)
      : ['（还没有。学习者在「你的粉笔」写下的预测、疑问或草稿会出现在这里；请留意其原话。）']),
    '【学习地图】',
    map,
    '【最近的 UI 动作】',
    ...state.events.slice(-5).map((e) => `- ${e.kind} ${e.detail}`),
  ].filter(Boolean).join('\n');
}
