import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStudioState, hydrateStudio, listCourses, createLesson, selectCourse, deleteCourse,
  setOutline, addLessonPage, setConceptPage, applyStudioAction, viewState, studioSnapshot,
} from '../lib/studio.js';
import { setBoard, setLab, askQuiz, markProgress, applyUiAction, navigatePage } from '../lib/classroom.js';

test('书库：内置电机课起步；新建自编课后自动切换，可再切回', () => {
  const db = createStudioState();
  assert.equal(db.activeCourseId, 'dc-motor');
  assert.equal(listCourses(db).length, 1);
  const c = createLesson(db, { title: '进程调度', subtitle: 'CPU 如何挑下一个进程', sources: ['资料/调度.md'] });
  assert.equal(db.activeCourseId, c.courseId);
  assert.equal(c.kind, 'lesson');
  assert.equal(listCourses(db).length, 2);
  assert.match(listCourses(db).find((x) => x.active).title, /进程调度/);
  selectCourse(db, 'dc-motor');
  assert.equal(db.courses[db.activeCourseId].kind, 'motor');
  assert.throws(() => deleteCourse(db, 'dc-motor'), /不能删除/);
  deleteCourse(db, c.courseId);
  assert.equal(listCourses(db).length, 1);
});

test('自编课：大纲、多页、代码/表、随堂题各自独立且按顺序可回访', () => {
  const db = createStudioState();
  const c = createLesson(db, { title: '进程调度', sources: ['调度.md'] });
  const out = setOutline(c, {
    stages: [{ label: '先到先得', short: 'FCFS' }, { label: '短作业优先', short: 'SJF' }],
    concepts: [{ label: 'FCFS 的排队规则' }, { label: 'SJF 的护航效应', stage: 's2' }],
  });
  assert.deepEqual(out.stages.map((s) => s.id), ['s1', 's2']);
  assert.deepEqual(out.concepts.map((x) => [x.id, x.stage]), [['k1', 's1'], ['k2', 's2']]);
  assert.equal(c.stage, 's1');

  const p1 = addLessonPage(c, {
    title: '先到先得：公平，但平均等待短吗？', stage: '1', conceptIds: ['k1'],
    blocks: [
      { type: 'points', title: '规则', items: ['按到达顺序排队', '**非抢占**'] },
      { type: 'table', title: '一个小例子', headers: ['进程', '到达', '服务'], rows: [['P1', '0', '7'], ['P2', '2', '4']] },
    ],
  });
  assert.equal(p1.page.id, 'p1');
  assert.equal(c.board.title, '先到先得：公平，但平均等待短吗？');
  assert.equal(c.board.blocks[1].type, 'table');
  assert.equal(c.board.blocks[1].rows[0][0], 'P1');
  askQuiz(c, { question: 'FCFS 是抢占式吗？', options: ['是', '不是'], correctIndex: 1, explanation: '先到者一直运行完。' });
  const q1 = c.quiz.id;
  assert.equal(viewState(db).stages.length, 2);

  const p2 = addLessonPage(c, {
    title: '短作业优先：总等待更短，但谁可能饿死？', stage: 's2', conceptIds: ['k1', 'k2'],
    blocks: [
      { type: 'formulas', items: ['等待时间 W = 开始时间 − 到达时间'] },
      { type: 'code', language: 'python', title: '按服务时间选下一个', text: 'def pick(ready):\n    return min(ready, key=lambda p: p.burst)' },
      { type: 'callout', tone: 'warn', title: '护航效应', text: '一个长作业被源源不断的短作业一直插队。' },
    ],
  });
  assert.equal(p2.page.id, 'p2');
  assert.equal(c.pages.length, 2);
  assert.equal(c.currentPageId, 'p2');
  assert.equal(c.board.revision, 2);
  assert.equal(c.board.blocks[1].type, 'code');
  assert.equal(c.board.blocks[1].text.split('\n').length, 2);
  assert.equal(c.quiz, null, '新页不继承上一页题目');
  assert.equal(c.pages[0].quiz.id, q1, '上一页的题仍在原页');
  askQuiz(c, { question: '短作业不断到来时，长作业可能？', options: ['更快完成', '长期得不到 CPU'], correctIndex: 1 });
  const q2 = c.quiz.id;
  assert.notEqual(q1, q2);
  assert.equal(c.pages[0].board.title, '先到先得：公平，但平均等待短吗？');
  assert.deepEqual(viewState(db).nav.pages.map((p) => [p.id, p.current]), [['p1', false], ['p2', true]]);

  // 回读：有页码、可回访、能看到代码/表格/未作答题目，不泄题给学习者但模型看到备课信息。
  let snap = studioSnapshot(db);
  assert.match(snap, /自编通用课程/);
  assert.match(snap, /当前页：2\/2 p2/);
  assert.match(snap, /def pick\(ready\):/);
  assert.match(snap, /护舰效应|护航效应/);
  assert.match(snap, /正确选项：B/);
  assert.match(snap, /p1 第1页《先到先得/);
});

