// 共学讲堂的书库层：一门内置的直流电机课 + 任意由 AI 读资料后编写的多页课程。
// 这里保持纯数据逻辑（不碰磁盘、不碰 HTTP），便于单测与宿主/浏览器共用。

import {
  createInitialState, ensurePages, navigatePage, applyUiAction, askQuiz, markProgress,
  setBoard, setLab, normalizeBlocks, snapshot as motorSnapshot,
} from './classroom.js';
import { STAGES, CONCEPTS, STATUS_LABELS } from './engine.js';

export const MOTOR_ID = 'dc-motor';
const clone = (v) => structuredClone(v);
const text = (value, max = 240) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const stringList = (value, maxItems = 10, maxLen = 240) => (
  Array.isArray(value) ? value.map((x) => text(x, maxLen)).filter(Boolean).slice(0, maxItems) : []
);
const STATUS = new Set(['untouched', 'seen', 'practiced', 'mastered', 'review']);

export function createStudioState() {
  const now = Date.now();
  return {
    schema: 1,
    activeCourseId: MOTOR_ID,
    courses: { [MOTOR_ID]: createInitialState() },
    updatedAt: now,
  };
}

/** 读盘后的容错迁移：坏字段丢弃，但好的书页尽量保留。 */
export function hydrateStudio(raw) {
  if (!raw || typeof raw !== 'object' || !raw.courses || typeof raw.courses !== 'object') return createStudioState();
  const db = createStudioState();
  db.schema = 1;
  db.updatedAt = Number(raw.updatedAt) || Date.now();
  for (const [id, source] of Object.entries(raw.courses)) {
    if (!source || typeof source !== 'object') continue;
    let course;
    if (id === MOTOR_ID || source.kind === 'motor') {
      course = createInitialState();
      // 保留内置电机引擎的全部状态，同时接住新版本字段。
      for (const key of ['version', 'updatedAt', 'stage', 'board', 'lab', 'quiz', 'progress', 'notes', 'events', 'pages', 'currentPageId', 'history', 'historyIndex', 'pageSeq', 'createdAt']) {
        if (source[key] !== undefined) course[key] = clone(source[key]);
      }
      course.courseId = MOTOR_ID;
      course.kind = 'motor';
      course.title = text(source.title, 80) || '直流电机';
      course.subtitle = text(source.subtitle, 180) || course.subtitle;
      course.sources = stringList(source.sources, 10, 300);
      course.stages = clone(STAGES);
      course.concepts = clone(CONCEPTS);
      if (!course.progress || typeof course.progress !== 'object') course.progress = {};
      for (const c of CONCEPTS) if (!course.progress[c.id]) course.progress[c.id] = { status: 'untouched', note: '', updatedAt: null, source: 'migrate' };
      ensurePages(course);
      db.courses[MOTOR_ID] = course;
      continue;
    }
    if (source.kind !== 'lesson' || typeof id !== 'string') continue;
    course = makeEmptyLesson(id, {
      title: source.title, subtitle: source.subtitle, sources: source.sources,
    });
    course.version = Number.isInteger(source.version) ? source.version : 1;
    course.updatedAt = Number(source.updatedAt) || Date.now();
    course.createdAt = Number(source.createdAt) || Date.now();
    course.stages = normalizeStoredStages(source.stages);
    course.concepts = normalizeStoredConcepts(source.concepts, course.stages);
    course.progress = {};
    for (const c of course.concepts) {
      const p = source.progress?.[c.id];
      course.progress[c.id] = p && STATUS.has(p.status)
        ? { status: p.status, note: text(p.note, 240), updatedAt: Number(p.updatedAt) || null, source: text(p.source, 32) || 'stored' }
        : { status: 'untouched', note: '', updatedAt: null, source: 'authored' };
    }
    course.notes = Array.isArray(source.notes) ? source.notes.filter((n) => n && text(n.text, 240)).map((n) => ({ id: String(n.id || `n${Date.now().toString(36)}`), text: text(n.text, 240), at: Number(n.at) || Date.now() })).slice(0, 20) : [];
    course.events = Array.isArray(source.events) ? source.events.slice(-30).filter((e) => e && typeof e === 'object').map((e) => ({ at: Number(e.at) || Date.now(), kind: text(e.kind, 60), detail: text(e.detail, 160) })) : [];
    const stageIds = new Set(course.stages.map((s) => s.id));
    const conceptIds = new Set(course.concepts.map((c) => c.id));
    const pages = Array.isArray(source.pages) ? source.pages : [];
    course.pages = pages.filter((p) => p && typeof p === 'object').map((p, i) => ({
      id: text(p.id, 40) || `p${i + 1}`,
      stage: stageIds.has(p.stage) ? p.stage : course.stages[0]?.id,
      board: normalizeStoredBoard(p.board, i + 1),
      quiz: normalizeStoredQuiz(p.quiz),
      lab: null,
      conceptIds: Array.isArray(p.conceptIds) ? p.conceptIds.filter((x) => conceptIds.has(x)) : [],
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Number(p.createdAt) || Date.now(),
    }));
    const pageIds = new Set(course.pages.map((p) => p.id));
    course.pageSeq = Math.max(Number(source.pageSeq) || 1, course.pages.length + 1);
    course.currentPageId = pageIds.has(source.currentPageId) ? source.currentPageId : (course.pages[0]?.id || null);
    let history = Array.isArray(source.history) ? source.history.filter((x) => pageIds.has(x)) : [];
    if (course.currentPageId) {
      if (!history.length) history = [course.currentPageId];
      if (!history.includes(course.currentPageId)) history.push(course.currentPageId);
      course.history = history.slice(-80);
      const hi = Number(source.historyIndex);
      course.historyIndex = Number.isInteger(hi) && hi >= 0 && hi < course.history.length && history[hi] === course.currentPageId ? hi : course.history.indexOf(course.currentPageId);
    }
    if (course.pages.length) loadStoredPage(course, course.pages.find((p) => p.id === course.currentPageId) || course.pages[0]);
    db.courses[id] = course;
  }
  if (!db.courses[MOTOR_ID]) db.courses[MOTOR_ID] = createInitialState();
  db.activeCourseId = db.courses[raw.activeCourseId] ? raw.activeCourseId : MOTOR_ID;
  return db;
}

