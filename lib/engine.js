// 直流电机讲堂的纯计算内核：不依赖 DOM、Node 或 DSH。
// 同一份文件同时供宿主工具（读数）和浏览器实验台（绘图）使用。

export const MOTOR = Object.freeze({
  CePhiN: 0.136,          // r/min 制下的额定磁通电动势常数（课件例）
  Ke: 0.136 * 60 / (2 * Math.PI),
  Kt: 0.136 * 60 / (2 * Math.PI),
  Ra: 0.4,
  UN: 220,
  IN: 41.4,
});

export const RATED_TORQUE = MOTOR.Kt * MOTOR.IN;

export const STAGES = Object.freeze([
  { id: 1, key: 'principle', label: '电流变转动', short: '原理结构', title: '电流怎样变成持续转动？' },
  { id: 2, key: 'steady', label: '转矩与反电势', short: '稳态特性', title: '一台电机，为什么不会越转越快？' },
  { id: 3, key: 'control', label: '把转速握在手里', short: '控制方法', title: '调压、弱磁、串电阻：到底在调什么？' },
  { id: 4, key: 'start', label: '起动与制动', short: '运行状态', title: '为什么不能直接全压起动？' },
  { id: 5, key: 'dynamic', label: '看见过渡过程', short: '动态响应', title: '从“转多快”到“多快转起来”' },
  { id: 6, key: 'select', label: '给任务挑一台电机', short: '电机选型', title: '峰值、有效值、转速：一台够不够？' },
]);

export const CONCEPTS = Object.freeze([
  { id: 'c1', stage: 1, label: '电磁力矩从哪来', group: '原理与结构' },
  { id: 'c2', stage: 1, label: '换向器为什么不可少', group: '原理与结构' },
  { id: 'c3', stage: 1, label: '主磁极 · 电枢 · 电刷', group: '原理与结构' },
  { id: 'c4', stage: 2, label: '反电势与转矩常数', group: '稳态特性' },
  { id: 'c5', stage: 2, label: '机械特性 n–T', group: '稳态特性' },
  { id: 'c6', stage: 2, label: '电枢反应与换向火花', group: '稳态特性' },
  { id: 'c7', stage: 3, label: '电枢调压：平行下移', group: '控制方法' },
  { id: 'c8', stage: 3, label: '弱磁：更快，但更软', group: '控制方法' },
  { id: 'c9', stage: 3, label: '串电阻：用损耗换调速', group: '控制方法' },
  { id: 'c10', stage: 4, label: '起动限流与起动步骤', group: '起动与制动' },
  { id: 'c11', stage: 4, label: '四象限：电动与制动', group: '起动与制动' },
  { id: 'c12', stage: 5, label: '机电时间常数 τₘ', group: '动态响应' },
  { id: 'c13', stage: 5, label: '电气时间常数与二阶响应', group: '动态响应' },
  { id: 'c14', stage: 6, label: '峰值转矩 · 有效值转矩', group: '电机选型' },
  { id: 'c15', stage: 6, label: '转速、惯量与温热校验', group: '电机选型' },
]);

export const STATUS_LABELS = Object.freeze({
  untouched: '未探索',
  seen: '已讲解',
  practiced: '练过',
  mastered: '已掌握',
  review: '待复习',
});

export const LAB_MODES = Object.freeze({
  motor: '电机剖面',
  curve: '稳态特性',
  scope: '动态响应',
  select: '选型体检',
});

export const CURVE_PRESETS = Object.freeze([
  { id: 'rated', label: '额定运行', params: { U: 220, phi: 1, rAdd: 0, load: 53.77 } },
  { id: 'half-voltage', label: '降压 110 V', params: { U: 110, phi: 1, rAdd: 0, load: 53.77 } },
  { id: 'weak-field', label: '弱磁 0.9Φ', params: { U: 220, phi: 0.9, rAdd: 0, load: 53.77 } },
  { id: 'series-resistor', label: '串阻 1.65 Ω', params: { U: 220, phi: 1, rAdd: 1.65, load: 53.77 } },
]);

export const DEFAULT_CURVE = Object.freeze({ U: 220, phi: 1, rAdd: 0, load: 53.77 });
export const DEFAULT_MOTOR = Object.freeze({ ...DEFAULT_CURVE, polarity: 1 });

export const DYN_MODEL = Object.freeze({
  R: 1.2,        // Ω
  L: 0.004,      // H
  Ke: 0.08,      // V·s/rad
  Kt: 0.08,      // N·m/A
});
export const DEFAULT_DYNAMIC = Object.freeze({ U: 24, J: 2, load: 0.06 });

export const SELECT_DEFAULTS = Object.freeze({
  TL: 0.2,           // 负载转矩 N·m
  J: 1.6,            // 负载转动惯量 ×10⁻⁴ kg·m²
  nL: 1500,          // 最高转速 r/min
  Tcycle: 100,       // 一个运行周期 ms
  ratedTorque: 1.0,  // 候选电机额定转矩 N·m
  maxTorque: 2.5,    // 候选电机最大转矩 N·m
  ratedSpeed: 3000,  // 候选电机额定转速 r/min
});

