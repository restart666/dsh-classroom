import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOTOR, RATED_TORQUE, CURVE_PRESETS, DEFAULT_CURVE, DEFAULT_DYNAMIC, SELECT_DEFAULTS,
  DYN_MODEL, solveCurve, solveMotor, simulateDynamic, solveSelection, telemetry,
} from '../lib/engine.js';

const near = (actual, expected, eps = 0.05, msg = '') => {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg} expected ${expected}±${eps}, got ${actual}`);
};

test('额定点与课件样机一致：220 V、41.4 A、约 1500 r/min', () => {
  const c = solveCurve();
  near(c.current, MOTOR.IN, 0.01, 'Ia');
  near(c.torque, RATED_TORQUE, 0.01, 'Tem');
  near(c.backEmf, 220 - 0.4 * 41.4, 0.01, 'Ea');
  near(c.n0, 1617.65, 0.05, 'n0');
  near(c.n, 1495.9, 0.1, 'n');
  near(c.deltaN, 121.8, 0.1, 'delta n');
  near(c.K, 0.136 * 60 / (2 * Math.PI), 1e-12, 'SI constants');
  assert.equal(c.stalled, false);
});

test('降压 110 V：机械特性平行下移，带载转速约 687 r/min', () => {
  const base = solveCurve({ ...DEFAULT_CURVE });
  const c = solveCurve({ ...DEFAULT_CURVE, U: 110 });
  near(c.n0, base.n0 / 2, 0.05);
  near(c.deltaN, base.deltaN, 0.1, 'same slope');
  near(c.n, 687.1, 0.1);
  near(c.current, 41.4, 0.01);
  near(c.K, base.K, 1e-12);
});

test('弱磁 0.9Φ：n0 反比于 Φ、Δn 反比于 Φ²，工作点约 1647 r/min', () => {
  const base = solveCurve();
  const c = solveCurve({ ...DEFAULT_CURVE, phi: 0.9 });
  near(c.n0, base.n0 / 0.9, 0.1);
  near(c.deltaN, base.deltaN / 0.81, 0.2);
  near(c.n, 1647.0, 0.15);
  near(c.current, 41.4 / 0.9, 0.02);
  assert.equal(c.overRated, true, '弱磁带同样负载会过流');
  assert.ok(c.K < base.K, '磁通减小使 Ke/Kt 同比减小');
});

test('串阻 1.65 Ω：空载转速不变、斜率随总电阻变陡，约 994 r/min', () => {
  const base = solveCurve();
  const c = solveCurve({ ...DEFAULT_CURVE, rAdd: 1.65 });
  near(c.n0, base.n0, 0.01);
  near(c.deltaN, base.deltaN * (0.4 + 1.65) / 0.4, 0.2);
  near(c.n, 993.6, 0.15);
  near(c.R, 2.05, 1e-12);
  near(c.current, 41.4, 0.01);
});

test('带载至超过堵转转矩会堵转，而不是算出负转速', () => {
  const c = solveCurve({ U: 10, phi: 1, rAdd: 0, load: 50 });
  assert.equal(c.stalled, true);
  near(c.omega, 0, 1e-12);
  near(c.n, 0, 1e-12);
  near(c.current, 25, 1e-9);
  near(c.torque, c.stallTorque, 1e-9);
  assert.equal(c.outputPower, 0);
  assert.equal(c.efficiency, 0);
  const off = solveCurve({ U: 0, load: 50 });
  assert.equal(off.stalled, true);
  assert.equal(off.current, 0);
  assert.equal(off.torque, 0);
});

test('调压不改变斜率；所有 UI 预设都落在合法范围', () => {
  const base = solveCurve();
  for (const U of [40, 110, 180, 240]) {
    const c = solveCurve({ ...DEFAULT_CURVE, U });
    near(c.deltaN, base.deltaN, 0.05, `U=${U}`);
    near(c.n0, U / base.K * 60 / (2 * Math.PI), 0.05);
  }
  for (const p of CURVE_PRESETS) {
    assert.ok(p.params.U >= 0 && p.params.U <= 240);
    assert.ok(p.params.phi >= 0.5 && p.params.phi <= 1.2);
    assert.ok(p.params.rAdd >= 0 && p.params.rAdd <= 4);
    assert.equal(Number.isFinite(solveCurve(p.params).n), true);
  }
});

test('电机剖面：反接只反转显示方向和带符号转速，不改变稳态大小', () => {
  const fwd = solveMotor({ ...DEFAULT_CURVE, polarity: 1 });
  const rev = solveMotor({ ...DEFAULT_CURVE, polarity: -1 });
  assert.equal(fwd.omegaRpmSigned, fwd.n);
  assert.equal(rev.omegaRpmSigned, -rev.n);
  near(rev.n, fwd.n, 1e-9);
  near(rev.current, fwd.current, 1e-9);
  assert.equal(rev.running, true);
});

test('二阶模型：τm/τe 定义、终值与 J 的影响', () => {
  const s = simulateDynamic(DEFAULT_DYNAMIC);
  const Jsi = 2e-4;
  const tauM = Jsi * DYN_MODEL.R / (DYN_MODEL.Ke * DYN_MODEL.Kt);
  assert.equal(DYN_MODEL.Ke, DYN_MODEL.Kt, '国际单位制下 Kt=Ke');
  near(s.tauM, tauM, 1e-12);
  near(s.tauE, 0.004 / 1.2, 1e-12);
  near(s.tauM / s.tauE, 11.25, 1e-9);
  near(s.steadyRpm, 2757, 2, '稳态转速');
  near(s.steadyCurrent, 0.75, 0.01, '稳态电流由负载决定');
  near(s.startingCurrent, 20, 1e-12);
  near(s.steadyTorque, 0.06, 0.004);
  assert.ok(s.peakCurrent > s.startingCurrent * 0.75 && s.peakCurrent <= s.startingCurrent, '考虑反电势后的真实峰值');
  assert.ok(s.peakCurrent > s.steadyCurrent * 10, '起动冲击明显高于稳态');
  assert.ok(s.riseTime > 0.03 && s.riseTime < 0.05, '63.2% 上升时间与 τm 同量级');
  assert.equal(s.samples.length, s.pointCount);
  assert.equal(s.samples[0].t, 0);
  near(s.samples.at(-1).omega, s.steadyOmega, 1e-9);
  assert.ok(s.steadyRpm < 24 / DYN_MODEL.Ke * 60 / (2 * Math.PI), '有载稳态低于理想空载');

  const heavier = simulateDynamic({ ...DEFAULT_DYNAMIC, J: 4 });
  near(heavier.tauM, s.tauM * 2, 1e-12);
  near(heavier.tauE, s.tauE, 1e-12);
  near(heavier.steadyRpm, s.steadyRpm, 2, '终值不随惯量改变（同一有载稳态）');
  const fasterVoltage = simulateDynamic({ ...DEFAULT_DYNAMIC, U: 36 });
  // 理想空载项 U/Ke 随电压变，带载转速降项 R·TL/(Ke·Kt) 与电压无关。
  const noLoadDrop = DYN_MODEL.R * DEFAULT_DYNAMIC.load / (DYN_MODEL.Ke * DYN_MODEL.Kt);
  const rpm36 = (36 / DYN_MODEL.Ke - noLoadDrop) * 60 / (2 * Math.PI);
  near(fasterVoltage.steadyRpm, rpm36, 2, '终值转速=36/Ke-带载转速降');
  assert.ok(fasterVoltage.steadyRpm > s.steadyRpm);
  assert.ok(fasterVoltage.startingCurrent > s.startingCurrent);
});

test('选型体检（课件例 1）：峰值 1.457 N·m、有效值 0.810 N·m、峰值 1.457>额定1.0但<最大2.5', () => {
  const s = solveSelection(SELECT_DEFAULTS);
  near(s.omegaMax, 157.08, 0.01);
  near(s.alpha, 7854, 1);
  near(s.torqueAccel, 1.457, 0.001);
  near(s.torqueHold, 0.2, 1e-12);
  near(s.torqueDecel, -1.057, 0.001);
  near(s.peakTorque, 1.457, 0.001);
  near(s.torqueRms, 0.810, 0.001);
  near(s.ratedLoad, 81, 0.05);
  near(s.ratedPeak, 58.3, 0.1);
  assert.deepEqual(s.checks, { ratedTorque: true, maxTorque: true, ratedSpeed: true });
  assert.equal(s.pass, true);
  assert.ok(s.peakTorque > s.ratedTorque, '峰值高于额定转矩，靠过载能力承担');
  assert.ok(s.torqueRms < s.ratedTorque, '发热按周期有效值校验');
});

test('选型三项校验能分别否决：额定转矩/最大转矩/额定转速', () => {
  const ratedFail = solveSelection({ ...SELECT_DEFAULTS, ratedTorque: 0.8 });
  assert.equal(ratedFail.checks.ratedTorque, false);
  assert.equal(ratedFail.checks.maxTorque, true);
  assert.equal(ratedFail.checks.ratedSpeed, true);
  assert.equal(ratedFail.pass, false);

  const peakFail = solveSelection({ ...SELECT_DEFAULTS, maxTorque: 1.2 });
  assert.equal(peakFail.checks.maxTorque, false);
  assert.equal(peakFail.pass, false);

  const speedFail = solveSelection({ ...SELECT_DEFAULTS, ratedSpeed: 1400 });
  assert.equal(speedFail.checks.ratedSpeed, false);
  assert.equal(speedFail.pass, false);

  const biggerLoad = solveSelection({ ...SELECT_DEFAULTS, TL: 0.6 });
  assert.ok(biggerLoad.peakTorque > solveSelection().peakTorque);
  assert.ok(biggerLoad.torqueRms > solveSelection().torqueRms);
  const heavier = solveSelection({ ...SELECT_DEFAULTS, J: 3.2 });
  assert.ok(heavier.peakTorque > solveSelection().peakTorque);
});

test('遥测摘要（给 AI 读数）四模式均可序列化且有限', () => {
  for (const [mode, params] of [
    ['motor', { ...DEFAULT_CURVE, polarity: -1 }],
    ['curve', DEFAULT_CURVE],
    ['scope', DEFAULT_DYNAMIC],
    ['select', SELECT_DEFAULTS],
  ]) {
    const t = telemetry(mode, params);
    assert.equal(t.mode, mode);
    for (const [key, value] of Object.entries(t)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value), `${mode}.${key}`);
    }
  }
  assert.equal(telemetry('unknown', {}).mode, 'unknown');
});