function normalizeStoredStages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 8).filter((s) => s && typeof s === 'object').map((s, i) => ({
    id: text(s.id, 24) || `s${i + 1}`, label: text(s.label, 60) || `第 ${i + 1} 节`,
    short: text(s.short, 14) || text(s.label, 14) || `第 ${i + 1} 节`, title: text(s.title, 140) || text(s.label, 140),
  }));
}

function normalizeStoredConcepts(raw, stages) {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(stages.map((s) => s.id));
  return raw.slice(0, 40).filter((c) => c && typeof c === 'object' && ids.has(c.stage)).map((c, i) => ({
    id: text(c.id, 24) || `k${i + 1}`, label: text(c.label, 100), stage: c.stage,
    pageId: typeof c.pageId === 'string' ? c.pageId : null,
  })).filter((c) => c.label);
}

function normalizeStoredBoard(b, revision) {
  if (!b || typeof b !== 'object') return { kicker: '', title: '', lead: '', blocks: [], revision, author: 'ai', updatedAt: Date.now() };
  return {
    kicker: text(b.kicker, 100), title: text(b.title, 140), lead: text(b.lead, 1000),
    blocks: normalizeBlocks(b.blocks), revision: Number(b.revision) || revision,
    author: b.author === 'sample' ? 'sample' : 'ai', updatedAt: Number(b.updatedAt) || Date.now(),
  };
}

function normalizeStoredQuiz(q) {
  if (!q || typeof q !== 'object' || !text(q.question, 500) || !Array.isArray(q.options) || q.options.length < 2) return null;
  const options = stringList(q.options, 4, 180);
  if (options.length < 2) return null;
  const ci = Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < options.length ? q.correctIndex : null;
  return {
    id: text(q.id, 60) || `q${Date.now().toString(36)}`, question: text(q.question, 500), options,
    correctIndex: ci, hint: text(q.hint, 420), explanation: text(q.explanation, 1000),
    selected: Number.isInteger(q.selected) && q.selected >= 0 && q.selected < options.length ? q.selected : null,
    answeredAt: Number(q.answeredAt) || null,
  };
}

