#!/usr/bin/env node
'use strict';

/**
 * 玩法逻辑自测（Node 直接跑，不需要渲染与平台）。
 * 覆盖：配置表校验、数值表对齐原作、回合机流程、子弹数、及格线、完美奖励、
 *       确定性重放校验（防作弊核心）。
 *
 * 用法：node tools/test-logic.js
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const tables = require(path.join(ROOT, 'game', 'src/generated/tables.js'));
const { validateTables } = require(path.join(ROOT, 'game', 'src/config/validator.js'));
const { createRules } = require(path.join(ROOT, 'game', 'src/gameplay/rules.js'));
const { createSession } = require(path.join(ROOT, 'game', 'src/gameplay/session.js'));
const { replay, verify } = require(path.join(ROOT, 'game', 'src/gameplay/replay.js'));

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
  }
}
function section(t) {
  console.log('\n' + t);
}

const rules = createRules(tables);

// ---------- 1. 配置表 ----------
section('1. 配置表校验');
{
  const errs = validateTables(tables);
  check('配置表无校验错误', errs.length === 0, errs);
  const bad = JSON.parse(JSON.stringify(tables));
  bad.round.rows[1].roundFrom = 12; // 制造区间不连续
  check('能检出区间不连续', validateTables(bad).length > 0);
  const bad2 = JSON.parse(JSON.stringify(tables));
  bad2.mode.rows[0].targetsPerGroup = 2; // 每轮目标数不再等于 10
  check('能检出每轮目标数不一致', validateTables(bad2).length > 0);
}

// ---------- 2. 数值表 ----------
section('2. 数值表（对照原作说明书 / IGN 评分表）');
check('每轮 10 个目标', tables.global.session.targetsPerRound === 10);
check('每组 3 发子弹（A/B/C）', tables.mode.rows.every((m) => m.shotsPerGroup === 3));
check('Game A = 10 组 × 1 只', tables.mode.rows[0].groupsPerRound === 10 && tables.mode.rows[0].targetsPerGroup === 1);
check('Game B = 5 组 × 2 只', tables.mode.rows[1].groupsPerRound === 5 && tables.mode.rows[1].targetsPerGroup === 2);
check('Game C = 5 组 × 2 个泥鸽', tables.mode.rows[2].groupsPerRound === 5 && tables.mode.rows[2].targetsPerGroup === 2);
check('及格线 1-10 轮 = 6', rules.passLine(1) === 6 && rules.passLine(10) === 6);
check('及格线 11-12 轮 = 7', rules.passLine(11) === 7 && rules.passLine(12) === 7);
check('及格线 13-14 轮 = 8', rules.passLine(13) === 8);
check('及格线 15-19 轮 = 9', rules.passLine(15) === 9 && rules.passLine(19) === 9);
check('及格线 20+ 轮 = 10', rules.passLine(20) === 10 && rules.passLine(99) === 10);
check('1-5 轮：黑 500 / 蓝 1000 / 红 1500',
  rules.duckPoints(1, 'black') === 500 && rules.duckPoints(1, 'blue') === 1000 && rules.duckPoints(1, 'red') === 1500);
check('6-10 轮：黑 800 / 蓝 1600 / 红 2400',
  rules.duckPoints(6, 'black') === 800 && rules.duckPoints(6, 'blue') === 1600 && rules.duckPoints(6, 'red') === 2400);
check('11+ 轮：黑 1000 / 蓝 2000 / 红 3000',
  rules.duckPoints(11, 'black') === 1000 && rules.duckPoints(11, 'blue') === 2000 && rules.duckPoints(11, 'red') === 3000);
check('泥鸽 1000 / 1500 / 2000', rules.clayPoints(1) === 1000 && rules.clayPoints(6) === 1500 && rules.clayPoints(11) === 2000);
check('完美奖励 10000 / 15000 / 20000 / 30000',
  rules.perfectBonus(1) === 10000 && rules.perfectBonus(11) === 15000 && rules.perfectBonus(16) === 20000 && rules.perfectBonus(21) === 30000);

// ---------- 工具：自动玩家 ----------
/** 每一帧检查：有飞行中的目标且还有子弹，就朝最近的目标开一枪 */
function botPerfect(s, maxFrames) {
  while (!s.gameOver && s.frame < maxFrames) {
    if (s.phase === 'play' && s.shotsLeft > 0) {
      const t = s.targets.find((x) => x.state === 'fly');
      if (t) s.input(Math.round(t.x * 10) / 10, Math.round(t.y * 10) / 10);
    }
    s.step();
  }
}
function botIdle(s, maxFrames) {
  while (!s.gameOver && s.frame < maxFrames) s.step();
}