export function clamp(value, lo, hi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

const round = (n, digits = 2) => {
  if (!Number.isFinite(n)) return 0;
  const k = 10 ** digits;
  return Math.round(n * k) / k;
};

/**
 * 已知负载（电磁）转矩，求电枢电压控制下的稳态工作点。
 * 采用国际单位制：ω(rad/s)，T(N·m)，I(A)。显示转速时换算为 r/min。
 */
export function solveCurve(input = {}) {
  const U = clamp(input.U ?? DEFAULT_CURVE.U, 0, 260);
  const phi = clamp(input.phi ?? DEFAULT_CURVE.phi, 0.25, 1.3);
  const rAdd = clamp(input.rAdd ?? DEFAULT_CURVE.rAdd, 0, 5);
  const load = clamp(input.load ?? DEFAULT_CURVE.load, 0, 160);
  const K = MOTOR.Ke * phi;
  const R = MOTOR.Ra + rAdd;
  const omega0 = U / K;
  const stallTorque = K * U / R;
  const stallCurrent = U / R;
  let stalled = false;
  let omega;
  let current;
  let torque;
  if (U <= 1e-9) {
    stalled = load > 1e-9;
    omega = 0;
    current = 0;
    torque = 0;
  } else if (load >= stallTorque) {
    stalled = true;
    omega = 0;
    current = stallCurrent;
    torque = K * current;
  } else {
    omega = omega0 - R * load / (K * K);
    current = load / K;
    torque = load;
  }
  const n0 = omega0 * 60 / (2 * Math.PI);
  const n = omega * 60 / (2 * Math.PI);
  const backEmf = K * omega;
  const armatureDrop = R * current;
  const outputPower = torque * omega;
  const inputPower = U * current;
  return {
    U, phi, rAdd, load,
    K, R,
    omega0, omega, omegaRpm: n, n0, n,
    current, stallCurrent, stallTorque,
    torque, backEmf, armatureDrop,
    deltaN: n0 - n,
    deltaNOmega: omega0 - omega,
    outputPower, inputPower,
    efficiency: inputPower > 1 ? outputPower / inputPower * 100 : 0,
    stalled,
    overRated: current > MOTOR.IN * 1.02,
    overCurrentLimit: current > MOTOR.IN * 1.5,
  };
}

/** 电机剖面模式：极性与转速方向只影响显示方向，不改变稳态量的大小。 */
export function solveMotor(input = {}) {
  const polarity = Number(input.polarity) < 0 ? -1 : 1;
  const curve = solveCurve(input);
  return {
    ...curve,
    polarity,
    direction: polarity,
    omegaSigned: curve.omega * polarity,
    omegaRpmSigned: curve.omegaRpm * polarity,
    running: curve.omega > 0.5,
  };
}

/** 完整二阶模型：L di/dt = U − R i − Ke ω；J dω/dt = Kt i − TL。 */
export function simulateDynamic(input = {}) {
  const U = clamp(input.U ?? DEFAULT_DYNAMIC.U, 0, 48);
  const J = clamp(input.J ?? DEFAULT_DYNAMIC.J, 0.4, 12); // kg·cm²
  const load = clamp(input.load ?? DEFAULT_DYNAMIC.load, 0, 2);
  const { R, L, Ke, Kt } = DYN_MODEL;
  const Jsi = J * 1e-4;
  const tauM = Jsi * R / (Ke * Kt);
  const tauE = L / R;
  const tMax = Math.min(1.2, Math.max(0.2, 8 * tauM));
  const N = 160;
  const dt = 2e-5;
  const steps = Math.ceil(tMax / dt);
  const samples = [{ t: 0, omega: 0, current: 0 }];
  let omega = 0;
  let current = 0;
  let peakCurrent = 0;
  let nextSample = 1;
  for (let k = 0; k < steps; k += 1) {
    const di = (U - R * current - Ke * omega) / L;
    current += di * dt;
    let dw = (Kt * current - load) / Jsi;
    // 转子静止时，若电磁转矩还带不动负载，负载会把转子按住（不会倒转）。
    if (omega <= 0 && dw < 0) dw = 0;
    omega += dw * dt;
    if (omega < 0) omega = 0;
    const t = (k + 1) * dt;
    if (current > peakCurrent) peakCurrent = current;
    if (nextSample <= N && t >= nextSample * tMax / N) {
      samples.push({ t: nextSample * tMax / N, omega, current });
      nextSample += 1;
    }
  }
  while (samples.length < N + 1) samples.push({ t: tMax, omega, current });
  const finalOmega = Math.max(0, samples[samples.length - 1].omega);
  const finalCurrent = samples[samples.length - 1].current;
  const target = finalOmega * (1 - Math.exp(-1));
  let riseTime = null;
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].omega >= target && target > 1e-9) {
      const a = samples[i - 1];
      const b = samples[i];
      const f = (target - a.omega) / Math.max(1e-12, b.omega - a.omega);
      riseTime = a.t + f * (b.t - a.t);
      break;
    }
  }
  return {
    U, J, load,
    tauM, tauE, tMax,
    steadyOmega: finalOmega,
    steadyRpm: finalOmega * 60 / (2 * Math.PI),
    steadyCurrent: finalCurrent,
    startingCurrent: U / R,
    peakCurrent: Math.max(peakCurrent, finalCurrent),
    riseTime,
    settleTime: tauM * 4,
    steadyTorque: Kt * finalCurrent,
    pointCount: samples.length,
    samples,
  };
}