function loadStoredPage(course, page) {
  if (!page) return;
  course.currentPageId = page.id;
  course.stage = page.stage;
  course.board = clone(page.board);
  course.quiz = clone(page.quiz ?? null);
}

function makeEmptyLesson(id, args = {}) {
  const now = Date.now();
  return {
    version: 1, updatedAt: now, createdAt: now,
    courseId: id, kind: 'lesson',
    title: text(args.title, 80) || '未命名课程',
    subtitle: text(args.subtitle, 180),
    sources: stringList(args.sources, 10, 300),
    stages: [], concepts: [], progress: {},
    stage: null, pages: [], currentPageId: null, history: [], historyIndex: -1, pageSeq: 1,
    board: { kicker: '', title: '', lead: '', blocks: [], revision: 0, author: 'ai', updatedAt: now },
    quiz: null, lab: null, notes: [], events: [],
  };
}

const countExplored = (course) => (course.concepts || []).filter((c) => course.progress?.[c.id]?.status && course.progress[c.id].status !== 'untouched').length;

export function listCourses(db) {
  return Object.values(db.courses).map((c) => ({
    id: c.courseId, kind: c.kind, title: c.title, subtitle: c.subtitle, sources: c.sources || [],
    active: c.courseId === db.activeCourseId, pages: c.pages?.length || 0, concepts: c.concepts?.length || 0,
    explored: countExplored(c), createdAt: c.createdAt || c.updatedAt,
  }));
}

export function selectCourse(db, id) {
  const key = String(id || '');
  if (!db.courses[key]) throw new Error(`找不到课程：${key || '（空）'}。可用：${Object.keys(db.courses).join('、')}`);
  db.activeCourseId = key;
  db.updatedAt = Date.now();
  return db.courses[key];
}

export function createLesson(db, args = {}) {
  const title = text(args.title, 80);
  if (!title) throw new Error('创建课程需要 title');
  let id = `lesson-${Date.now().toString(36)}`;
  while (db.courses[id]) id += 'x';
  const course = makeEmptyLesson(id, { title, subtitle: args.subtitle || args.description, sources: args.sources });
  db.courses[id] = course;
  db.activeCourseId = id;
  db.updatedAt = Date.now();
  if (Array.isArray(args.stages) && args.stages.length) configureOutline(course, args, false);
  bumpText(course, 'course.create', `${id} ${title}`);
  return course;
}

export function deleteCourse(db, id) {
  if (id === MOTOR_ID) throw new Error('内置直流电机课程不能删除');
  if (!db.courses[id]) throw new Error('找不到要删除的课程');
  delete db.courses[id];
  if (db.activeCourseId === id) db.activeCourseId = MOTOR_ID;
  db.updatedAt = Date.now();
  return db.activeCourseId;
}

function bumpText(course, kind, detail = '') {
  course.version = (course.version || 0) + 1;
  course.updatedAt = Date.now();
  course.events.push({ at: course.updatedAt, kind, detail: text(detail, 160) });
  if (course.events.length > 30) course.events.splice(0, course.events.length - 30);
}

function resolveStage(stages, raw, fallbackIndex = null) {
  if (raw === undefined || raw === null || raw === '') {
    if (fallbackIndex !== null) return stages[fallbackIndex]?.id || null;
    return stages[0]?.id || null;
  }
  if (typeof raw === 'number' || /^\d+$/.test(String(raw))) {
    const idx = Number(raw) - 1;
    if (idx >= 0 && idx < stages.length) return stages[idx].id;
  }
  const needle = String(raw);
  const found = stages.find((s) => s.id === needle || s.label === needle || s.short === needle || s.title === needle);
  if (!found) throw new Error(`未知的学习阶段：${needle}。请使用 lesson_outline 返回的 stage id 或序号 1–${stages.length}`);
  return found.id;
}