// ---------- 3. 回合机 ----------
section('3. 回合机流程');
{
  const s = createSession(tables, 'A', 12345);
  check('初始阶段 = roundIntro', s.phase === 'roundIntro');
  check('开局发出 roundStart 事件', s.events.some((e) => e.type === 'roundStart'));

  const groups = new Set();
  const rounds = new Set();
  botIdle(s, tables.global.session.maxFrames);
  check('一枪不开 → 第 1 轮结束即 Game Over', s.gameOver && s.round === 1, { round: s.round, score: s.score });
  check('未达及格线 → 分数为 0', s.score === 0);
}

{
  // 统计 Game A 一轮内的组数与每组子弹
  const s = createSession(tables, 'A', 777);
  let groupStarts = 0;
  let maxShots = 0;
  let flushCounts = [];
  while (!s.gameOver && s.round === 1) {
    s.step();
    for (const e of s.events) {
      if (e.type === 'groupStart') groupStarts++;
      if (e.type === 'flush') flushCounts.push(e.count);
    }
    s.events.length = 0;
    maxShots = Math.max(maxShots, s.shotsLeft);
  }
  check('Game A 一轮 10 组', groupStarts === 10, groupStarts);
  check('Game A 每组 1 只鸭', flushCounts.every((c) => c === 1), flushCounts);
  check('每组子弹数不超过 3', maxShots === 3, maxShots);
}

{
  const s = createSession(tables, 'B', 4242);
  let flushCounts = [];
  let groupStarts = 0;
  while (!s.gameOver && s.round === 1) {
    s.step();
    for (const e of s.events) {
      if (e.type === 'flush') flushCounts.push(e.count);
      if (e.type === 'groupStart') groupStarts++;
    }
    s.events.length = 0;
  }
  check('Game B 一轮 5 组 × 2 只', groupStarts === 5 && flushCounts.every((c) => c === 2), { groupStarts, flushCounts });
}

{
  const s = createSession(tables, 'C', 99);
  let kinds = [];
  let hasDog = false;
  while (!s.gameOver && s.round === 1) {
    s.step();
    for (const e of s.events) {
      if (e.type === 'flush') kinds.push(...s.targets.map((t) => t.kind));
      if (e.type === 'groupEnd' && e.dog) hasDog = true;
    }
    s.events.length = 0;
  }
  check('Game C 目标全部为泥鸽', kinds.length === 10 && kinds.every((k) => k === 'clay'), kinds);
  check('Game C 无猎狗表现', hasDog === false);
}

// ---------- 4. 射击判定 ----------
section('4. 射击判定');
{
  const s = createSession(tables, 'A', 31337);
  while (s.phase !== 'play') s.step();
  const t = s.targets[0];
  const before = s.score;
  s.input(t.x + 1000, t.y + 1000); // 明显打空
  s.step();
  check('打空消耗 1 发子弹', s.shotsLeft === 2, s.shotsLeft);
  check('打空不得分', s.score === before);
  check('打空目标仍在飞行', t.state === 'fly');

  s.input(t.x, t.y); // 命中
  s.step();
  check('命中得分（= 该轮该鸭分值）', s.score - before === rules.pointsOf(1, t.row), { got: s.score - before });
  check('命中后目标进入坠落', t.state === 'shot' || t.state === 'landed', t.state);
  check('本轮命中数 +1', s.hits === 1);
}
{
  const s = createSession(tables, 'A', 31337);
  while (s.phase !== 'play') s.step();
  for (let i = 0; i < 6; i++) s.input(5, 5);
  s.step();
  check('每组最多 3 发（第 4 枪无效）', s.shotsLeft === 0, s.shotsLeft);
  check('多余输入仍被记录但不影响结果', s.inputs.length === 6 && s.score === 0);
}

