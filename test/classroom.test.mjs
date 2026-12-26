import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState, normalizeBlocks, setBoard, setLab, askQuiz, markProgress, applyUiAction, snapshot,
} from '../lib/classroom.js';

test('初始课堂：第 2 幕样稿、稳态实验台、预置随堂题与三盏地图灯', () => {
  const s = createInitialState();
  assert.equal(s.stage, 2);
  assert.equal(s.board.author, 'sample');
  assert.equal(s.lab.mode, 'curve');
  assert.equal(s.quiz.id, 'sample-q1');
  assert.equal(s.quiz.selected, null);
  assert.deepEqual(['c1', 'c2', 'c4'].map((id) => s.progress[id].status), ['seen', 'seen', 'seen']);
  assert.equal(s.events.length, 0);
  assert.match(snapshot(s), /实时读数：理想空载转速 n0=1617\.6 r\/min；工作转速 n=1495\.9 r\/min/);
});

test('白板：整屏替换、自动幕题、清题与保留题；非法块被过滤', () => {
  const s = createInitialState();
  setBoard(s, {
    stage: 3,
    title: '弱磁：更快但更软',
    lead: '保持 U_a 和负载不变，减弱 Φ。',
    blocks: [
      { type: 'formulas', items: ['n_0 = U_a / (C_e Φ)', 'Δn = R_a T_em / (C_e C_t Φ²)'] },
      { type: 'points', title: '三笔账', items: ['**空载转速升高**：n0 反比 Φ', '斜率变陡：Δn 反比 Φ²'] },
      { type: 'callout', tone: 'warn', text: '不能让励磁断流。' },
      { type: 'bogus', text: 'drop me' },
      { type: 'points', items: [] },
    ],
  });
  assert.equal(s.stage, 3);
  assert.equal(s.board.author, 'ai');
  assert.equal(s.board.revision, 2);
  assert.match(s.board.kicker, /第 03 幕/);
  assert.equal(s.board.blocks.length, 3);
  assert.equal(s.quiz, null, '换板默认撤下旧题');
  assert.match(snapshot(s), /白板第 2 版（AI 刚写入）/);

  askQuiz(s, { question: '弱磁后带载电流？', options: ['变小', '变大'], correctIndex: 1 });
  const before = s.quiz.id;
  setBoard(s, { stage: 3, title: '改写但保留题', keepQuiz: true, blocks: [{ type: 'note', text: '一句小注' }] });
  assert.equal(s.quiz.id, before);
  assert.equal(s.board.revision, 3);

  setBoard(s, { action: 'clear' });
  assert.equal(s.board.title, '');
  assert.equal(s.board.blocks.length, 0);
  assert.equal(s.quiz, null);
  assert.throws(() => setBoard(s, { title: '', blocks: [{ type: 'bogus' }] }), /至少一项/);
  assert.deepEqual(normalizeBlocks('not-array'), []);
  assert.equal(normalizeBlocks([{ type: 'callout', text: 'ok', tone: 'hack' }])[0].tone, 'key');
});

test('实验台：只发送变化量，按模式夹紧并丢弃未知/非有限输入', () => {
  const s = createInitialState();
  setLab(s, { mode: 'curve', params: { U: 110 } });
  assert.equal(s.lab.curve.U, 110);
  assert.equal(s.lab.curve.phi, 1);
  assert.equal(s.lab.curve.rAdd, 0);
  assert.equal(s.lab.mode, 'curve');
  setLab(s, { action: 'set', params: { phi: 99, bogus: 3, rAdd: Number.NaN } });
  assert.equal(s.lab.curve.phi, 1.2, '上界 1.2');
  assert.equal(s.lab.curve.rAdd, 0, 'NaN 被忽略');
  setLab(s, { mode: 'scope', params: { U: 24, J: 4, load: 0.12 } });
  assert.equal(s.lab.mode, 'scope');
  assert.equal(s.lab.scope.J, 4);
  assert.equal(s.lab.scope.U, 24);
  assert.equal(s.lab.scope.load, 0.12);
  setLab(s, { mode: 'motor', params: { polarity: 0 } });
  assert.equal(s.lab.motor.polarity, 1, '非负数极性为 1');
  setLab(s, { mode: 'motor', params: { polarity: -7 } });
  assert.equal(s.lab.motor.polarity, -1, '负数极性归一到 -1');
  setLab(s, { mode: 'select', params: { ratedSpeed: 100000, TL: -10 } });
  assert.equal(s.lab.select.ratedSpeed, 6000);
  assert.equal(s.lab.select.TL, 0.05);
  assert.equal(s.lab.select.ratedTorque, 1, '未发送的字段保持默认');
  assert.throws(() => setLab(s, { mode: 'nope' }), /未知的实验台模式/);
  assert.match(setLab(s, { action: 'read' }).snapshot, /实验台：选型体检/);
});