export function setOutline(courseOrDb, args = {}) {
  // 兼容把书库直接传进来的用法：默认操作当前课程。
  const course = courseOrDb.courses ? courseOrDb.courses[courseOrDb.activeCourseId] : courseOrDb;
  return configureOutline(course, args, true);
}

function configureOutline(course, args = {}, announce = true) {
  if (course.kind !== 'lesson') throw new Error('内置直流电机课程有自己的 6 幕 15 个概念，不需要自编大纲');
  const rawStages = args.stages;
  const rawConcepts = args.concepts;
  if (!Array.isArray(rawStages) || rawStages.length < 1 || rawStages.length > 8) throw new Error('stages 需要 1–8 个学习阶段');
  const usedStageIds = new Set();
  const stages = rawStages.map((raw, i) => {
    const s = typeof raw === 'string' ? { label: raw } : raw;
    if (!s || typeof s !== 'object') throw new Error(`第 ${i + 1} 个 stage 需要对象或标题字符串`);
    const label = text(s.label || s.title, 60);
    if (!label) throw new Error(`stages[${i}] 需要 label`);
    let id = text(s.id, 24) || `s${i + 1}`;
    if (!/^[A-Za-z0-9_-]+$/.test(id) || usedStageIds.has(id)) id = `s${i + 1}`;
    while (usedStageIds.has(id)) id += 'x';
    usedStageIds.add(id);
    return { id, label, short: text(s.short, 14) || label.slice(0, 12), title: text(s.title, 140) || label };
  });
  if (!Array.isArray(rawConcepts) || rawConcepts.length < 1 || rawConcepts.length > 40) throw new Error('concepts 需要 1–40 个概念节点');
  const used = new Set();
  const concepts = rawConcepts.map((raw, i) => {
    const c = typeof raw === 'string' ? { label: raw } : raw;
    if (!c || typeof c !== 'object') throw new Error(`concepts[${i}] 需要对象或概念名称`);
    const label = text(c.label || c.name, 100);
    if (!label) throw new Error(`concepts[${i}] 需要 label`);
    let id = text(c.id, 24) || `k${i + 1}`;
    if (!/^[A-Za-z0-9_-]+$/.test(id) || used.has(id)) id = `k${i + 1}`;
    while (used.has(id)) id += 'x';
    used.add(id);
    // 不给 stage 时按概念顺序尽量均匀分到各阶段。
    const fallback = Math.min(stages.length - 1, Math.floor(i * stages.length / rawConcepts.length));
    return { id, label, stage: resolveStage(stages, c.stage, fallback) };
  });
  course.stages = stages;
  course.concepts = concepts;
  course.progress = Object.fromEntries(concepts.map((c) => {
    const old = course.progress?.[c.id];
    return [c.id, old && STATUS.has(old.status) ? old : { status: 'untouched', note: '', updatedAt: null, source: 'authored' }];
  }));
  for (const p of course.pages || []) p.conceptIds = (p.conceptIds || []).filter((id) => used.has(id));
  if (!stages.some((s) => s.id === course.stage)) course.stage = stages[0].id;
  if (announce) bumpText(course, 'outline.set', `${stages.length} stages; ${concepts.length} concepts`);
  return { ok: true, stages, concepts };
}