test('回访：后退/前进精确恢复那一页的板书、随堂题、实验台；分叉新页清掉前进分支', () => {
  const db = createStudioState();
  const m = db.courses['dc-motor'];
  const quiz0 = m.quiz.id;
  setBoard(m, { stage: 3, title: '弱磁：更快但更软', blocks: [{ type: 'points', items: ['n0 反比 Φ'] }] });
  setLab(m, { mode: 'curve', params: { phi: 0.9 } });
  askQuiz(m, { question: '弱磁后工作转速？', options: ['升高', '不变'], correctIndex: 0 });
  const quizWeak = m.quiz.id;
  applyUiAction(m, { type: 'note.add', text: '我先猜：带载转速升，但转速降也变大。' });
  markProgress(m, { action: 'mark', concept: 'c8', status: 'seen', note: '读完弱磁' });
  assert.deepEqual(m.pages.map((p) => p.id), ['m-seed', 'm-1']);
  setBoard(m, { stage: 4, title: '起动为什么要限流？', blocks: [{ type: 'callout', tone: 'warn', text: '起动电流很大。' }] });
  assert.deepEqual(m.pages.map((p) => p.id), ['m-seed', 'm-1', 'm-2']);
  assert.equal(m.pages[0].quiz.id, quiz0);
  assert.equal(m.pages[1].quiz.id, quizWeak);
  assert.equal(m.pages[1].lab.curve.phi, 0.9);

  // 后退两页回到最初样稿：题目、实验台与板书都恢复原样，便签/地图仍属于整门课。
  assert.equal(applyStudioAction(db, { type: 'page.back' }).changed, true);
  assert.equal(m.board.title, '弱磁：更快但更软');
  assert.equal(m.quiz.id, quizWeak);
  assert.equal(m.lab.curve.phi, 0.9);
  assert.equal(m.pages.length, 3, '回看不删页');
  applyStudioAction(db, { type: 'page.back' });
  assert.equal(m.board.author, 'sample');
  assert.equal(m.quiz.id, quiz0);
  assert.equal(m.pages.length, 3);
  assert.equal(m.notes.length, 1);
  assert.equal(m.progress.c8.status, 'seen');
  assert.match(studioSnapshot(db), /我先猜：带载转速升/);

  // 前进一页恢复弱磁页，再前进到起动；按历史中的任意一页也能直达。
  applyStudioAction(db, { type: 'page.forward' });
  assert.equal(m.board.title, '弱磁：更快但更软');
  assert.equal(m.quiz.id, quizWeak);
  applyStudioAction(db, { type: 'page.go', pageId: 'm-2' });
  assert.equal(m.board.title, '起动为什么要限流？');
  assert.equal(viewState(db).nav.canBack, true);
  assert.equal(viewState(db).nav.canForward, false);

  // 从中间页分叉：新页丢弃原来的“前进”分支，但所有旧页都还在目录。
  navigatePage(m, { direction: 'back' });
  setBoard(m, { stage: 5, title: '时间常数：转速多快跟上？', blocks: [{ type: 'note', text: 'τm = J ω0 / Ts' }] });
  assert.equal(m.currentPageId, 'm-3');
  assert.deepEqual(m.history, ['m-seed', 'm-1', 'm-3']);
  assert.equal(m.historyIndex, 2);
  assert.equal(viewState(db).nav.canForward, false);
  assert.equal(m.pages.length, 4);
  assert.equal(m.quiz, null);

  // 回到旧的弱磁页，作答只改那一页的题；前进分支回到新页不受影响。
  applyStudioAction(db, { type: 'page.go', pageId: 'm-1' });
  applyUiAction(m, { type: 'quiz.answer', quizId: quizWeak, index: 0 });
  assert.equal(m.pages.find((p) => p.id === 'm-1').quiz.selected, 0);
  applyStudioAction(db, { type: 'page.go', pageId: 'm-3' });
  assert.equal(m.board.title, '时间常数：转速多快跟上？');
  assert.equal(m.quiz, null);
});

