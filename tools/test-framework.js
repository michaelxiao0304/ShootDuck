#!/usr/bin/env node
'use strict';

/**
 * 框架层自测（Node，不需要渲染与微信环境）：
 * - 主循环：固定步长、delta 钳制、单帧补帧上限、切后台 reset
 * - 布局：整数倍缩放、核心区居中、触摸换算往返一致、安全区归一化兜底、胶囊避让
 * - 云函数 lib：同步后的玩法核心可被独立 require，且重放校验有效
 * - 构建产物：generated/tables.js 与 config/*.json 一致（防止改了表忘了重新构建）
 *
 * 用法：node tools/test-framework.js
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { createLoop } = require(path.join(ROOT, 'game', 'src/core/loop.js'));
const { createViewport } = require(path.join(ROOT, 'game', 'src/layout/viewport.js'));
const { createBus } = require(path.join(ROOT, 'game', 'src/core/events.js'));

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

const tables = require(path.join(ROOT, 'game', 'src/generated/tables.js'));

// ---------- 1. 主循环 ----------
section('1. 固定步长主循环');
{
  let now = 0;
  let updates = 0;
  let renders = 0;
  let queued = null;
  const loop = createLoop({
    stepHz: 60,
    maxDeltaMs: 250,
    requestFrame: (cb) => {
      queued = cb;
      return 1;
    },
    cancelFrame: () => {
      queued = null;
    },
    update: () => updates++,
    render: () => renders++
  });
  loop.start();

  const tick = (ms) => {
    now += ms;
    const cb = queued;
    queued = null;
    if (cb) cb(now);
  };

  tick(0); // 首帧：delta = 0
  check('首帧不推进逻辑', updates === 0 && renders === 1, { updates, renders });

  tick(16.7);
  check('16.7ms → 推进 1 步', updates === 1, updates);

  tick(50);
  check('50ms → 推进 3 步（60Hz）', updates === 4, updates);

  tick(5000); // 模拟切后台 5 秒
  check('delta 被钳制到 250ms，且单帧最多补 8 步（不追帧爆炸）', updates === 4 + 8, updates);
  check('渲染次数 = 帧次数', renders === 4, renders);

  updates = 0;
  for (let i = 0; i < 12; i++) tick(100); // 持续高负载
  check('单帧补帧不超过 8 步', updates <= 12 * 8 && updates >= 12, updates);

  loop.reset();
  const before = updates;
  tick(100);
  check('reset 后不追帧（0 步）', updates === before, updates);

  loop.stop();
  check('stop 后不再回调', queued === null);
}

// ---------- 2. 事件总线 ----------
section('2. 事件总线');
{
  const bus = createBus();
  let a = 0;
  let b = 0;
  const fn = () => a++;
  bus.on('x', fn);
  bus.on('x', () => b++);
  bus.emit('x');
  check('多监听者都被调用', a === 1 && b === 1);
  bus.off('x', fn);
  bus.emit('x');
  check('off 后不再调用', a === 1 && b === 2);
  bus.emit('unknown');
  check('无监听者时 emit 不抛错', true);
}

// ---------- 3. 布局 ----------
section('3. 横屏布局与触摸换算');
function fakePlatform(info, capsule) {
  return {
    getWindowInfo: () => info,
    getMenuButtonRect: () => capsule || null
  };
}

{
  // 典型手机横屏：844×390 CSS，DPR 3
  const vp = createViewport(
    fakePlatform({
      windowWidth: 844,
      windowHeight: 390,
      pixelRatio: 3,
      safeArea: { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }
    }),
    tables
  );
  check('DPR 封顶 3', vp.dpr === 3);
  check('缩放取整数倍（1170/240 → 4）', vp.s === 4, vp.s);
  check('核心区宽高 = 256×240 逻辑像素', vp.W === 2532 && vp.H === 1170, { W: vp.W, H: vp.H });
  check('核心区水平居中', Math.abs(vp.coreX - (vp.W - 256 * vp.s) / 2) <= 1, vp.coreX);
  check('核心区垂直居中', Math.abs(vp.coreY - (vp.H - 240 * vp.s) / 2) <= 1, vp.coreY);
  check('左右延展区为正（长屏不留黑边）', vp.ext.left > 0 && vp.ext.right > 0, vp.ext);

  // 触摸换算往返：逻辑坐标 → CSS → 逻辑坐标
  let maxErr = 0;
  for (const p of [
    { x: 0, y: 0 },
    { x: 128, y: 120 },
    { x: 255.5, y: 239.5 },
    { x: 37.25, y: 199.75 }
  ]) {
    const cssX = (vp.coreX + p.x * vp.s) / vp.dpr;
    const cssY = (vp.coreY + p.y * vp.s) / vp.dpr;
    const back = vp.toCore(cssX, cssY);
    maxErr = Math.max(maxErr, Math.abs(back.x - p.x), Math.abs(back.y - p.y));
  }
  check('触摸换算往返误差 < 0.001 逻辑像素', maxErr < 0.001, maxErr);
  check('核心区内判定正确', vp.inCore(128, 120) && !vp.inCore(-1, 120) && !vp.inCore(128, 241));
}

{
  // 4:3 窗口（平板 / PC）：无左右延展区
  const vp = createViewport(
    fakePlatform({ windowWidth: 1024, windowHeight: 768, pixelRatio: 1, safeArea: null }),
    tables
  );
  check('4:3 窗口仍取整数倍（768/240 → 3）', vp.s === 3, vp.s);
  check('4:3 窗口核心区完整可见且居中', vp.coreX === (vp.W - 256 * vp.s) / 2 && vp.coreY === (vp.H - 240 * vp.s) / 2, {
    coreX: vp.coreX,
    coreY: vp.coreY
  });
  check('4:3 窗口延展区 = 剩余空间（不是黑边）', Math.abs(vp.ext.left - (vp.W - 256 * vp.s) / 2 / vp.s) < 0.01, vp.ext);
  check('无 safeArea 时不报错且内边距为 0', vp.safe.left === 0 && vp.safe.top === 0);
}

{
  // 横屏下返回竖屏 safeArea 的机型：必须兜底，不能把核心区挤出去
  const vp = createViewport(
    fakePlatform({
      windowWidth: 844,
      windowHeight: 390,
      pixelRatio: 3,
      safeArea: { left: 0, top: 47, right: 390, bottom: 844 - 34, width: 390, height: 810 }
    }),
    tables
  );
  check('竖屏 safeArea 被识别并兜底为统一内边距', vp.safe.left > 0 && vp.safe.left <= 48, vp.safe);
  check('兜底后核心区仍完整可见', vp.coreX >= 0 && vp.coreX + 256 * vp.s <= vp.W, { coreX: vp.coreX, s: vp.s });
}

{
  // 胶囊按钮在右侧：UI 可用区需要让出
  const vp = createViewport(
    fakePlatform(
      { windowWidth: 844, windowHeight: 390, pixelRatio: 3, safeArea: null },
      { left: 760, right: 827, top: 175, bottom: 215, width: 67, height: 40 }
    ),
    tables
  );
  check('胶囊按钮被避让（ui.right < 胶囊左边界）', vp.ui.right <= 760 - 8 + 0.001, vp.ui.right);
}

{
  // 极端小屏：退化为非整数缩放，不能崩
  const vp = createViewport(fakePlatform({ windowWidth: 200, windowHeight: 120, pixelRatio: 1, safeArea: null }), tables);
  check('小屏退化为非整数缩放且核心区不超出屏幕', vp.s < 1 && vp.coreX >= -1 && vp.coreX + 256 * vp.s <= vp.W + 1, {
    s: vp.s,
    coreX: vp.coreX
  });
}

{
  // DPR 封顶
  const vp = createViewport(fakePlatform({ windowWidth: 844, windowHeight: 390, pixelRatio: 4, safeArea: null }), tables);
  check('DPR 4 被封顶为 3', vp.dpr === 3, vp.dpr);
}

// ---------- 4. 云函数 lib ----------
section('4. 云函数 lib（同步后的玩法核心）');
{
  const libReplay = require(path.join(ROOT, 'cloudfunctions/rank/lib/gameplay/replay.js'));
  const libTables = require(path.join(ROOT, 'cloudfunctions/rank/lib/generated/tables.js'));
  const { createSession } = require(path.join(ROOT, 'cloudfunctions/rank/lib/gameplay/session.js'));

  const s = createSession(libTables, 'B', 2024);
  while (!s.gameOver && s.frame < libTables.global.session.maxFrames) {
    if (s.phase === 'play' && s.shotsLeft > 0) {
      const t = s.targets.find((x) => x.state === 'fly');
      if (t) s.input(t.x, t.y);
    }
    s.step();
  }
  const rec = s.summary();
  check('云函数侧可独立跑完一局', s.gameOver && rec.score > 0, rec.score);
  check('云函数侧重放校验通过', libReplay.verify(libTables, rec).ok === true);
  check('云函数侧识破伪造分数', libReplay.verify(libTables, Object.assign({}, rec, { score: rec.score + 1 })).ok === false);
  check('云函数与主域使用同一份配置表', JSON.stringify(libTables) === JSON.stringify(tables));
}

// ---------- 5. 构建产物新鲜度 ----------
section('5. 构建产物与配置表一致');
{
  const names = ['global', 'round', 'score', 'target', 'mode', 'ui', 'text', 'rank', 'audio'];
  let same = true;
  for (const n of names) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', n + '.json'), 'utf8'));
    if (JSON.stringify(json) !== JSON.stringify(tables[n])) same = false;
  }
  check('game/src/generated/tables.js 与 config/*.json 完全一致', same);
  check('game.json 指向开放数据域目录', JSON.parse(fs.readFileSync(path.join(ROOT, 'game', 'game.json'), 'utf8')).openDataContext === 'src/openDataContext');
  check('game.json 为横屏', JSON.parse(fs.readFileSync(path.join(ROOT, 'game', 'game.json'), 'utf8')).deviceOrientation === 'landscape');
  check('game.json 禁止前端写托管数据', JSON.parse(fs.readFileSync(path.join(ROOT, 'game', 'game.json'), 'utf8')).disableSetUserStorageFromMiniProgram === true);
  check('开放数据域入口存在', fs.existsSync(path.join(ROOT, 'game/src/openDataContext/index.js')));
  check('预览包存在', fs.existsSync(path.join(ROOT, 'preview/game.bundle.js')));
  check('业务代码不含 wx. 直调（除平台适配层与开放数据域）', (() => {
    const walk = (dir) => {
      let out = [];
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) out = out.concat(walk(p));
        else if (p.endsWith('.js')) out.push(p);
      }
      return out;
    };
    const files = walk(path.join(ROOT, 'game', 'src')).filter(
      (p) => !p.includes(path.join('src', 'platform')) && !p.includes(path.join('src', 'openDataContext'))
    );
    const offenders = files.filter((p) => {
      // 去掉注释后再检查，避免把说明文字里的 API 名误判为直调
      const code = fs
        .readFileSync(p, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      return /\bwx\./.test(code);
    });
    if (offenders.length) console.log('    违规定位:', offenders);
    return offenders.length === 0;
  })());
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