export function addLessonPage(courseOrDb, args = {}) {
  const course = courseOrDb.courses ? courseOrDb.courses[courseOrDb.activeCourseId] : courseOrDb;
  if (course.kind !== 'lesson') throw new Error('当前是内置直流电机课：请用 motor_whiteboard 写电机板书；自编课程请先 lesson_course(action="create")');
  if (!course.stages?.length) throw new Error('先调用 lesson_outline 定义阶段和概念，再写第一页');
  const blocks = normalizeBlocks(args.blocks);
  const title = text(args.title, 140);
  if (!title && blocks.length === 0) throw new Error('一页需要 title 或 blocks 至少一项');
  const knownConcepts = new Set(course.concepts.map((c) => c.id));
  const conceptIds = Array.isArray(args.conceptIds) ? args.conceptIds.map(String) : null;
  if (conceptIds) {
    const bad = conceptIds.filter((id) => !knownConcepts.has(id));
    if (bad.length) throw new Error(`未知概念：${bad.join('、')}。请用 lesson_outline 返回的概念 id`);
  }
  const pageId = text(args.pageId, 40);
  let page = pageId ? course.pages.find((p) => p.id === pageId) : null;
  if (pageId && !page) throw new Error(`找不到要更新的页：${pageId}`);
  const stage = page && args.stage === undefined ? page.stage : resolveStage(course.stages, args.stage, course.stages.findIndex((s) => s.id === course.stage) >= 0 ? course.stages.findIndex((s) => s.id === course.stage) : 0);
  const now = Date.now();
  const revision = page ? (page.board.revision || 0) + 1 : (course.pages.length + 1);
  const stageObj = course.stages.find((s) => s.id === stage);
  const board = {
    kicker: text(args.kicker, 100) || stageObj?.label || '',
    title: title || page?.board.title || '（未命名一页）',
    lead: args.lead === undefined && page ? page.board.lead : text(args.lead, 1000),
    blocks: args.blocks === undefined && page ? page.board.blocks : blocks,
    revision, author: 'ai', updatedAt: now,
  };
  if (page) {
    page.stage = stage;
    page.board = board;
    if (conceptIds) page.conceptIds = [...new Set(conceptIds)];
    page.updatedAt = now;
    if (course.currentPageId === page.id) {
      course.stage = stage;
      course.board = clone(board);
      // 只改正文不清随堂题；如调用方想换题，接着调用 classroom_quiz 即可。
      bumpText(course, 'page.update', `${page.id} rev=${revision}`);
    } else {
      navigatePage(course, { pageId: page.id, direction: 'push' });
    }
    return { ok: true, page, updated: true };
  }
  const seq = course.pageSeq || course.pages.length + 1;
  page = {
    id: `p${seq}`, stage, board, quiz: null, lab: null,
    conceptIds: conceptIds ? [...new Set(conceptIds)] : [],
    createdAt: now, updatedAt: now,
  };
  course.pageSeq = seq + 1;
  if (!course.pages.length) {
    course.pages.push(page);
    course.currentPageId = page.id;
    course.history = [page.id];
    course.historyIndex = 0;
    course.stage = page.stage;
    course.board = clone(page.board);
    course.quiz = null;
    bumpText(course, 'page.add', `${page.id} ${board.title}`);
  } else {
    // navigatePage 会在离开旧页前保存旧页现场，再记录浏览历史并打开新页。
    course.pages.push(page);
    navigatePage(course, { pageId: page.id, direction: 'push' });
  }
  return { ok: true, page, created: true };
}

export function setConceptPage(courseOrDb, args = {}) {
  const course = courseOrDb.courses ? courseOrDb.courses[courseOrDb.activeCourseId] : courseOrDb;
  if (course.kind !== 'lesson') throw new Error('内置直流电机课的图谱已固定，不需要手动绑定页码');
  const concept = course.concepts.find((c) => c.id === args.concept || c.label === args.concept);
  if (!concept) throw new Error(`未知概念：${args.concept}`);
  const pageId = args.pageId === null || args.pageId === '' ? null : String(args.pageId);
  if (pageId && !course.pages.some((p) => p.id === pageId)) throw new Error(`找不到页：${pageId}`);
  concept.pageId = pageId;
  bumpText(course, 'map.link', `${concept.id} → ${pageId || '未绑定'}`);
  return { ok: true, concept };
}

export function applyStudioAction(db, action) {
  const course = db.courses[db.activeCourseId];
  if (!action || typeof action !== 'object') throw new Error('无效操作');
  if (action.type === 'course.select') {
    selectCourse(db, action.courseId);
    return { ok: true, changed: true };
  }
  if (action.type === 'course.delete') {
    deleteCourse(db, String(action.courseId || ''));
    return { ok: true };
  }
  if (action.type === 'page.go' || action.type === 'page.back' || action.type === 'page.forward') {
    if (!course || course.kind !== 'lesson') {
      const direction = action.type === 'page.go' ? 'push' : action.type === 'page.back' ? 'back' : 'forward';
      return navigatePage(course, { direction, pageId: action.pageId });
    }
    const direction = action.type === 'page.go' ? 'push' : action.type === 'page.back' ? 'back' : 'forward';
    return navigatePage(course, { direction, pageId: action.pageId });
  }
  return applyUiAction(course, action);
}