test('自编课：修订当前页保留题且不增页；坏输入不污染已写内容', () => {
  const db = createStudioState();
  const c = createLesson(db, { title: '缓存', sources: [] });
  setOutline(c, { stages: ['直接映射', '组相联'], concepts: ['冲突未命中', '替换策略'] });
  addLessonPage(c, { title: '同一索引就一定命中吗？', stage: 1, blocks: [{ type: 'note', text: '索引相同也可能冲突。' }] });
  askQuiz(c, { question: '直接映射会冲突吗？', options: ['会', '不会'], correctIndex: 0 });
  const before = c.quiz.id;
  const r = addLessonPage(c, { action: 'update', pageId: 'p1', title: '同一索引不一定命中', blocks: [{ type: 'compare', leftTitle: '命中', leftText: '标记相同且有效', rightTitle: '冲突', rightText: '标记不同' }] });
  assert.equal(r.updated, true);
  assert.equal(c.pages.length, 1);
  assert.equal(c.quiz.id, before);
  assert.equal(c.board.blocks[0].type, 'compare');
  assert.throws(() => addLessonPage(c, { pageId: 'p99', title: '不存在' }), /找不到/);
  assert.throws(() => addLessonPage(c, { title: '坏概念', conceptIds: ['k99'] }), /未知概念/);
  assert.equal(c.pages.length, 1);
  assert.equal(c.board.title, '同一索引不一定命中');
  const concept = setConceptPage(c, { concept: 'k1', pageId: 'p1' }).concept;
  assert.equal(concept.pageId, 'p1');
  assert.match(studioSnapshot(db), /k1 冲突未命中（阶段 s1；对应 p1《同一索引不一定命中》）/);
  // 自编课的“重置”只清学习证据，不清掉已经写完的页。
  applyUiAction(c, { type: 'note.add', text: '直接映射换回来就冲突了' });
  markProgress(c, { action: 'mark', concept: 'k1', status: 'practiced', note: '答对' });
  applyStudioAction(db, { type: 'demo.reset' });
  assert.equal(c.pages.length, 1);
  assert.equal(c.progress.k1.status, 'untouched');
  assert.equal(c.notes.length, 1);
});

test('保存/恢复：整库可 JSON 往返；自编书页、进度、便签、浏览历史不丢，坏文件回退', () => {
  const db = createStudioState();
  const c = createLesson(db, { title: '虚拟内存', subtitle: '页表与缺页', sources: ['操作系统.md'] });
  setOutline(c, { stages: ['地址翻译', '页面置换'], concepts: ['页表项', 'LRU'] });
  addLessonPage(c, { title: '虚拟地址怎样变成物理地址？', stage: 1, conceptIds: ['k1'], blocks: [{ type: 'steps', items: ['查页表', '拼帧号'] }] });
  askQuiz(c, { question: '页号用来查什么？', options: ['页表', '物理帧'], correctIndex: 0 });
  applyUiAction(c, { type: 'note.add', text: '页内偏移不翻译。' });
  markProgress(c, { action: 'mark', concept: 'k1', status: 'practiced', note: '答对页表查询' });
  addLessonPage(c, { title: 'LRU 为什么可能实现很贵？', stage: 2, blocks: [{ type: 'note', text: '需要记录访问先后。' }] });
  const restored = hydrateStudio(JSON.parse(JSON.stringify(db)));
  assert.equal(restored.activeCourseId, c.courseId);
  const r = restored.courses[c.courseId];
  assert.equal(r.pages.length, 2);
  assert.equal(restored.courses['dc-motor'].pages.length, 1, '内置电机课也原样保存在同一书库');
  assert.equal(r.currentPageId, 'p2');
  assert.equal(r.board.title, 'LRU 为什么可能实现很贵？');
  assert.equal(r.pages[0].board.title, '虚拟地址怎样变成物理地址？');
  assert.equal(r.progress.k1.status, 'practiced');
  assert.equal(r.notes[0].text, '页内偏移不翻译。');
  assert.equal(r.historyIndex, 1);
  assert.equal(studioSnapshot(restored).includes('LRU 为什么可能实现很贵'), true);
  assert.equal(hydrateStudio({ nope: true }).courses['dc-motor'].kind, 'motor');
});