/**
 * 梯形速度周期的转矩体检：加速、匀速、减速、停歇各占 20% / 20% / 20% / 40%。
 * 这是课件例 1 所用的简化周期模型；不适合直接替代真实传动系统的选型计算。
 */
export function solveSelection(input = {}) {
  const p = { ...SELECT_DEFAULTS, ...input };
  const TL = clamp(p.TL, 0.01, 5);
  const J = clamp(p.J, 0.1, 12);
  const nL = clamp(p.nL, 100, 6000);
  const Tcycle = clamp(p.Tcycle, 40, 800);
  const ratedTorque = clamp(p.ratedTorque, 0.01, 20);
  const maxTorque = clamp(p.maxTorque, 0.01, 40);
  const ratedSpeed = clamp(p.ratedSpeed, 100, 12000);
  const omegaMax = nL * 2 * Math.PI / 60;
  const cycleS = Tcycle / 1000;
  const tAccel = 0.2 * cycleS;
  const alpha = omegaMax / tAccel;
  const Jsi = J * 1e-4;
  const inertiaTorque = Jsi * alpha;
  const torqueAccel = TL + inertiaTorque;
  const torqueDecel = TL - inertiaTorque;
  const torqueRms = Math.sqrt((torqueAccel ** 2 + TL ** 2 + torqueDecel ** 2) / 5);
  const peakTorque = Math.max(Math.abs(torqueAccel), Math.abs(torqueDecel), TL);
  const checks = {
    ratedTorque: ratedTorque >= torqueRms,
    maxTorque: maxTorque >= peakTorque,
    ratedSpeed: ratedSpeed >= nL,
  };
  return {
    ...p,
    TL, J, nL, Tcycle, ratedTorque, maxTorque, ratedSpeed,
    omegaMax,
    cycleS, tAccel, tHold: tAccel, tDecel: tAccel, tRest: 0.4 * cycleS,
    alpha, Jsi, inertiaTorque,
    torqueAccel, torqueHold: TL, torqueDecel, peakTorque, torqueRms,
    ratedLoad: torqueRms / ratedTorque * 100,
    ratedPeak: peakTorque / maxTorque * 100,
    checks,
    pass: checks.ratedTorque && checks.maxTorque && checks.ratedSpeed,
  };
}

export function telemetry(mode, params) {
  if (mode === 'motor') {
    const m = solveMotor(params);
    return {
      mode, n: round(m.omegaRpmSigned, 1), omega: round(m.omegaSigned, 2),
      current: round(m.current, 2), torque: round(m.torque, 2),
      backEmf: round(m.backEmf, 2), stalled: m.stalled, running: m.running,
      overRated: m.overRated,
    };
  }
  if (mode === 'curve') {
    const c = solveCurve(params);
    return {
      mode, n0: round(c.n0, 1), n: round(c.n, 1), deltaN: round(c.deltaN, 1),
      current: round(c.current, 2), torque: round(c.torque, 2),
      backEmf: round(c.backEmf, 2), armatureDrop: round(c.armatureDrop, 2),
      stallTorque: round(c.stallTorque, 1), stallCurrent: round(c.stallCurrent, 1),
      outputPower: round(c.outputPower, 1), efficiency: round(c.efficiency, 1),
      stalled: c.stalled, overRated: c.overRated,
    };
  }
  if (mode === 'scope') {
    const s = simulateDynamic(params);
    return {
      mode, tauM: round(s.tauM, 4), tauE: round(s.tauE, 5),
      steadyRpm: round(s.steadyRpm, 1), steadyOmega: round(s.steadyOmega, 2),
      steadyCurrent: round(s.steadyCurrent, 3), startingCurrent: round(s.startingCurrent, 2),
      peakCurrent: round(s.peakCurrent, 2), riseTime: s.riseTime === null ? null : round(s.riseTime, 4),
      settleTime: round(s.settleTime, 4), steadyTorque: round(s.steadyTorque, 3),
      tMax: round(s.tMax, 3),
    };
  }
  if (mode === 'select') {
    const s = solveSelection(params);
    return {
      mode, omegaMax: round(s.omegaMax, 2), alpha: round(s.alpha, 1),
      torqueAccel: round(s.torqueAccel, 3), torqueHold: round(s.torqueHold, 3),
      torqueDecel: round(s.torqueDecel, 3), peakTorque: round(s.peakTorque, 3),
      torqueRms: round(s.torqueRms, 3), ratedLoad: round(s.ratedLoad, 1),
      ratedPeak: round(s.ratedPeak, 1), checks: s.checks, pass: s.pass,
    };
  }
  return { mode: 'unknown' };
}