/** 给浏览器的状态：不带完整历史快照，只带当前页导航所需的小摘要。 */
export function viewState(db, courseOrUndefined) {
  const course = courseOrUndefined || db.courses[db.activeCourseId];
  const { pages = [], history = [], historyIndex = -1, ...rest } = course;
  const idx = Math.max(0, pages.findIndex((p) => p.id === course.currentPageId));
  const visited = new Set(history.slice(0, Math.max(0, historyIndex + 1)));
  return {
    ...rest,
    stages: course.stages || (course.kind === 'motor' ? STAGES : []),
    concepts: course.concepts || (course.kind === 'motor' ? CONCEPTS : []),
    nav: {
      index: pages.length ? idx + 1 : 0, total: pages.length,
      currentPageId: course.currentPageId || null,
      canBack: historyIndex > 0, canForward: historyIndex >= 0 && historyIndex < history.length - 1,
      prevId: pages[idx - 1]?.id || null, nextId: pages[idx + 1]?.id || null,
      pages: pages.map((p, i) => ({
        id: p.id, index: i + 1, title: p.board?.title || '（空白页）', kicker: p.board?.kicker || '',
        stage: p.stage, conceptIds: p.conceptIds || [],
        current: p.id === course.currentPageId, visited: visited.has(p.id),
      })),
    },
    courses: db ? listCourses(db) : [],
  };
}

/* ───────────────────────── 给新对话的通用回读 ───────────────────────── */
function describeBlock(b) {
  if (!b || typeof b !== 'object') return '';
  if (b.type === 'formula') return `公式：${b.text}${b.caption ? `（${b.caption}）` : ''}`;
  if (b.type === 'formulas') return `公式：${(b.items || []).join('   |   ')}`;
  if (b.type === 'points' || b.type === 'steps') return `${b.title ? `${b.title}：` : ''}${(b.items || []).join('；')}`;
  if (b.type === 'compare') return `${b.leftTitle || '左'}：${b.leftText} ｜ ${b.rightTitle || '右'}：${b.rightText}`;
  if (b.type === 'callout') return `【${b.title || '提醒'}】${b.text}`;
  if (b.type === 'code') return `\`\`\`${b.language || ''}${b.title ? ` ${b.title}` : ''}\n${b.text}\n\`\`\``;
  if (b.type === 'table') return `${b.title ? `${b.title}\n` : ''}${[b.headers, ...b.rows].map((r) => r.join(' | ')).join('\n')}`;
  return b.text || '';
}

function describeQuiz(quiz) {
  if (!quiz) return '当前没有随堂题。';
  const lines = [`题号 ${quiz.id}：${quiz.question}`, ...quiz.options.map((o, i) => `  ${String.fromCharCode(65 + i)}. ${o}`)];
  if (quiz.hint) lines.push(`提示：${quiz.hint}`);
  if (quiz.selected === null) {
    lines.push('作答状态：未作答。请等待学习者在白板上点击选项，不要替他作答。');
    if (quiz.correctIndex !== null && quiz.correctIndex !== undefined) lines.push(`（备课信息）正确选项：${String.fromCharCode(65 + quiz.correctIndex)}`);
    if (quiz.explanation) lines.push(`（作答后才显示的解析）${quiz.explanation}`);
  } else {
    const right = quiz.correctIndex === null || quiz.correctIndex === undefined ? null : quiz.selected === quiz.correctIndex;
    lines.push(`作答状态：学习者选择了 ${String.fromCharCode(65 + quiz.selected)}. ${quiz.options[quiz.selected]}`);
    if (right !== null) lines.push(`判定：${right ? '正确' : '错误'}（正确选项：${String.fromCharCode(65 + quiz.correctIndex)}）`);
    if (quiz.explanation) lines.push(`解析：${quiz.explanation}`);
  }
  return lines.join('\n');
}