test('随堂题：2–4 个选项、下标校验，未答时老师快照含备课信息', () => {
  const s = createInitialState();
  assert.throws(() => askQuiz(s, { question: 'x', options: ['only one'] }), /2–4/);
  assert.throws(() => askQuiz(s, { question: 'x', options: ['a', 'b'], correctIndex: 2 }), /下标/);
  askQuiz(s, { question: '哪一个？', options: ['甲', '乙', '丙'], correctIndex: 2, hint: '想想斜率', explanation: '因为 Φ²。' });
  const snap = snapshot(s);
  assert.match(snap, /作答状态：未作答/);
  assert.match(snap, /正确选项：C/);
  assert.match(snap, /（作答后才显示的解析）因为 Φ²。/);
  s.quiz = null;
  assert.match(snapshot(s), /当前没有随堂题/);
});

test('作答规则：只能答当前题一次；错答可回读，题更新后旧点击被拒', () => {
  const s = createInitialState();
  assert.throws(() => applyUiAction(s, { type: 'quiz.answer', quizId: 'old', index: 0 }), /已经更新/);
  assert.throws(() => applyUiAction(s, { type: 'quiz.answer', quizId: s.quiz.id, index: 8 }), /下标无效/);
  applyUiAction(s, { type: 'quiz.answer', quizId: s.quiz.id, index: 0 });
  assert.equal(s.quiz.selected, 0);
  assert.ok(s.quiz.answeredAt > 0);
  let snap = snapshot(s);
  assert.match(snap, /学习者选择了 A\./);
  assert.match(snap, /判定：错误（正确选项：B）/);
  assert.throws(() => applyUiAction(s, { type: 'quiz.answer', quizId: s.quiz.id, index: 1 }), /不能重复提交/);
  askQuiz(s, { question: '新题', options: ['对', '错'], correctIndex: 0 });
  assert.equal(s.quiz.selected, null);
  assert.throws(() => applyUiAction(s, { type: 'quiz.answer', quizId: 'sample-q1', index: 1 }), /已经更新/);
});

test('共写白板：学习者便签独立保存，AI 重写整屏不冲掉，snapshot 回传原话', () => {
  const s = createInitialState();
  assert.deepEqual(s.notes, []);
  assert.match(snapshot(s), /【学习者在白板上写的】\n（还没有。/);
  applyUiAction(s, { type: 'note.add', text: '  我觉得弱磁后电流会变小，因为 Φ 小了……  ' });
  assert.equal(s.notes.length, 1);
  assert.equal(s.notes[0].text, '我觉得弱磁后电流会变小，因为 Φ 小了……');
  assert.ok(s.notes[0].at > 0);
  let snap = snapshot(s);
  assert.match(snap, /【学习者在白板上写的】\n1\. 我觉得弱磁后电流会变小/);
  assert.match(snap, /ui\.note\.add 我觉得弱磁后电流会变小/);

  setBoard(s, {
    stage: 3, title: '弱磁三笔账', lead: '带载时维持同样转矩需要更大的 Ia。',
    blocks: [{ type: 'formula', text: 'T_em = K_t Φ I_a' }],
  });
  assert.equal(s.notes.length, 1, '老师改板书不删除学习者的原话');
  snap = snapshot(s);
  assert.match(snap, /白板第 2 版（AI 刚写入）：《弱磁三笔账》/);
  assert.match(snap, /1\. 我觉得弱磁后电流会变小/);

  applyUiAction(s, { type: 'note.add', text: '第一行\n第二行' });
  assert.equal(s.notes.length, 2);
  assert.match(snapshot(s), /2\. 第一行 \/ 第二行/, '多行便签在快照里保留分隔');
  const id = s.notes[0].id;
  applyUiAction(s, { type: 'note.remove', id });
  assert.equal(s.notes.length, 1);
  assert.equal(s.notes[0].text, '第一行\n第二行');
  assert.throws(() => applyUiAction(s, { type: 'note.remove', id }), /已经不在/);
  assert.throws(() => applyUiAction(s, { type: 'note.add', text: '   \n  ' }), /先写下一句话/);
});

