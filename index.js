// dsh-classroom — 共学讲堂宿主端：模型工具 + 同源 HTTP 课堂服务 + 按工作区保存。
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';
import {
  setBoard, setLab, askQuiz, markProgress,
} from './lib/classroom.js';
import {
  createStudioState, hydrateStudio, listCourses, createLesson, selectCourse, deleteCourse,
  setOutline, addLessonPage, setConceptPage, applyStudioAction, viewState, studioSnapshot, MOTOR_ID,
} from './lib/studio.js';
import { LAB_MODES, STATUS_LABELS } from './lib/engine.js';

export const name = 'dsh-classroom';
export const inject = ['tools'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUTE = '/dsh-classroom';
const VERSION = '0.2.1';
const POINTER = path.join(homedir(), '.dsh', 'classroom', 'last-workspace.txt');
const DATA_DIR = '.dsh-classroom';
const DATA_FILE = 'studio.json';

/* ───────────────────────── 工作区书库：按会话所在目录保存 ───────────────────────── */
let db = createStudioState();
let boundCwd = null;
let lastSaveError = '';

function storePath(cwd) { return path.join(cwd, DATA_DIR, DATA_FILE); }

function loadWorkspace(cwd) {
  if (!cwd || !path.isAbsolute(cwd)) return;
  boundCwd = cwd;
  try {
    const raw = JSON.parse(readFileSync(storePath(cwd), 'utf8'));
    db = hydrateStudio(raw);
  } catch (err) {
    if (err?.code !== 'ENOENT') console.error('[dsh-classroom] 书库读取失败，从空白书库开始：', err?.message || err);
    db = createStudioState();
  }
}

function bind(run) {
  const cwd = run?.agent?.session?.header?.cwd;
  if (typeof cwd === 'string' && path.isAbsolute(cwd) && cwd !== boundCwd) loadWorkspace(cwd);
  return boundCwd;
}

function rememberWorkspace() {
  if (!boundCwd) return;
  try {
    mkdirSync(path.dirname(POINTER), { recursive: true });
    mkdirSync(path.join(boundCwd, DATA_DIR), { recursive: true });
    writeFileSync(POINTER, boundCwd, 'utf8');
  } catch { /* 最近目录指针只是加速预载，失败不影响按工作区保存 */ }
}

function saveNow() {
  if (!boundCwd) return '';
  try {
    mkdirSync(path.join(boundCwd, DATA_DIR), { recursive: true });
    const target = storePath(boundCwd);
    const temp = `${target}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ ...db, savedAt: Date.now() }), 'utf8');
    renameSync(temp, target);
    rememberWorkspace();
    lastSaveError = '';
    return '';
  } catch (err) {
    lastSaveError = err?.message || String(err);
    console.error('[dsh-classroom] 书库保存失败：', lastSaveError);
    return `（注意：写入工作区书库失败：${lastSaveError}。本次运行期间仍可在侧栏查看。）`;
  }
}

// 尽量在进程启动时就恢复“最近一个工作区”，这样刷新界面无需先等一次工具调用。
try {
  const last = readFileSync(POINTER, 'utf8').trim();
  if (last && path.isAbsolute(last)) loadWorkspace(last);
} catch { /* 首次使用还没有最近目录 */ }

/* ───────────────────────── 授课协议：给完全没接触过插件的新对话 ───────────────────────── */
const TEACHING_PROTOCOL = [
  '【共学讲堂 · 通用授课协议】适用于自动控制、计算机与一切用户想用“共写白板 + 可交互讲解”学习的主题。用户把资料放在工作区，并用自然语言请你教/做讲解时，默认使用本插件，而不是只输出 Markdown。',
  '',
  '一、先读资料，再决定怎么用工具',
  '1. 先读工作区里的学习资料（PDF/讲义/代码/笔记）。资料不足或没读到，就明说依据；不要凭标题编造。已有内置「直流电机」课（id=dc-motor），涉及它的原理/特性/控制/动态/选型可继续用 motor_lab 与旧工具。',
  '2. 用 classroom_course(action="list") 查看书库。已有契合的课可 action="select" 接着教；新主题用 action="create" 建课，填写 title、subtitle，并在 sources 里列出你真正读过的资料相对路径/文件名。',
  '3. 用 lesson_outline 给新课定 2–6 个阶段、3–12 个可检查的概念。每个概念要能对应一页或一类练习，不要写空泛章节名。工具会返回 s1…/k1… 编号。',
  '',
  '二、把每一页写成真正的讲解，而不是聊天摘要',
  '4. 用 lesson_page 每次只写一页（一次一个主概念，标题最好是一个问题/反直觉结论）。字段：kicker 小眉题、title、lead 抓人的导入（现象/问题/具体例子）、blocks 3–5 块、stage 阶段 id 或序号、conceptIds 这页覆盖的概念 id。新页会追加并自动翻到新页；改自己的旧页用 action="update" + pageId，不能借更新擦掉学习者便签。',
  '5. blocks 类型：lead 导入；formula 单公式+caption；formulas 2–4条；points 要点；steps 步骤；callout(title,tone:key|warn|tip,text) 提醒/记忆锚；compare(leftTitle,leftText,rightTitle,rightText) 对比；note 小注；code(title,language,text) 代码/伪代码；table(title,headers,rows) 表格（rows 为二维字符串数组）。公式用 U = E_a + R_a I_a 这样的可排版写法；代码必须用 code 块保留缩进。文字可用 **重点** 标粗。',
  '6. 计算机内容优先用 table 手工追踪状态、code 展示算法；需要分步时用 steps。不要只堆定义，要举一个小例子算到底。若有多个知识点，就写多页，让学习者能在页面目录里回访，而不是挤在一屏。',
  '',
  '三、让学习者预测、操作、解释，再记证据',
  '7. 新页随后调用 classroom_quiz 出一道小题（优先预测/因果/找错/小计算，2–4 个有迷惑性的选项；correctIndex 从0起，可给 hint 与 explanation）。学习者未选时不要替其作答或泄露答案。',
  '8. 学习者作答、在「你的粉笔」写便签或发消息后，先 classroom_read 回读原话与选项。答对追问理由/变式；答错定位到概念和具体误解，改一个例子或换一页重讲，不要只报对错。不要替学习者写便签，不删改其原话。',
  '9. 用 classroom_progress 按证据更新概念：seen=读过/听过；practiced=做过实验或答对一次；mastered=能解释并迁移到新题；review=暴露误解或答错。自己讲过不等于 mastered。概念定义后可用 lesson_outline(action="link",concept,pageId) 保证地图节点直达对应页。',
  '',
  '四、侧栏是共同空间，聊天只做承接',
  '10. 电机课：motor_whiteboard 追加可回访的一页（旧页保留），motor_lab 调四模式实验台，motor_quiz/motor_progress 同通用；motor_lab action="read" 或 classroom_read 回读。通用自编课没有电机实验台，用 code/table/steps 的推演做“纸面实验”，不要谎称已运行电机实验。',
  '11. 每次写完后简短告诉学习者看哪一页、预测什么、可以点哪里；聊天回复通常 2–5 句，不复述整页全文。学习者说“回到……那一页”时，告诉他可点右栏顶部的页面目录、上一页/下一页或地图跳转；历史后退/前进会回到原浏览位置。',
  '12. 新对话只需读本协议并调用上述工具；书库保存在当前工作区的 .dsh-classroom/studio.json，换会话仍可接着教。',
].join('\n');

const textOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
};

const BLOCK_TYPES = ['lead', 'formula', 'formulas', 'points', 'steps', 'callout', 'compare', 'note', 'code', 'table'];
const blockProperties = {
  type: { type: 'string', enum: BLOCK_TYPES },
  text: { type: 'string' },
  title: { type: 'string' },
  caption: { type: 'string' },
  tone: { type: 'string', enum: ['key', 'warn', 'tip'] },
  items: { type: 'array', items: { type: 'string' } },
  leftTitle: { type: 'string' }, leftText: { type: 'string' },
  rightTitle: { type: 'string' }, rightText: { type: 'string' },
  language: { type: 'string' },
  headers: { type: 'array', items: { type: 'string' } },
  rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
};

const blocksParam = {
  type: 'array',
  description: '3–5 块为佳，最多12块。对象字段：type 必填（lead/formula/formulas/points/steps/callout/compare/note/code/table）；text（lead/formula/note/callout/code）；caption(formula)；items 字符串数组（formulas≤4、points/steps≤8）；title；tone:key|warn|tip；compare 用 leftTitle/leftText/rightTitle/rightText；code 用 language+text；table 用 headers+rows（二维字符串数组）。',
  items: { type: 'object', additionalProperties: false, properties: blockProperties },
};

const quizParams = {
  question: { type: 'string', required: true, description: '题干，一屏内读得完，尽量给具体数字/情境。' },
  options: { type: 'array', required: true, items: { type: 'string' }, description: '2–4 个选项文本，不带 A./B. 前缀。' },
  correctIndex: { type: 'integer', description: '正确选项下标（0 起）；若为开放题可省略。' },
  hint: { type: 'string', description: '可选提示，学习者作答前可点开。' },
  explanation: { type: 'string', description: '可选解析，作答后才显示并回传给模型。' },
};

function registerTools(ctx) {
  /* ── 1. 书库 / 跨主题入口 ── */
  ctx.tools.register(defineTool({
    name: 'classroom_course',
    description: '共学讲堂的书库操作（任何学科都用它）。action="list" 列出当前工作区已有课程（含内置 dc-motor 与 AI 自编课程）；"create" 新建一门自编多页课程并切到它，需 title，可给 subtitle、sources（真正读过的资料文件名/路径数组）；"select" 打开已有 courseId；"delete" 删除一门自己建错的课程（内置电机课不可删）。自编课的标准流程：classroom_course(create)→lesson_outline→lesson_page 若干页→classroom_quiz→classroom_read。侧栏由界面自动刷新，不需要你写 HTML。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'create', 'select', 'delete'], description: '要做的书库操作。' },
      courseId: { type: 'string', description: 'select/delete 用：classroom_course list 返回的课程 id。' },
      title: { type: 'string', description: 'create 用：课程名，如「操作系统的进程调度」。' },
      subtitle: { type: 'string', description: 'create 用：一句副标题说明本课范围。' },
      sources: { type: 'array', items: { type: 'string' }, description: 'create 用：依据的工作区资料相对路径/文件名列表。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        let message = '';
        if (args.action === 'list') {
          message = `【${boundCwd || '当前工作区'} 的共学书库】\n` + listCourses(db).map((c) => `- ${c.active ? '▶ ' : ''}${c.id}《${c.title}》[${c.kind === 'motor' ? '内置互动电机' : '自编多页课'}]：${c.pages}页 / ${c.concepts}概念 / ${c.explored}已探索；资料：${c.sources[0] || '未记录'}`).join('\n') + '\n\n新主题请 create（title…）；已有课用 select。内置 dc-motor 可用 motor_lab 做实验。';
        } else if (args.action === 'create') {
          const c = createLesson(db, { title: args.title, subtitle: args.subtitle, sources: args.sources });
          message = `已创建并切到自编课程 ${c.courseId}《${c.title}》。接下来调用 lesson_outline 定义 2–6 个阶段与 3–12 个概念；然后 lesson_page 写第一页。`;
        } else if (args.action === 'select') {
          const c = selectCourse(db, args.courseId);
          message = `已切到 ${c.courseId}《${c.title}》（${c.kind === 'motor' ? '内置电机互动课' : '自编多页课'}）。用 classroom_read 看当前页、地图、便签与作答；继续写用 ${c.kind === 'motor' ? 'motor_whiteboard' : 'lesson_page'}。`;
        } else if (args.action === 'delete') {
          const next = deleteCourse(db, String(args.courseId || ''));
          message = `已删除课程。当前打开：${next}。`;
        } else throw new Error('未知书库操作');
        return message + saveNow();
      } catch (err) { return `书库未更新：${err.message}`; }
    },
  }));

  /* ── 2. 自编课程大纲与图谱 ── */
  ctx.tools.register(defineTool({
    name: 'lesson_outline',
    description: '给当前自编课程定教学阶段与概念地图，或把概念绑定到一页。action="set"：stages 为 1–8 个阶段（建议对象 {label,short?,title?}；label 显示在阶段栏，short≤14字，title 是悬停说明），concepts 为 1–40 个概念 {label, stage?, id?}；stage 可填阶段序号(1起)或阶段 id，省略会按顺序均匀分配。返回 s1…/k1… 编号供 lesson_page 的 stage 和 conceptIds 使用。action="link"：把 concept（k编号）绑定到 pageId，让学习者点地图节点能直接开到那一页；改大纲后记得 link。内置电机课图谱已固定，不需本工具。',
    parameters: {
      action: { type: 'string', required: true, enum: ['set', 'link'], description: 'set=建立/替换阶段与概念；link=绑定概念到页。' },
      stages: { type: 'array', description: 'set 必填：1–8 个阶段对象 {label, short?, title?}；也可直接给阶段名字符串。', items: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, label: { type: 'string' }, short: { type: 'string' }, title: { type: 'string' } } } },
      concepts: { type: 'array', description: 'set 必填：1–40 个概念对象 {label, stage?, id?}。每个概念应该小到能检查是否真正理解。', items: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, label: { type: 'string' }, stage: { type: 'string' } } } },
      concept: { type: 'string', description: 'link 用：概念 id（如 k3）或准确 label。' },
      pageId: { type: 'string', description: 'link 用：目标页 id（如 p2）；传空字符串可取消绑定。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        if (args.action === 'link') {
          const r = setConceptPage(course, { concept: args.concept, pageId: args.pageId });
          return `地图已绑定：${r.concept.id}「${r.concept.label}」→ ${r.pageId ? `${r.pageId}《${course.pages.find((p) => p.id === r.pageId)?.board.title || ''}》` : '未绑定'}。` + saveNow();
        }
        const r = setOutline(course, { stages: args.stages, concepts: args.concepts });
        const lines = [`已为《${course.title}》建立大纲：${r.stages.length} 个阶段，${r.concepts.length} 个概念。`, '阶段（lesson_page.stage 可直接填序号或 id）：', ...r.stages.map((s, i) => `  ${i + 1}. ${s.id} · ${s.label}${s.title !== s.label ? ` — ${s.title}` : ''}`), '概念（用于 conceptIds / classroom_progress / lesson_outline link）：', ...r.concepts.map((c) => `  ${c.id} [${c.stage}] ${c.label}`), '下一步：lesson_page(action="add", … 带上 stage 与 conceptIds)；每写一页后用 lesson_outline(action="link") 把相关概念指到该页。'];
        return lines.join('\n') + saveNow();
      } catch (err) { return `大纲未更新：${err.message}`; }
    },
  }));

  /* ── 3. 通用多页白板 ── */
  ctx.tools.register(defineTool({
    name: 'lesson_page',
    description: '在当前自编课程写一页完整讲解（真正渲染到侧栏白板，不是聊天 Markdown）。action="add" 新建下一页并自动翻到它，旧页保留可回访；action="update" 用 pageId 修订已有页（保留该页的随堂题）。每页一个主概念，3–5 个内容块为宜。字段：title 短而像问题/反直觉结论；kicker 小眉题；lead 1–2 句现象/例子导入；blocks 支持 lead/formula/formulas/points/steps/callout/compare/note/code/table，详见参数与通用协议；stage 用大纲阶段序号或 id；conceptIds 用 k 编号；可省略 kicker 自动取阶段名。代码必须放 code 块，状态推演放 table。写完调用 classroom_quiz 出题。',
    parameters: {
      action: { type: 'string', required: true, enum: ['add', 'update'], description: 'add=新增一页；update=改已存在的一页（必须给 pageId）。' },
      pageId: { type: 'string', description: 'update 必填 / add 忽略：目标页 id（p1、p2…）。' },
      stage: { type: 'string', description: '阶段序号（"1"）或大纲返回的 id（"s1"）；省略沿用当前阶段。' },
      kicker: { type: 'string', description: '页眉小字，省略自动用阶段名。' },
      title: { type: 'string', description: '本页大标题，最好是一个问题或反直觉结论。' },
      lead: { type: 'string', description: '导入段：从具体现象/问题/例子切入，1–2句。' },
      blocks: blocksParam,
      conceptIds: { type: 'array', items: { type: 'string' }, description: '本页讲到的概念 id 数组（如 ["k1","k2"]），来自 lesson_outline。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        const r = addLessonPage(course, { ...args, pageId: args.action === 'update' ? args.pageId : undefined });
        const index = course.pages.findIndex((p) => p.id === r.page.id) + 1;
        const page = r.page;
        return `${r.updated ? '已修订' : '已新增并翻到'}第 ${index}/${course.pages.length} 页 ${page.id}《${page.board.title}》（${page.board.revision}版，${page.board.blocks.length}块）${page.conceptIds.length ? `；覆盖概念 ${page.conceptIds.join('、')}` : ''}。屏幕已同步。${r.updated ? '' : '旧页保留在页面目录中。'}下一步：classroom_quiz 给这一页配随堂题；如有概念对应本页，用 lesson_outline(action="link") 绑定。` + saveNow();
      } catch (err) { return `页面未更新：${err.message}`; }
    },
  }));

  /* ── 4. 随堂题（通用 + 兼容旧工具） ── */
  const quizTool = defineTool({
    name: 'classroom_quiz',
    description: '在当前页白板下方放一道可点击的随堂小题（替换本页旧题，其他页不受影响）。优先预测/因果/找错/小计算，给 2–4 个有迷惑性的选项；correctIndex 是正确选项下标（0 起），可给 hint 与 explanation。学习者未作答时不要替其选择或泄露答案；之后用 classroom_read 回读其选择再回应。',
    parameters: quizParams,
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        const r = askQuiz(course, args);
        return `随堂题已显示在《${course.board.title}》（题号 ${r.quiz.id}，${r.quiz.options.length} 个选项）。请等待学习者在白板上点击；收到其作答后调用 classroom_read 回读，不要立刻公布答案。` + saveNow();
      } catch (err) { return `随堂题未显示：${err.message}`; }
    },
  });
  ctx.tools.register(quizTool);
  // 旧名称：继续服务已在进行中的电机课对话；新对话统一用 classroom_quiz。
  ctx.tools.register({ ...quizTool, name: 'motor_quiz', description: '兼容旧对话的随堂题工具，等同 classroom_quiz；适用于当前打开的任意课程。' });

  /* ── 5. 学习地图证据（通用 + 兼容旧工具） ── */
  const progressTool = defineTool({
    name: 'classroom_progress',
    description: '按学习证据更新当前课程的学习地图（概念由内置电机大纲或 lesson_outline 提供）。mark 时 concept 填概念编号或准确名称（先去 classroom_read 看可用概念及当前状态）；status：seen=已讲解，practiced=练过/答对一次，mastered=能解释且能迁移，review=暴露误解/答错待重学。note 写具体证据而非空话。reset 可清空一个/全部（仅纠正自己误记或演示）。',
    parameters: {
      action: { type: 'string', required: true, enum: ['mark', 'reset'], description: 'mark=记录证据；reset=清空。' },
      concept: { type: 'string', description: 'mark 必填：概念 id 或准确名称；reset 省略则清空全部。' },
      status: { type: 'string', enum: ['seen', 'practiced', 'mastered', 'review'], description: 'mark 用：证据对应的状态。' },
      note: { type: 'string', description: 'mark 用：具体证据或薄弱点，如“预测分页置换命中3次，答对”。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        const r = markProgress(course, args);
        if (args.action === 'reset') return `学习地图已重置（${args.concept || '全部概念'}）。` + saveNow();
        return `学习地图已更新：${r.concept}「${r.label}」→ ${STATUS_LABELS[r.status] || r.statusLabel}${r.note ? `；证据：${r.note}` : ''}。` + saveNow();
      } catch (err) { return `学习地图未更新：${err.message}`; }
    },
  });
  ctx.tools.register(progressTool);
  ctx.tools.register({ ...progressTool, name: 'motor_progress', description: '兼容旧对话的学习地图工具，等同 classroom_progress；适用于当前打开的任意课程。' });

  /* ── 6. 通用回读 ── */
  ctx.tools.register(defineTool({
    name: 'classroom_read',
    description: '读取当前学习现场的权威快照：课程/资料依据、当前是第几页、白板的标题/导入/全部内容块、随堂题与学习者选择（含对错和解析）、学习者在「你的粉笔」亲手写的便签原话、学习地图每项状态及对应页码、页面目录、浏览历史能否后退/前进、最近动作与书库。学习者作答、拖了滑块、写了便签或发问后先读它，再针对其原话回应。motor_lab(action="read") 也可用。',
    parameters: {},
    output: textOutput,
    execute: (_args, run) => { bind(run); return studioSnapshot(db) + saveNow(); },
  }));

  /* ── 7. 电机互动实验台（内置课） ── */
  ctx.tools.register(defineTool({
    name: 'motor_lab',
    description: '内置直流电机课的四模式互动实验台（只对 dc-motor 可用）。action="set" 切模式/调参数；action="read" 回读课堂快照（等同 classroom_read）。参数只传要改的：mode=motor（剖面：U 0–240V, phi 0.5–1.2, rAdd 0–4Ω, load 0–110N·m, polarity 1/-1）；curve（稳态 n–T，样机 UN=220V IN=41.4A Ra=0.4Ω CeΦN=0.136）：U/phi/rAdd/load；scope（二阶阶跃，R=1.2Ω L=4mH Ke=Kt=0.08）：U 0–36V, J 0.8–8 kg·cm², load 0–1.2N·m；select（梯形周期选型，默认 J=1.6、TL=0.2、nL=1500、Tcycle=100 对应课件例1峰值≈1.457N·m、有效值≈0.810N·m）：TL,J,nL,Tcycle,ratedTorque,maxTorque,ratedSpeed。先预测再实验；若当前是通用自编课程请用 lesson_page 的 code/table/steps，而非调用本工具。',
    parameters: {
      action: { type: 'string', required: true, enum: ['set', 'read'], description: 'set=设置/布置；read=回读。' },
      mode: { type: 'string', enum: ['motor', 'curve', 'scope', 'select'], description: 'set 用：实验台模式；省略沿用当前模式。' },
      params: { type: 'object', additionalProperties: true, description: 'set 用：只填要改的数值参数，如 {"U":110} 或 {"J":4,"load":0.12}。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        if ((args.action || 'set') === 'read') return studioSnapshot(db) + saveNow();
        if (course.kind !== 'motor') return '当前是自编通用课程，没有电机实验台。请回到电机课（classroom_course select dc-motor）或继续用 lesson_page / classroom_quiz。';
        const r = setLab(course, args);
        const p = r.params;
        const paramText = Object.entries(p).map(([k, v]) => `${k}=${v}`).join('，');
        const t = r.telemetry;
        let reading = '';
        if (r.mode === 'curve') reading = `n0=${t.n0} r/min，n=${t.n} r/min，I=${t.current} A，T=${t.torque} N·m，E=${t.backEmf} V。`;
        else if (r.mode === 'motor') reading = `n=${t.n} r/min，I=${t.current} A，T=${t.torque} N·m，E=${t.backEmf} V。`;
        else if (r.mode === 'scope') reading = `τm=${(t.tauM * 1000).toFixed(1)} ms，τe=${(t.tauE * 1000).toFixed(2)} ms，稳态转速=${t.steadyRpm} r/min，起始电流≈${t.startingCurrent} A，升至63.2%时间=${t.riseTime === null ? '—' : (t.riseTime * 1000).toFixed(1) + ' ms'}。`;
        else reading = `峰值需求=${t.peakTorque} N·m，有效值需求=${t.torqueRms} N·m，综合=${t.pass ? '通过' : '不通过'}。`;
        return `实验台已切到「${r.modeLabel}」：${paramText}。读数：${reading} 屏幕已经同步。建议先让学习者预测再观察；实验后用 classroom_read 或 motor_lab read 回读其最新动作。` + saveNow();
      } catch (err) { return `实验台未更新：${err.message}`; }
    },
  }));

  /* ── 8. 旧电机白板别名：已有电机对话继续可用；每次 show 都追加可回访的新页 ── */
  ctx.tools.register(defineTool({
    name: 'motor_whiteboard',
    description: '兼容旧电机对话：把一屏直流电机讲解追加到右侧讲堂（每次 show 新建一页，旧页可从目录回访，不是覆盖删除；学习者的便签与地图保留）。若要修订电机课的某页而非新增，目前可用 lesson_page(action="update",pageId)（任何课程都可用）。块同通用：formula/formulas/points/steps/callout/compare/note/formula。公式用 E_a、T_em、Φ、ω、τ、Δ 等写法。教其他主题请改用 lesson_page。',
    parameters: {
      action: { type: 'string', required: true, enum: ['show', 'clear'], description: 'show=追加一页新讲解；clear=仅清空当前页（不删旧页）。' },
      title: { type: 'string', required: true, description: '本页标题，短而像问题/结论。' },
      stage: { type: 'integer', description: '可选，电机课阶段 1–6：1原理结构 2稳态特性 3控制方法 4起动制动 5动态响应 6电机选型。' },
      kicker: { type: 'string', description: '可选小眉题，省略按阶段名。' },
      lead: { type: 'string', description: '可选导入段，1–2句。' },
      blocks: blocksParam,
      keepQuiz: { type: 'boolean', description: '可选，默认false：新页是否沿用旧页的随堂题。' },
    },
    output: textOutput,
    execute: (args, run) => {
      try {
        bind(run);
        const course = db.courses[db.activeCourseId];
        if (course.kind !== 'motor') return '当前不是电机课。其他主题请用 lesson_page(action="add"/"update") 写多页白板。';
        const r = setBoard(course, args);
        const b = r.board;
        const quizNote = args.keepQuiz ? '本页沿用旧随堂题。' : '本页暂无随堂题。';
        return `已新增第 ${course.pages.length}/${course.pages.length} 页 ${r.page.id}（第 ${b.revision} 版·第 ${course.stage} 幕）：《${b.title || '空白'}》，${b.blocks.length} 个内容块。${quizNote}旧页完整保留在页面目录。接下来可用 motor_lab 布置实验，或用 classroom_quiz 出题。` + saveNow();
      } catch (err) { return `白板未更新：${err.message}`; }
    },
  }));
}

const ASSETS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/engine.js': ['engine.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml; charset=utf-8'],
};

function send(res, status, type, body) {
  if (res.writableEnded) return;
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function json(res, status, value) {
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
}

async function readJsonBody(req, limit = 256 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not object');
    return value;
  } catch {
    throw new Error('请求体不是有效 JSON 对象');
  }
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  let sub = url.pathname;
  if (sub === ROUTE) sub = '/';
  else if (sub.startsWith(`${ROUTE}/`)) sub = sub.slice(ROUTE.length);

  if (sub === '/api/state') {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method not allowed' });
    return json(res, 200, { ok: true, state: viewState(db) });
  }
  if (sub === '/api/action') {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' });
    let body;
    try { body = await readJsonBody(req); } catch (err) { return json(res, 400, { ok: false, error: err.message }); }
    try {
      const result = applyStudioAction(db, body);
      saveNow();
      return json(res, 200, { ok: true, state: viewState(db), changed: result.changed !== false });
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message || '操作失败', state: viewState(db) });
    }
  }
  if (sub === '/api/health') {
    return json(res, 200, {
      ok: true, name, version: VERSION, schema: db.schema, workspace: boundCwd,
      courses: listCourses(db).map((c) => ({ id: c.id, kind: c.kind, pages: c.pages })),
      modes: Object.keys(LAB_MODES), persistence: lastSaveError || 'ok',
    });
  }
  const asset = ASSETS[sub];
  if (asset && (req.method === 'GET' || req.method === 'HEAD')) {
    try {
      const body = await readFile(path.join(HERE, 'web', asset[0]));
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'content-type': asset[1], 'content-length': body.length, 'cache-control': 'no-store' });
        res.end();
      } else send(res, 200, asset[1], body);
      return;
    } catch {
      return send(res, 500, 'text/plain; charset=utf-8', '页面资源读取失败');
    }
  }
  if (sub.startsWith('/api/')) return json(res, 404, { ok: false, error: 'not found' });
  return send(res, 404, 'text/plain; charset=utf-8', '404 · 共学讲堂在这里');
}

function registerRoutes(ctx) {
  const ws = ctx.webServer;
  ctx.effect(() => ws.register({
    kind: 'prefix',
    path: ROUTE,
    auth: 'required',
    handler: (req, res) => {
      handle(req, res).catch((err) => {
        console.error('[dsh-classroom] route error:', err?.message || err);
        if (!res.headersSent) json(res, 500, { ok: false, error: '课堂服务内部错误' });
        else if (!res.writableEnded) res.end();
      });
    },
  }), 'dsh-classroom: http routes');
}

export function apply(ctx) {
  registerTools(ctx);
  ctx.inject(['systemPrompt'], (scope) => {
    scope.systemPrompt.section({
      name: 'classroom:teaching', order: 905, interpolate: false, text: TEACHING_PROTOCOL,
    });
  });
  ctx.inject(['webServer'], (scope) => registerRoutes(scope));
  console.log('[dsh-classroom] ready: general classroom tools + motor lab + workspace library at ' + ROUTE);
}

// 只供单测：重置内存书库/绑定，不写磁盘。
export const __test__ = { reset() { db = createStudioState(); boundCwd = null; lastSaveError = ''; }, get db() { return db; } };