// ---------- 5. 完美轮次与重放校验 ----------
section('5. 完美轮次 + 确定性重放校验');
{
  const s = createSession(tables, 'A', 20240229);
  botPerfect(s, tables.global.session.maxFrames);
  check('自动玩家可打到 Game Over', s.gameOver);
  check('自动玩家至少进入第 2 轮（首轮及格）', s.round >= 2, s.round);
  check('命中数与分数为正', s.totalHits > 0 && s.score > 0, { hits: s.totalHits, score: s.score });

  const rec = s.summary();
  const again = replay(tables, rec);
  check('重放分数与客户端一致', again.score === rec.score, { client: rec.score, server: again.score });
  check('重放轮次与客户端一致', again.round === rec.round);
  check('重放命中数与客户端一致', again.totalHits === rec.totalHits);
  check('verify() 判定通过', verify(tables, rec).ok === true);

  const forged = Object.assign({}, rec, { score: rec.score + 500 });
  const v = verify(tables, forged);
  check('伪造分数被重放校验识破', v.ok === false && v.server.score === rec.score, v.server);

  const forged2 = Object.assign({}, rec, { inputs: rec.inputs.slice(0, 3) });
  check('删减输入事件被识破', verify(tables, forged2).ok === false);

  // 同一 seed + 同一输入 → 完全一致（跨运行确定性）
  const s2 = createSession(tables, 'A', 20240229);
  botPerfect(s2, tables.global.session.maxFrames);
  check('同种子同操作两次结果完全一致', s2.score === s.score && s2.totalHits === s.totalHits && s2.frame === s.frame);
}

{
  // 完美轮次：直接构造"10 发全中"的一轮，验证奖励
  const s = createSession(tables, 'A', 555);
  let perfectBonusSeen = 0;
  let roundEnd = null;
  while (!s.gameOver && s.round === 1) {
    if (s.phase === 'play' && s.shotsLeft > 0) {
      const t = s.targets.find((x) => x.state === 'fly');
      if (t) s.input(t.x, t.y);
    }
    s.step();
    for (const e of s.events) {
      if (e.type === 'roundEnd' && e.round === 1) {
        roundEnd = e;
        perfectBonusSeen = e.bonus;
      }
    }
    s.events.length = 0;
  }
  check('首轮 10 发全中 → 判定完美', roundEnd && roundEnd.perfect === true && roundEnd.hits === 10, roundEnd);
  check('完美奖励 = 10000', perfectBonusSeen === 10000, perfectBonusSeen);
  check('及格通过进入下一轮', s.round === 2 && !s.gameOver, { round: s.round, over: s.gameOver });
}

// ---------- 6. 边界 ----------
section('6. 边界与异常输入');
{
  const s = createSession(tables, 'A', 1);
  while (s.phase !== 'play') s.step();
  s.input(-50, -50); // 核心区外
  s.step();
  check('核心区外的点击同样按打空处理', s.shotsLeft === 2);
}
{
  let threw = false;
  try {
    createSession(tables, 'Z', 1);
  } catch (e) {
    threw = true;
  }
  check('未知模式抛错', threw);
}
{
  const s = createSession(tables, 'A', 8);
  let maxTargets = 0;
  while (!s.gameOver && s.frame < 20000) {
    s.step();
    maxTargets = Math.max(maxTargets, s.targets.filter((t) => t.state === 'fly').length);
  }
  check('同屏飞行目标不超过每组数量', maxTargets <= 1, maxTargets);
  check('对局帧数不超出上限', s.frame <= tables.global.session.maxFrames);
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
