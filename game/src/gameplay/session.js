'use strict';

var createRng = require('../core/rng.js').createRng;
var createRules = require('./rules.js').createRules;
var createTargetSystem = require('./targets.js').createTargetSystem;

/**
 * 一局对局（确定性状态机）。
 *
 * 阶段流转：
 *   roundIntro → (groupIntro → play → groupShow) × groupsPerRound → roundResult → 下一轮 / gameOver
 *
 * 渲染层只读取这里的状态并消费 events，不参与任何判定；
 * 输入只通过 input(x, y) 进入，并被记录成事件流（供云函数重放校验）。
 */
function findMode(tables, modeId) {
  for (var i = 0; i < tables.mode.rows.length; i++) {
    if (tables.mode.rows[i].id === modeId) return tables.mode.rows[i];
  }
  return null;
}

function createSession(tables, modeId, seed) {
  var g = tables.global;
  var mode = findMode(tables, modeId);
  if (!mode) throw new Error('未知模式: ' + modeId);

  var rules = createRules(tables);
  var targets = createTargetSystem(tables);
  var rng = createRng(seed);

  var S = {
    tables: tables,
    mode: mode,
    seed: seed,
    rules: rules,
    frame: 0,
    phase: 'roundIntro',
    phaseFrame: 0,
    round: 1,
    groupIndex: 0,
    hits: 0, // 本轮命中
    totalHits: 0,
    score: 0,
    shotsLeft: 0,
    targets: [],
    events: [], // 供渲染/音频消费，由消费方清空
    inputs: [], // 输入事件流（重放校验用）
    pending: [],
    dogShow: null,
    lastRound: null,
    gameOver: false,
    cleared: false
  };

  function emit(type, data) {
    var e = data || {};
    e.type = type;
    e.frame = S.frame;
    S.events.push(e);
  }

  function setPhase(p) {
    S.phase = p;
    S.phaseFrame = 0;
  }

  function allResolved() {
    for (var i = 0; i < S.targets.length; i++) {
      var st = S.targets[i].state;
      if (st === 'fly' || st === 'shot') return false;
    }
    return true;
  }

  function applyInput(ev) {
    if (S.phase !== 'play' || S.shotsLeft <= 0) return;
    S.shotsLeft--;

    var hit = null;
    for (var i = 0; i < S.targets.length; i++) {
      var t = S.targets[i];
      if (t.state === 'fly' && targets.hitTest(t, ev.x, ev.y)) {
        hit = t;
        break;
      }
    }

    emit('shot', { x: ev.x, y: ev.y, hit: !!hit, shotsLeft: S.shotsLeft });

    if (hit) {
      var pts = rules.pointsOf(S.round, hit.row);
      S.score += pts;
      S.hits++;
      S.totalHits++;
      targets.markHit(hit);
      emit('hit', { x: hit.x, y: hit.y, points: pts, kind: hit.kind, targetType: hit.typeId });
    }
  }

  function startGroup() {
    S.shotsLeft = 0;
    S.targets = [];
    S.dogShow = null;
    setPhase('groupIntro');
    emit('groupStart', { round: S.round, group: S.groupIndex });
  }

  function startPlay() {
    S.shotsLeft = mode.shotsPerGroup;
    S.targets = [];
    var lv = rules.speedLevel(S.round);
    for (var i = 0; i < mode.targetsPerGroup; i++) {
      var typeId =
        mode.targetKind === 'clay' ? tables.target.spawn.clayTypeId : rng.pick(tables.target.spawn.duckTypeIds);
      S.targets.push(targets.spawn(typeId, rng, lv));
    }
    setPhase('play');
    emit('flush', { count: S.targets.length });
  }

  function endGroup() {
    var anyHit = false;
    for (var i = 0; i < S.targets.length; i++) {
      if (S.targets[i].wasHit) anyHit = true;
    }
    S.dogShow = mode.hasDog ? (anyHit ? 'hold' : 'laugh') : null;
    setPhase('groupShow');
    emit('groupEnd', { group: S.groupIndex, hit: anyHit, dog: S.dogShow });
  }

  function endRound() {
    var passLine = rules.passLine(S.round);
    var passed = S.hits >= passLine;
    var perfect = S.hits === g.session.targetsPerRound;
    var bonus = perfect ? rules.perfectBonus(S.round) : 0;
    S.score += bonus;
    S.lastRound = {
      round: S.round,
      hits: S.hits,
      passLine: passLine,
      passed: passed,
      perfect: perfect,
      bonus: bonus
    };
    setPhase('roundResult');
    emit('roundEnd', {
      round: S.round,
      hits: S.hits,
      passLine: passLine,
      passed: passed,
      perfect: perfect,
      bonus: bonus,
      score: S.score
    });
    if (passed && S.round % g.session.goodEveryRounds === 0) emit('good', { round: S.round });
  }

  function afterRoundResult() {
    if (!S.lastRound.passed) {
      S.gameOver = true;
      setPhase('gameOver');
      emit('gameOver', { score: S.score, round: S.round, cleared: false });
      return;
    }
    if (S.round >= g.session.maxRounds) {
      S.cleared = true;
      S.gameOver = true;
      setPhase('gameOver');
      emit('gameOver', { score: S.score, round: S.round, cleared: true });
      return;
    }
    S.round++;
    S.hits = 0;
    S.groupIndex = 0;
    setPhase('roundIntro');
    emit('roundStart', { round: S.round, passLine: rules.passLine(S.round) });
  }

  /** 玩家开一枪：记录到事件流，并在下一逻辑帧生效 */
  S.input = function (x, y) {
    var ev = { f: S.frame, x: x, y: y };
    S.inputs.push(ev);
    S.pending.push(ev);
  };

  /** 推进一个固定逻辑帧 */
  S.step = function () {
    if (S.gameOver) {
      S.frame++;
      return;
    }
    while (S.pending.length && S.pending[0].f <= S.frame) applyInput(S.pending.shift());

    S.phaseFrame++;
    switch (S.phase) {
      case 'roundIntro':
        if (S.phaseFrame >= g.session.introFrames) startGroup();
        break;
      case 'groupIntro':
        if (S.phaseFrame >= g.session.groupIntroFrames) startPlay();
        break;
      case 'play':
        for (var i = 0; i < S.targets.length; i++) targets.update(S.targets[i], rng, emit);
        if (S.targets.length && allResolved()) endGroup();
        break;
      case 'groupShow':
        if (S.phaseFrame >= (mode.hasDog ? g.session.groupShowFrames : g.session.groupShowFramesNoDog)) {
          S.groupIndex++;
          if (S.groupIndex < mode.groupsPerRound) startGroup();
          else endRound();
        }
        break;
      case 'roundResult':
        if (S.phaseFrame >= g.session.roundResultFrames) afterRoundResult();
        break;
      default:
        break;
    }
    S.frame++;
  };

  /** 结算摘要：随分数一起上报云函数做重放校验 */
  S.summary = function () {
    return {
      mode: mode.id,
      seed: seed,
      score: S.score,
      round: S.round,
      totalHits: S.totalHits,
      frames: S.frame,
      cleared: S.cleared,
      inputs: S.inputs.slice()
    };
  };

  emit('roundStart', { round: 1, passLine: rules.passLine(1) });
  return S;
}

module.exports = { createSession: createSession };