test('共写白板：单条最多 240 字、最多 20 条，重置课堂一并清空', () => {
  const s = createInitialState();
  applyUiAction(s, { type: 'note.add', text: '长'.repeat(300) });
  assert.equal([...s.notes[0].text].length, 240);
  for (let i = 1; i < 20; i += 1) applyUiAction(s, { type: 'note.add', text: `便签 ${i}` });
  assert.equal(s.notes.length, 20);
  assert.throws(() => applyUiAction(s, { type: 'note.add', text: '第21条' }), /先擦掉一条/);
  applyUiAction(s, { type: 'note.remove', id: s.notes[3].id });
  applyUiAction(s, { type: 'note.add', text: '补回一条' });
  assert.equal(s.notes.length, 20);
  applyUiAction(s, { type: 'demo.reset' });
  assert.deepEqual(s.notes, []);
  assert.match(snapshot(s), /（还没有。/);
});

test('UI 滑块、预设与模式操作写进同一份状态并留下可读事件', () => {
  const s = createInitialState();
  applyUiAction(s, { type: 'lab.update', mode: 'curve', params: { U: 110 } });
  assert.equal(s.lab.curve.U, 110);
  assert.match(snapshot(s), /ui\.lab\.update curve \{"U":110\}/);
  applyUiAction(s, { type: 'lab.preset', preset: 'weak-field' });
  assert.equal(s.lab.curve.phi, 0.9);
  assert.equal(s.lab.curve.U, 220, '预设回到完整样机工况');
  let snap = snapshot(s);
  assert.match(snap, /工作转速 n=1647 r\/min/);
  assert.match(snap, /电枢电流 I=46 A/);
  applyUiAction(s, { type: 'lab.mode', mode: 'select' });
  assert.equal(s.lab.mode, 'select');
  assert.match(snapshot(s), /峰值需求=1\.457 N·m；周期有效值=0\.81 N·m；.+综合=通过/);
  assert.throws(() => applyUiAction(s, { type: 'lab.preset', preset: 'unknown' }), /未知预设/);
  assert.throws(() => applyUiAction(s, { type: 'lab.mode', mode: 'x' }), /未知实验台模式/);
  assert.throws(() => applyUiAction(s, { type: 'lab.update', mode: 'curve', params: { nope: 1 } }), /没有可更新/);
  assert.throws(() => applyUiAction(s, { type: 'hack' }), /未知操作/);
});

test('学习地图：按 id 或准确名称记证据；重置单点或全图；错误不污染', () => {
  const s = createInitialState();
  markProgress(s, { action: 'mark', concept: 'c8', status: 'seen', note: '预测 Φ 减小使 n0 升' });
  assert.equal(s.progress.c8.status, 'seen');
  assert.match(s.progress.c8.note, /Φ 减小/);
  markProgress(s, { action: 'mark', concept: '换向器为什么不可少', status: 'mastered', note: '能解释换向' });
  assert.equal(s.progress.c2.status, 'mastered');
  assert.equal(s.progress.c1.status, 'seen');
  assert.throws(() => markProgress(s, { action: 'mark', concept: 'c99', status: 'seen' }), /未知知识点/);
  assert.throws(() => markProgress(s, { action: 'mark', concept: 'c1', status: 'expert' }), /status 只能是/);
  markProgress(s, { action: 'reset', concept: 'c8' });
  assert.equal(s.progress.c8.status, 'untouched');
  assert.equal(s.progress.c2.status, 'mastered');
  markProgress(s, { action: 'reset' });
  assert.ok(Object.values(s.progress).every((p) => p.status === 'untouched' && p.note === ''));
  assert.match(snapshot(s), /c1 电磁力矩从哪来：未探索/);
});

test('事件日志有上限且空教室重置恢复预置样稿', () => {
  const s = createInitialState();
  for (let i = 0; i < 40; i += 1) applyUiAction(s, { type: 'lab.update', mode: 'curve', params: { U: 100 + i } });
  assert.equal(s.events.length, 30);
  assert.equal(s.lab.curve.U, 139);
  askQuiz(s, { question: '将被重置', options: ['a', 'b'], correctIndex: 0 });
  applyUiAction(s, { type: 'quiz.answer', quizId: s.quiz.id, index: 1 });
  setBoard(s, { stage: 4, title: '临时内容' });
  applyUiAction(s, { type: 'lab.mode', mode: 'scope' });
  applyUiAction(s, { type: 'demo.reset' });
  assert.equal(s.stage, 2);
  assert.equal(s.board.author, 'sample');
  assert.equal(s.lab.mode, 'curve');
  assert.equal(s.quiz.id, 'sample-q1');
  assert.equal(s.quiz.selected, null);
  assert.equal(s.progress.c8.status, 'untouched');
  assert.ok(s.events.length <= 30);
  assert.match(snapshot(s), /当前没有随堂题|题号 sample-q1/);
});