export function studioSnapshot(db) {
  const course = db.courses[db.activeCourseId];
  if (course.kind === 'motor') {
    return `【共学讲堂 · 课堂快照 · 内置电机课】\n${snapshotWithNavigation(course)}\n【书库】\n${describeCourseList(db)}`;
  }
  const pages = course.pages || [];
  const idx = pages.findIndex((p) => p.id === course.currentPageId);
  const page = pages[idx];
  const stage = course.stages.find((s) => s.id === course.stage);
  const stageName = stage ? `${stage.id} ${stage.label}` : '（未分阶段）';
  const b = course.board;
  const notes = Array.isArray(course.notes) ? course.notes : [];
  const conceptLines = course.concepts.map((c) => {
    const p = course.progress[c.id] || { status: 'untouched', note: '' };
    const pageRef = c.pageId ? `${c.pageId}《${pages.find((x) => x.id === c.pageId)?.board.title || ''}》` : '未绑定页码';
    return `${c.id} ${c.label}（阶段 ${c.stage}；对应 ${pageRef}）：${STATUS_LABELS[p.status] || '未探索'}${p.note ? `（${p.note}）` : ''}`;
  });
  return [
    '【共学讲堂 · 课堂快照 · 自编通用课程】',
    `当前课程：${course.courseId}《${course.title}》${course.subtitle ? ` · ${course.subtitle}` : ''}`,
    `资料依据：${(course.sources || []).join('；') || '（未记录）'}`,
    `当前页：${idx + 1}/${pages.length} ${page?.id || ''} · ${stageName}；${b.kicker || ''}`,
    `白板：《${b.title || '（空白）'}》${b.lead ? `\n导语：${b.lead}` : ''}`,
    ...(b.blocks || []).map((x, i) => `  [块${i + 1} ${x.type}] ${describeBlock(x)}`),
    '【随堂题】', describeQuiz(course.quiz),
    '【学习者在白板上写的】',
    ...(notes.length ? notes.map((n, i) => `${i + 1}. ${n.text.replace(/\n/g, ' / ')}`) : ['（还没有。学习者在「你的粉笔」写下的预测、疑问或草稿会出现在这里；请留意其原话。）']),
    '【学习地图】', ...conceptLines,
    '【页面目录】（按教学顺序；pageId 可用于 lesson_page 更新或课堂跳转）',
    ...pages.map((p, i) => `  ${p.id} 第${i + 1}页《${p.board.title}》${p.id === course.currentPageId ? ' ← 当前' : ''}；阶段 ${p.stage}；关联概念 ${p.conceptIds.join(',') || '无'}`),
    `浏览位置：历史 ${course.historyIndex + 1}/${course.history.length}；${course.historyIndex > 0 ? '可后退' : '已在最早'}；${course.historyIndex < course.history.length - 1 ? '可前进' : '无前进分支'}`,
    '【最近动作】', ...course.events.slice(-8).map((e) => `- ${e.kind} ${e.detail}`),
    '【书库】', describeCourseList(db),
  ].join('\n');
}

function snapshotWithNavigation(course) {
  const base = motorSnapshot(course);
  const idx = course.pages.findIndex((p) => p.id === course.currentPageId);
  return `${base}\n【页码】当前第 ${idx + 1}/${course.pages.length} 页（${course.currentPageId}）；浏览历史 ${course.historyIndex + 1}/${course.history.length}；可用 classroom_read 回读，或提示学习者用侧栏的上一页/下一页/页面目录。`;
}

function describeCourseList(db) {
  return listCourses(db).map((c) => `- ${c.active ? '▶ ' : ''}${c.id}《${c.title}》[${c.kind === 'motor' ? '内置互动电机' : '自编多页课'}]：${c.pages}页 / ${c.concepts}概念 / ${c.explored}已探索；资料：${c.sources[0] || '未记录'}`).join('\n');
}

// 供 index.js 的各工具复用；不暴露额外的命名空间对象。
export const internals = { askQuiz, markProgress, setBoard, setLab, normalizeBlocks };
