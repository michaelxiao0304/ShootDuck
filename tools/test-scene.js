#!/usr/bin/env node
'use strict';

/**
 * 场景层自测（Node + 假画布 / 假平台，不需要浏览器与微信）。
 *
 * 覆盖：
 * - scene/manager.js：栈式切换、生命周期、输入只给栈顶、淡入遮罩、resize 通知
 * - scene/title.js：按钮布局与热区、进入模式 / 排行榜 / 静音
 * - scene/play.js：点击 → 核心区换算 → 开火 → 命中 的完整链路、
 *                  HUD 与延展区点击不耗子弹、暂停弹窗、结算跳转、各阶段绘制、猎狗表现
 * - scene/result.js：最高分写入、成绩上报三态、按钮行为
 * - scene/rank.js：好友榜 / 全服榜切换、授权引导、失败重试、滚动与裁剪、关闭
 *
 * 用法：node tools/test-scene.js
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { makeCtx, makeCanvas, makePlatform } = require(path.join(__dirname, 'helpers/fake.js'));

const tables = require(path.join(ROOT, 'game', 'src/generated/tables.js'));
const { createViewport } = require(path.join(ROOT, 'game', 'src/layout/viewport.js'));
const { createBus } = require(path.join(ROOT, 'game', 'src/core/events.js'));
const { createSave } = require(path.join(ROOT, 'game', 'src/save/store.js'));
const { createAudio } = require(path.join(ROOT, 'game', 'src/audio/synth.js'));
const { createSprites } = require(path.join(ROOT, 'game', 'src/render/sprites.js'));
const { createBackground } = require(path.join(ROOT, 'game', 'src/render/background.js'));
const { createHud } = require(path.join(ROOT, 'game', 'src/render/hud.js'));
const { createUI } = require(path.join(ROOT, 'game', 'src/ui/widgets.js'));
const { createSceneManager } = require(path.join(ROOT, 'game', 'src/scene/manager.js'));
const { createRank } = require(path.join(ROOT, 'game', 'src/rank/index.js'));
const mockCloud = require(path.join(ROOT, 'game', 'src/rank/mockCloud.js'));
const { createSession } = require(path.join(ROOT, 'game', 'src/gameplay/session.js'));
const { createTitleScene } = require(path.join(ROOT, 'game', 'src/scene/title.js'));
const { createPlayScene } = require(path.join(ROOT, 'game', 'src/scene/play.js'));
const { createResultScene } = require(path.join(ROOT, 'game', 'src/scene/result.js'));
const { createRankScene } = require(path.join(ROOT, 'game', 'src/scene/rank.js'));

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
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** 组装一个与 src/main.js 组合根等价的 app（平台、存档、音频、渲染都用真实实现 + 假平台） */
function makeApp(over) {
  const platform = makePlatform();
  const vp = createViewport(platform, tables);
  const save = createSave(platform, tables);
  const audio = createAudio(platform, tables, save);
  const app = {
    platform,
    tables,
    canvas: platform.getCanvas(),
    ctx: makeCtx(),
    vp,
    save,
    audio,
    bus: createBus(),
    _calls: []
  };
  app.sprites = createSprites(platform, tables);
  app.bg = createBackground(platform, tables);
  app.hud = createHud(tables);
  app.ui = createUI(tables);
  app.rank = createRank(app, mockCloud);
  app.scenes = createSceneManager(app);
  app.go = {
    title: () => createTitleScene(app),
    play: (p) => createPlayScene(app, p),
    result: (p) => createResultScene(app, p),
    rank: () => createRankScene(app)
  };
  app.newSession = (mode, seed) => createSession(tables, mode, seed);
  app.applyCore = (c) => {
    c.setTransform(vp.s, 0, 0, vp.s, vp.coreX, vp.coreY);
    c.imageSmoothingEnabled = false;
  };
  app.applyUi = (c) => c.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
  app.drawBackdrop = (c) => {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000000';
    c.fillRect(0, 0, vp.W, vp.H);
    app.applyCore(c);
    app.bg.drawBack(c);
  };
  app.drawFrontLayer = (c) => app.bg.drawFront(c);
  app.bg.rebuild(vp);
  app.resize = () => {
    vp.compute();
    app.bg.rebuild(vp);
    app.scenes.notifyResize();
  };
  if (over) over(app);
  return app;
}

/** 逻辑坐标 → CSS 坐标（与真实触摸一致） */
function toCss(app, x, y) {
  return { x: (app.vp.coreX + x * app.vp.s) / app.vp.dpr, y: (app.vp.coreY + y * app.vp.s) / app.vp.dpr };
}

/** 找到场景里的按钮：按 id 取（按钮只在场景内部，通过点击行为验证） */
function tapAt(app, scene, css) {
  scene.onTap(css);
}

async function main() {
  // ---------- 1. 场景管理 ----------
  section('1. 场景管理（scene/manager.js）');
  {
    const app = makeApp();
    const mgr = app.scenes;
    const log = [];
    const mk = (name) => ({
      name,
      enter: () => log.push(name + ':enter'),
      exit: () => log.push(name + ':exit'),
      update: () => log.push(name + ':update'),
      draw: () => log.push(name + ':draw'),
      onTap: () => log.push(name + ':tap'),
      onMove: () => log.push(name + ':move'),
      onEnd: () => log.push(name + ':end'),
      onResize: () => log.push(name + ':resize')
    });

    check('初始栈为空', mgr.top() === null);
    let threw = false;
    try {
      mgr.update();
      mgr.draw(app.ctx);
      mgr.tap({ x: 0, y: 0 });
      mgr.move({ x: 0, y: 0 });
      mgr.end({ x: 0, y: 0 });
      mgr.pop();
      mgr.notifyResize();
    } catch (e) {
      threw = true;
    }
    check('空栈时所有操作安全', !threw);

    mgr.replace(mk('a'));
    check('replace 后栈顶为新场景且触发 enter', mgr.top().name === 'a' && log[0] === 'a:enter');
    mgr.push(mk('b'));
    check('push 叠加且触发 enter', mgr.top().name === 'b' && log.indexOf('b:enter') >= 0);
    check('push 不触发下层 exit', log.indexOf('a:exit') === -1);

    log.length = 0;
    mgr.update();
    mgr.tap({ x: 1, y: 1 });
    mgr.move({ x: 1, y: 1 });
    mgr.end({ x: 1, y: 1 });
    check('更新与输入只作用于栈顶', log.join(',') === 'b:update,b:tap,b:move,b:end', log);

    mgr.pop();
    check('pop 触发栈顶 exit 并回到下层', log.indexOf('b:exit') >= 0 && mgr.top().name === 'a');

    log.length = 0;
    mgr.replace(mk('c'));
    check('replace 先 exit 旧场景再 enter 新场景', log.join(',') === 'a:exit,c:enter', log);

    mgr.pop();
    check('只剩一个场景时 pop 不弹出（防止空栈）', mgr.top().name === 'c');

    log.length = 0;
    mgr.notifyResize();
    check('notifyResize 通知栈内所有场景', log.join(',') === 'c:resize', log);

    // 淡入遮罩
    const app2 = makeApp();
    app2.platform._now = 1000;
    const mgr2 = app2.scenes;
    mgr2.replace({ draw: () => {} });
    const c1 = makeCtx();
    mgr2.draw(c1);
    const fadeRect = c1.rects.find((r) => r.w === app2.vp.W && r.h === app2.vp.H && typeof r.color === 'string' && r.color.indexOf('rgba(0,0,0,') === 0);
    check('切换后首帧绘制淡入遮罩', !!fadeRect, c1.rects.slice(-3));
    check('遮罩为全屏且使用 setTransform(1,0,0,1,0,0)', c1.transforms[c1.transforms.length - 1].a === 1);

    app2.platform._now = 1000 + tables.ui.anim.sceneFadeMs + 1;
    const c2 = makeCtx();
    mgr2.draw(c2);
    check('淡入结束后不再绘制遮罩', !c2.rects.some((r) => typeof r.color === 'string' && r.color.indexOf('rgba(0,0,0,') === 0));
  }

  // ---------- 2. 标题页 ----------
  section('2. 标题页（scene/title.js）');
  {
    const app = makeApp();
    const title = createTitleScene(app);
    app.scenes.replace(title);

    check('enter 后启动 BGM', Object.keys(app.platform._timers.intervals).length === 1);
    check('标题页为栈顶', app.scenes.top() === title);

    const ctx = makeCtx();
    title.draw(ctx);
    check('绘制不抛错且画了 5 个按钮（3 模式 + 排行榜 + 静音）', ctx.fills >= 5, ctx.fills);
    check('标题与副标题用系统字体绘制', ctx.texts.some((t) => t.text === tables.text.title) && ctx.texts.some((t) => t.text === tables.text.subtitle));
    check('绘制三个模式入口文案', tables.mode.rows.every((m) => ctx.texts.some((t) => t.text === tables.text.modeName[m.id])));
    check('绘制各模式最高分', tables.mode.rows.every((m) => ctx.texts.some((t) => t.text.indexOf(tables.text.bestLabel) === 0)));
    check('绘制适龄提示', ctx.texts.some((t) => t.text === tables.text.ageTip));

    // 布局：按钮全部落在 UI 可用区内，热区不小于最小触摸尺寸
    const ui = app.vp.ui;
    const btns = [];
    const orig = app.ui.button;
    app.ui.button = (c, b, now) => {
      btns.push(b);
      return orig(c, b, now);
    };
    title.draw(makeCtx());
    app.ui.button = orig;
    check('5 个按钮全部生成', btns.length === 5, btns.length);
    check('按钮都在安全区内', btns.every((b) => b.x >= ui.left - 0.01 && b.x + b.w <= ui.right + 0.01 && b.y >= ui.top - 0.01 && b.y + b.h <= ui.bottom + 0.01),
      btns.map((b) => [b.x, b.y, b.w, b.h]));
    check('按钮热区不小于最小触摸尺寸', btns.every((b) => b.w >= tables.global.render.minUiTouchPx && b.h >= tables.global.render.minUiTouchPx));
    check('按钮互不重叠', btns.every((a, i) => btns.every((b, j) => i === j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));

    const modeBtn = btns.find((b) => b.id === 'mode' && b.mode === 'B');
    const rankBtn = btns.find((b) => b.id === 'rank');
    const muteBtn = btns.find((b) => b.id === 'mute');
    check('三个模式按钮 + 排行榜 + 静音齐全', !!modeBtn && !!rankBtn && !!muteBtn);

    // 点击模式 → 进入对局
    const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    title.onTap(center(modeBtn));
    check('点击模式按钮切到对局场景', app.scenes.top() !== title && !!app.debugSession && app.debugSession.mode.id === 'B', app.debugSession && app.debugSession.mode.id);

    // 重新回到标题测其它按钮
    const app2 = makeApp();
    const t2 = createTitleScene(app2);
    app2.scenes.replace(t2);
    const btns2 = [];
    const orig2 = app2.ui.button;
    app2.ui.button = (c, b, now) => {
      btns2.push(b);
      return orig2(c, b, now);
    };
    t2.draw(makeCtx());
    app2.ui.button = orig2;

    t2.onTap(center(btns2.find((b) => b.id === 'rank')));
    check('点击排行榜按钮压栈排行榜场景', app2.scenes.top() !== t2 && app2.scenes.top() !== null);

    const before = app2.audio.isMuted();
    const muteBtn2 = btns2.find((b) => b.id === 'mute');
    t2.onTap(center(muteBtn2));
    check('点击静音按钮切换静音状态', app2.audio.isMuted() === !before);
    check('静音状态写入存档', app2.platform._store[tables.global.storage.mute] === (app2.audio.isMuted() ? '1' : '0'));
    const after = [];
    const orig3 = app2.ui.button;
    app2.ui.button = (c, b, now) => {
      after.push(b);
      return orig3(c, b, now);
    };
    t2.draw(makeCtx());
    app2.ui.button = orig3;
    const muteLabel = after.find((b) => b.id === 'mute').label;
    check('静音后按钮文案切换', muteLabel === (app2.audio.isMuted() ? tables.text.btn.unmute : tables.text.btn.mute), muteLabel);

    const depthBefore = app2.scenes.top();
    t2.onTap({ x: app2.vp.ui.right - 2, y: app2.vp.ui.top + 2 }); // 空白处
    check('点击空白处不触发任何切换', app2.scenes.top() === depthBefore);

    // 窗口尺寸变化后重排
    const app3 = makeApp();
    const t3 = createTitleScene(app3);
    app3.scenes.replace(t3);
    const grab = () => {
      const arr = [];
      const o = app3.ui.button;
      app3.ui.button = (c, b, now) => {
        arr.push(b);
        return o(c, b, now);
      };
      t3.draw(makeCtx());
      app3.ui.button = o;
      return arr;
    };
    const b1 = grab();
    app3.platform._info = { windowWidth: 667, windowHeight: 375, pixelRatio: 2, safeArea: null };
    app3.resize();
    const b2 = grab();
    check('窗口变化后按钮重新排布', b1[0].x !== b2[0].x || b1[0].w !== b2[0].w, { before: b1[0], after: b2[0] });
    check('重排后仍在屏幕内', b2.every((b) => b.x >= 0 && b.x + b.w <= 667 && b.y >= 0 && b.y + b.h <= 375));
  }

  // ---------- 3. 对局场景 ----------
  section('3. 对局场景（scene/play.js）');
  {
    const app = makeApp();
    const play = createPlayScene(app, { mode: 'A', seed: 31337 });
    app.scenes.replace(play);
    const s = app.debugSession;

    check('enter 创建对局并暴露调试入口', !!s && s.mode.id === 'A' && s.seed === 31337);
    check('开局事件已被消费（清空）', s.events.length === 0);
    const f0 = s.frame;
    play.update();
    check('update 推进逻辑帧', s.frame === f0 + 1);
    play.draw(app.ctx);
    check('开场阶段绘制不抛错', app.ctx.rects.length > 0);

    // 推进到可射击阶段
    while (s.phase !== 'play') play.update();
    check('进入 play 阶段且有 3 发子弹', s.phase === 'play' && s.shotsLeft === 3, { phase: s.phase, shots: s.shotsLeft });

    // HUD 面板上的点击不消耗子弹
    const hudPt = toCss(app, 128, tables.ui.hud.panelY + 10);
    const inputsBefore = s.inputs.length;
    play.onTap(hudPt);
    check('HUD 面板上的点击不消耗子弹', s.inputs.length === inputsBefore && s.shotsLeft === 3);

    // 延展区（核心区外）的点击不消耗子弹
    play.onTap({ x: 5, y: 200 });
    check('延展区点击不消耗子弹', s.inputs.length === inputsBefore && s.shotsLeft === 3);

    // 核心区内打空
    const missPt = toCss(app, 2, 2);
    play.onTap(missPt);
    play.update();
    check('核心区内点击 → 记录一次输入', s.inputs.length === inputsBefore + 1);
    check('打空消耗 1 发子弹', s.shotsLeft === 2, s.shotsLeft);
    check('打空不得分', s.score === 0);

    // 命中：点击飞行中的目标
    const t = s.targets.find((x) => x.state === 'fly');
    const hitPt = toCss(app, t.x, t.y);
    check('点击位置换算回核心区坐标（点哪打哪）', (() => {
      const back = app.vp.toCore(hitPt.x, hitPt.y);
      return Math.abs(back.x - t.x) < 0.01 && Math.abs(back.y - t.y) < 0.01;
    })());
    const before = s.score;
    play.onTap(hitPt);
    play.update();
    check('命中得分 = 该轮该鸭分值', s.score - before === s.rules.pointsOf(1, t.row), { got: s.score - before });
    check('命中后目标不再飞行', t.state !== 'fly');

    // 特效：命中十字与飘分
    const c = makeCtx();
    play.draw(c);
    const markColor = tables.ui.colors.hitMark;
    check('命中后绘制命中标记', c.rects.some((r) => r.color === markColor && r.w === 7));
    check('命中后 HUD 命中格点亮', c.rects.filter((r) => r.color === markColor && r.w === tables.ui.hud.hitCellW).length === 1);

    // 暂停 / 继续 / 退出
    const btns = [];
    const orig = app.ui.button;
    app.ui.button = (cc, b, now) => {
      btns.push(b);
      return orig(cc, b, now);
    };
    play.draw(makeCtx());
    app.ui.button = orig;
    const pauseBtn = btns.find((b) => b.id === 'pause');
    const muteBtn = btns.find((b) => b.id === 'mute');
    check('对局有暂停与静音按钮', !!pauseBtn && !!muteBtn);
    check('暂停按钮放在左侧延展区（不遮挡玩法区）', pauseBtn.x + pauseBtn.w <= app.vp.coreRectCss().x, { btn: pauseBtn, core: app.vp.coreRectCss() });

    const frameBefore = s.frame;
    play.onTap({ x: pauseBtn.x + 5, y: pauseBtn.y + 5 });
    const f1 = s.frame;
    play.update();
    check('暂停后逻辑不再推进', s.frame === f1 && f1 === frameBefore);
    const cPause = makeCtx();
    play.draw(cPause);
    check('暂停时绘制遮罩与弹窗', cPause.fills >= 2 && cPause.texts.some((t2) => t2.text === tables.text.pauseTitle));

    const pb = [];
    const orig2 = app.ui.button;
    app.ui.button = (cc, b, now) => {
      pb.push(b);
      return orig2(cc, b, now);
    };
    play.draw(makeCtx());
    app.ui.button = orig2;
    const resumeBtn = pb.find((b) => b.id === 'resume');
    const quitBtn = pb.find((b) => b.id === 'quit');
    check('暂停弹窗有继续与退出', !!resumeBtn && !!quitBtn);
    play.onTap({ x: resumeBtn.x + 5, y: resumeBtn.y + 5 });
    const f2 = s.frame;
    play.update();
    check('点继续后恢复推进', s.frame === f2 + 1);

    play.onTap({ x: pauseBtn.x + 5, y: pauseBtn.y + 5 });
    const pb2 = [];
    const orig3 = app.ui.button;
    app.ui.button = (cc, b, now) => {
      pb2.push(b);
      return orig3(cc, b, now);
    };
    play.draw(makeCtx());
    app.ui.button = orig3;
    const quit2 = pb2.find((b) => b.id === 'quit');
    play.onTap({ x: quit2.x + 5, y: quit2.y + 5 });
    check('点退出回到标题页', app.scenes.top() !== play);

    // 暂停时点击玩法区不开火
    const app2 = makeApp();
    const play2 = createPlayScene(app2, { mode: 'A', seed: 5 });
    app2.scenes.replace(play2);
    while (app2.debugSession.phase !== 'play') play2.update();
    const btn2 = [];
    const o2 = app2.ui.button;
    app2.ui.button = (cc, b, now) => {
      btn2.push(b);
      return o2(cc, b, now);
    };
    play2.draw(makeCtx());
    app2.ui.button = o2;
    const p2 = btn2.find((b) => b.id === 'pause');
    play2.onTap({ x: p2.x + 3, y: p2.y + 3 });
    const inputs2 = app2.debugSession.inputs.length;
    play2.onTap(toCss(app2, 128, 100));
    check('暂停时点击玩法区不开火', app2.debugSession.inputs.length === inputs2);

    // 静音按钮
    const m2 = btn2.find((b) => b.id === 'mute');
    const mutedBefore = app2.audio.isMuted();
    play2.onTap({ x: m2.x + 3, y: m2.y + 3 });
    check('对局内可切换静音', app2.audio.isMuted() === !mutedBefore);

    // 一枪不开 → Game Over → 自动跳结算
    const app3 = makeApp();
    const play3 = createPlayScene(app3, { mode: 'A', seed: 9 });
    app3.scenes.replace(play3);
    let guard = 0;
    while (!app3.debugSession.gameOver && guard++ < 40000) play3.update();
    check('一枪不开会 Game Over', app3.debugSession.gameOver === true);
    const delay = tables.ui.anim.resultDelayFrames;
    let steps = 0;
    while (app3.scenes.top() === play3 && steps < delay + 5) {
      play3.update();
      steps++;
    }
    check('Game Over 后延迟跳转到结算场景', app3.scenes.top() !== play3 && steps >= delay - 2 && steps <= delay + 2, steps);

    // 全流程自动玩家：跑完整局，逐阶段绘制不抛错
    const app4 = makeApp();
    const play4 = createPlayScene(app4, { mode: 'B', seed: 20240229 });
    app4.scenes.replace(play4);
    const s4 = app4.debugSession;
    const phases = new Set();
    let drew = 0;
    let threw = false;
    try {
      while (!s4.gameOver && s4.frame < tables.global.session.maxFrames) {
        if (s4.phase === 'play' && s4.shotsLeft > 0) {
          const tg = s4.targets.find((x) => x.state === 'fly');
          if (tg) play4.onTap(toCss(app4, tg.x, tg.y));
        }
        play4.update();
        phases.add(s4.phase);
        if (s4.frame % 200 === 0) {
          play4.draw(makeCtx());
          drew++;
        }
      }
    } catch (e) {
      threw = true;
      console.log('    异常：', e && e.stack);
    }
    check('自动玩家跑完整局不抛错', !threw && s4.gameOver);
    check('各阶段都被绘制过', drew > 5 && phases.size >= 4, { drew, phases: [...phases] });
    check('自动玩家有得分（点击链路有效）', s4.score > 0 && s4.totalHits > 0, { score: s4.score, hits: s4.totalHits });

    // 猎狗：Game A 有、Game C 无
    const app5 = makeApp();
    const play5 = createPlayScene(app5, { mode: 'A', seed: 3 });
    app5.scenes.replace(play5);
    let sawDog = false;
    for (let i = 0; i < 400 && !sawDog; i++) {
      play5.update();
      const c5 = makeCtx();
      play5.draw(c5);
      // 猎狗精灵是 36×26 的离屏画布，被 blit 进主画布
      if (c5.images.some((im) => im.img && im.img.width === 36 && im.img.height === 26)) sawDog = true;
    }
    check('Game A 会出现猎狗', sawDog);

    const app6 = makeApp();
    const play6 = createPlayScene(app6, { mode: 'C', seed: 3 });
    app6.scenes.replace(play6);
    let sawDogC = false;
    let sawClay = false;
    for (let i = 0; i < 600; i++) {
      play6.update();
      const c6 = makeCtx();
      play6.draw(c6);
      if (c6.images.some((im) => im.img && im.img.width === 36)) sawDogC = true;
      if (c6.rects.some((r) => r.color === tables.target.rows.find((r2) => r2.kind === 'clay').colors.body)) sawClay = true;
    }
    check('Game C 不出现猎狗', !sawDogC);
    check('Game C 绘制泥鸽（配置表配色）', sawClay);

    // 狗叼回击落的鸭子时汪汪两声；空手而归才是嘲笑
    const barkApp = makeApp();
    const barkPlay = createPlayScene(barkApp, { mode: 'A', seed: 4242 });
    barkApp.scenes.replace(barkPlay);
    const barkCalls = [];
    barkApp.audio.play = (n) => barkCalls.push(n);
    const bs = barkApp.debugSession;
    while (bs.phase !== 'play') barkPlay.update();
    const btarget = bs.targets.find((t) => t.state === 'fly');
    barkPlay.onTap(toCss(barkApp, btarget.x, btarget.y));
    barkCalls.length = 0;
    let bguard = 0;
    while (bs.phase !== 'groupShow' && bguard++ < 5000) barkPlay.update();
    check('狗叼回鸭子时播放汪汪声', barkCalls.indexOf('bark') >= 0, barkCalls);
    check('汪汪声配置含上扬峰值与持续段', !!tables.audio.sfx.bark && tables.audio.sfx.bark.start.length === 2 && tables.audio.sfx.bark.wave === 'bark' && tables.audio.sfx.bark.peak.length === 2 && tables.audio.sfx.bark.hold > 0 && tables.audio.sfx.bark.slide > 0);

    const noHitApp = makeApp();
    const noHitPlay = createPlayScene(noHitApp, { mode: 'A', seed: 7777 });
    noHitApp.scenes.replace(noHitPlay);
    const noHitCalls = [];
    noHitApp.audio.play = (n) => noHitCalls.push(n);
    let nhGuard = 0;
    while (noHitApp.debugSession.phase !== 'groupShow' && nhGuard++ < 5000) noHitPlay.update();
    check('空手而归时播放嘲笑而非汪汪', noHitCalls.indexOf('laugh') >= 0 && noHitCalls.indexOf('bark') < 0, noHitCalls);

    // 鸭子逃走：头顶小气泡 + 飘落羽毛（不再整屏刷色、不再放大字）
    const E = tables.ui.escape;
    const app7 = makeApp();
    const play7 = createPlayScene(app7, { mode: 'A', seed: 77 });
    app7.scenes.replace(play7);
    const hasBubble = (c) => c.fillColors.indexOf(tables.ui.colors.escapeTipBg) >= 0;
    const tipText = (c) => c.texts.find((t) => tables.text.escapeTips.indexOf(t.text) >= 0);
    let tipFrame = null;
    let tipCtx = null;
    for (let i = 0; i < 3000 && !tipFrame; i++) {
      play7.update();
      const c7 = makeCtx();
      play7.draw(c7);
      if (hasBubble(c7) && tipText(c7)) {
        tipFrame = i;
        tipCtx = c7;
      }
    }
    check('Game A 鸭子逃走时冒出小气泡', tipFrame !== null);
    const tip = tipText(tipCtx);
    check('气泡文案取自 text.escapeTips', !!tip);
    check('气泡用小字号（不是放大字）', tip && tip.font.indexOf('bold ' + E.tipFontPx + 'px') === 0, tip && tip.font);
    check('气泡跟随逃走的鸭子', (() => {
      const duck = app7.debugSession.targets.find((t) => t.escaping && t.state === 'fly');
      return !!duck && Math.abs(tip.x - duck.x) <= 4;
    })(), { tipX: tip && tip.x });
    check('同时飘落羽毛', tipCtx.rects.some((r) => r.color === tables.ui.colors.feather && r.w === 2 && r.h === 1));
    check('不再整屏刷色（没有覆盖整片天空的纯色块）',
      !tipCtx.rects.some((r) => r.color !== '#000000' && r.w >= tables.global.core.w && r.h >= tables.global.field.horizonY),
      tipCtx.rects.filter((r) => r.w >= tables.global.core.w && r.h >= tables.global.field.horizonY));
    // 气泡是短暂的：tipFrames 帧后消失
    let gone = false;
    for (let i = 0; i < E.tipFrames + 2 && !gone; i++) {
      play7.update();
      const c7 = makeCtx();
      play7.draw(c7);
      gone = !hasBubble(c7);
    }
    check('气泡在 tipFrames 帧后消失', gone);

    // 随机种子：不传 seed 也能开局
    const app8 = makeApp();
    const play8 = createPlayScene(app8, { mode: 'A' });
    app8.scenes.replace(play8);
    check('不传 seed 时自动生成随机种子', Number.isInteger(app8.debugSession.seed) && app8.debugSession.seed > 0);
  }

  // ---------- 4. 结算页 ----------
  section('4. 结算页（scene/result.js）');
  {
    const summary = (over) =>
      Object.assign({ mode: 'A', seed: 12345, score: 5000, round: 3, totalHits: 12, frames: 3000, cleared: false, inputs: [] }, over || {});

    // 上报成功 + 新纪录
    const app = makeApp();
    app.platform.callFunction = (name, payload) => {
      app._calls.push({ name, payload });
      return Promise.resolve({ ok: true, score: 5000, best: 5000, isBest: true });
    };
    const res = createResultScene(app, { summary: summary() });
    app.scenes.replace(res);
    await flush();
    check('enter 写入本地最高分', app.save.best('A') === 5000);
    check('enter 触发一次成绩上报', app._calls.length === 1 && app._calls[0].name === tables.rank.cloudFunction);
    check('上报载荷为 { action: submit, record }', app._calls[0].payload.action === 'submit' && app._calls[0].payload.record.score === 5000);
    check('上报成功后进入 ok 状态', (() => {
      const c = makeCtx();
      res.draw(c);
      return c.texts.some((t) => t.text === tables.text.rank.submitOk);
    })());
    const c = makeCtx();
    res.draw(c);
    check('绘制分数 / 轮次 / 命中 / 模式', c.texts.some((t) => t.text === '5000') && c.texts.some((t) => t.text.indexOf(tables.text.roundLabel) === 0) && c.texts.some((t) => t.text === tables.text.modeName.A));
    check('新纪录时绘制新纪录文案', c.texts.some((t) => t.text === tables.text.newRecord));

    // 非新纪录
    const app2 = makeApp();
    app2.save.submitBest('A', 99999);
    app2.platform.callFunction = () => Promise.resolve({ ok: true });
    const res2 = createResultScene(app2, { summary: summary({ score: 100 }) });
    app2.scenes.replace(res2);
    await flush();
    const c2 = makeCtx();
    res2.draw(c2);
    check('未刷新纪录时不显示新纪录', !c2.texts.some((t) => t.text === tables.text.newRecord));
    check('本地最高分保持更高值', app2.save.best('A') === 99999);

    // 校验被拒
    const app3 = makeApp();
    app3.platform.callFunction = () => Promise.resolve({ ok: false, reason: 'verify_failed' });
    const res3 = createResultScene(app3, { summary: summary() });
    app3.scenes.replace(res3);
    await flush();
    const c3 = makeCtx();
    res3.draw(c3);
    check('校验被拒时显示"未通过校验"', c3.texts.some((t) => t.text === tables.text.rank.submitRejected));

    // 上报异常
    const app4 = makeApp();
    app4.platform.callFunction = () => Promise.reject(new Error('网络失败'));
    const res4 = createResultScene(app4, { summary: summary() });
    app4.scenes.replace(res4);
    await flush();
    const c4 = makeCtx();
    res4.draw(c4);
    check('上报失败时显示失败提示且不影响结算展示', c4.texts.some((t) => t.text === tables.text.rank.submitFail) && c4.texts.some((t) => t.text === '5000'));

    // 按钮行为
    const app5 = makeApp();
    app5.platform.callFunction = () => Promise.resolve({ ok: true });
    const res5 = createResultScene(app5, { summary: summary({ mode: 'B' }) });
    app5.scenes.replace(res5);
    await flush();
    const grab = () => {
      const arr = [];
      const o = app5.ui.button;
      app5.ui.button = (cc, b, now) => {
        arr.push(b);
        return o(cc, b, now);
      };
      res5.draw(makeCtx());
      app5.ui.button = o;
      return arr;
    };
    const b = grab();
    check('结算页有再来一局 / 排行榜 / 返回', ['retry', 'rank', 'back'].every((id) => b.some((x) => x.id === id)));
    check('结算按钮都在安全区内', b.every((x) => x.x >= app5.vp.ui.left && x.x + x.w <= app5.vp.ui.right && x.y >= app5.vp.ui.top && x.y + x.h <= app5.vp.ui.bottom));

    const center = (x) => ({ x: x.x + x.w / 2, y: x.y + x.h / 2 });
    res5.onTap(center(b.find((x) => x.id === 'rank')));
    check('点排行榜压栈排行榜场景', app5.scenes.top() !== res5);

    const app6 = makeApp();
    app6.platform.callFunction = () => Promise.resolve({ ok: true });
    const res6 = createResultScene(app6, { summary: summary({ mode: 'C' }) });
    app6.scenes.replace(res6);
    await flush();
    const b6 = (() => {
      const arr = [];
      const o = app6.ui.button;
      app6.ui.button = (cc, bb, now) => {
        arr.push(bb);
        return o(cc, bb, now);
      };
      res6.draw(makeCtx());
      app6.ui.button = o;
      return arr;
    })();
    res6.onTap(center(b6.find((x) => x.id === 'retry')));
    check('点再来一局进入同模式新对局', app6.scenes.top() !== res6 && app6.debugSession && app6.debugSession.mode.id === 'C');

    const app7 = makeApp();
    app7.platform.callFunction = () => Promise.resolve({ ok: true });
    const res7 = createResultScene(app7, { summary: summary() });
    app7.scenes.replace(res7);
    await flush();
    const b7 = (() => {
      const arr = [];
      const o = app7.ui.button;
      app7.ui.button = (cc, bb, now) => {
        arr.push(bb);
        return o(cc, bb, now);
      };
      res7.draw(makeCtx());
      app7.ui.button = o;
      return arr;
    })();
    res7.onTap(center(b7.find((x) => x.id === 'back')));
    check('点返回回到标题页', app7.scenes.top() !== res7);
  }

  // ---------- 5. 排行榜页 ----------
  section('5. 排行榜页（scene/rank.js）');
  {
    const grabBtns = (app, scene) => {
      const arr = [];
      const o = app.ui.button;
      app.ui.button = (cc, b, now) => {
        arr.push(b);
        return o(cc, b, now);
      };
      scene.draw(makeCtx());
      app.ui.button = o;
      return arr;
    };
    const center = (x) => ({ x: x.x + x.w / 2, y: x.y + x.h / 2 });

    // 网页/mock 路径：好友榜直接由主域绘制
    const app = makeApp();
    const rank = createRankScene(app);
    app.scenes.replace(rank);
    await flush();
    let c = makeCtx();
    rank.draw(c);
    check('好友榜 mock 数据加载完成并绘制列表', c.texts.some((t) => t.text === '像素猎人') && c.texts.some((t) => t.text === '26800'), c.texts.slice(0, 6));
    check('好友榜绘制两个 Tab 与关闭按钮', c.texts.some((t) => t.text === tables.text.btn.friendTab) && c.texts.some((t) => t.text === tables.text.btn.globalTab) && c.texts.some((t) => t.text === tables.text.btn.close));
    check('好友榜底部提示', c.texts.some((t) => t.text === tables.text.rank.friendDelay));
    check('列表绘制使用裁剪（避免溢出面板）', c.clips === 1);

    const b = grabBtns(app, rank);
    const globalTab = b.find((x) => x.id === 'global');
    const closeBtn = b.find((x) => x.id === 'close');
    check('Tab 与关闭按钮生成', !!globalTab && !!closeBtn);

    // 切到全服榜
    app.platform.callFunction = (name, payload) => {
      app._calls.push({ name, payload });
      return Promise.resolve({
        ok: true,
        list: [
          { rank: 1, nickName: '第一名', score: 30000, isSelf: false },
          { rank: 2, nickName: '我（预览）', score: 12000, isSelf: true }
        ],
        total: 2,
        myRank: 2,
        myScore: 12000
      });
    };
    rank.onTap(center(globalTab));
    await flush();
    c = makeCtx();
    rank.draw(c);
    check('切到全服榜后请求云函数 list', app._calls.length === 1 && app._calls[0].payload.action === 'list');
    check('全服榜绘制列表与名次', c.texts.some((t) => t.text === '第一名') && c.texts.some((t) => t.text === '30000'));
    check('全服榜底部显示我的排名与分数', c.texts.some((t) => t.text.indexOf(tables.text.rank.myRank) === 0 && t.text.indexOf('12000') > 0), c.texts[c.texts.length - 1]);
    check('自己的行使用高亮色', c.fillColors.indexOf(tables.ui.colors.uiRowSelf) >= 0);

    // 全服榜加载失败 → 重试
    let failOnce = true;
    app.platform.callFunction = () => {
      if (failOnce) {
        failOnce = false;
        return Promise.reject(new Error('网络错误'));
      }
      return Promise.resolve({ ok: true, list: [], total: 0, myRank: null, myScore: 0 });
    };
    rank.onTap(center(globalTab)); // 已在 global tab：点同一 tab 不会重新请求
    const sameTab = grabBtns(app, rank).find((x) => x.id === 'friend');
    rank.onTap(center(sameTab));
    await flush();
    rank.onTap(center(grabBtns(app, rank).find((x) => x.id === 'global')));
    await flush();
    c = makeCtx();
    rank.draw(c);
    check('加载失败显示错误提示与重试按钮', c.texts.some((t) => t.text === tables.text.rank.error) && c.texts.some((t) => t.text === tables.text.btn.retryLoad));
    const retry = grabBtns(app, rank).find((x) => x.id === 'action');
    rank.onTap(center(retry));
    await flush();
    c = makeCtx();
    rank.draw(c);
    check('点重试后重新请求', app._calls.length >= 1);
    check('空榜显示空态文案', c.texts.some((t) => t.text === tables.text.rank.emptyGlobal) || c.texts.some((t) => t.text === tables.text.rank.notRanked));

    // 关闭
    const app2 = makeApp();
    const title2 = createTitleScene(app2);
    app2.scenes.replace(title2);
    const rank2 = createRankScene(app2);
    app2.scenes.push(rank2);
    await flush();
    rank2.onTap(center(grabBtns(app2, rank2).find((x) => x.id === 'close')));
    check('点关闭弹出排行榜回到下层', app2.scenes.top() === title2);

    // 滚动
    const app3 = makeApp();
    app3.platform._store[tables.rank.mockStorageKey] = JSON.stringify(
      Array.from({ length: 40 }, (_, i) => ({ nickName: '玩家' + i, score: 40000 - i * 100 }))
    );
    const rank3 = createRankScene(app3);
    app3.scenes.replace(rank3);
    await flush();
    const rowH = tables.ui.layout.rowH;
    rank3.onTap({ x: 400, y: 300 });
    rank3.onMove({ x: 400, y: 300 - rowH * 3 });
    const c3 = makeCtx();
    rank3.draw(c3);
    const firstRowText = c3.texts.find((t) => t.text === '玩家0');
    check('向上拖动后列表滚动（首行不再可见）', !firstRowText || firstRowText.y < 0, firstRowText);
    for (let i = 0; i < 200; i++) {
      rank3.onMove({ x: 400, y: 300 - 500 });
    }
    rank3.onMove({ x: 400, y: 300 + 99999 });
    rank3.onEnd();
    check('滚动被限制在 [0, 最大值] 内（不越界）', (() => {
      const c4 = makeCtx();
      rank3.draw(c4);
      const names = c4.texts.filter((t) => /^玩家\d+$/.test(t.text)).map((t) => t.text);
      return names.length > 0 && names.length <= 40;
    })());

    // 微信路径：开放数据域 native 绘制 + 授权
    const od = {
      msgs: [],
      canvas: makeCanvas(10, 10),
      postMessage(m) {
        this.msgs.push(m);
      },
      getSharedCanvas() {
        return this.canvas;
      }
    };
    const app4 = makeApp();
    let authOk = true;
    const authCalls = [];
    app4.platform.getOpenData = () => od;
    app4.platform.authorize = (scope) => {
      authCalls.push(scope);
      return Promise.resolve(authOk);
    };
    const rank4 = createRankScene(app4);
    app4.scenes.replace(rank4);
    await flush();
    check('打开排行榜时才申请好友互动授权', authCalls.length === 1 && authCalls[0] === tables.rank.scope);
    check('授权通过后进入开放数据域绘制模式', od.msgs.some((m) => m.cmd === 'show'), od.msgs);
    const showMsg = od.msgs.find((m) => m.cmd === 'show');
    check('show 消息带尺寸 / dpr / key / 自己的分数', showMsg.width > 0 && showMsg.height > 0 && showMsg.dpr === app4.vp.dpr && showMsg.key === tables.rank.storageKey);
    check('sharedCanvas 尺寸按 dpr 放大', od.canvas.width === showMsg.width && od.canvas.height === showMsg.height);
    const c5 = makeCtx();
    rank4.draw(c5);
    check('native 模式主域只 drawImage 共享画布', c5.images.some((im) => im.img === od.canvas));

    // 滚动转发到开放数据域
    rank4.onTap({ x: 400, y: 300 });
    rank4.onMove({ x: 400, y: 260 });
    check('native 模式滚动转发为 postMessage', od.msgs.some((m) => m.cmd === 'scroll' && m.dy === -40), od.msgs.slice(-2));
    rank4.onEnd();

    // 切到全服榜要 detach 开放数据域
    const tabG = grabBtns(app4, rank4).find((x) => x.id === 'global');
    app4.platform.callFunction = () => Promise.resolve({ ok: true, list: [], total: 0, myRank: null, myScore: 0 });
    rank4.onTap(center(tabG));
    await flush();
    check('切到全服榜时通知开放数据域隐藏', od.msgs.some((m) => m.cmd === 'hide'));

    // 授权被拒 → 引导
    const app5 = makeApp();
    app5.platform.getOpenData = () => od;
    app5.platform.authorize = () => Promise.resolve(false);
    const rank5 = createRankScene(app5);
    app5.scenes.replace(rank5);
    await flush();
    const c6 = makeCtx();
    rank5.draw(c6);
    check('授权被拒时显示引导文案与授权按钮', c6.texts.some((t) => t.text === tables.text.rank.needAuth) && c6.texts.some((t) => t.text === tables.text.btn.authorize));

    // 拒绝后重新授权成功
    let second = false;
    app5.platform.authorize = () => {
      second = true;
      return Promise.resolve(true);
    };
    rank5.onTap(center(grabBtns(app5, rank5).find((x) => x.id === 'action')));
    await flush();
    check('点授权按钮可重新申请', second === true);

    // 退出场景时 detach
    const app6 = makeApp();
    const od2 = {
      msgs: [],
      canvas: makeCanvas(10, 10),
      postMessage(m) {
        this.msgs.push(m);
      },
      getSharedCanvas() {
        return this.canvas;
      }
    };
    app6.platform.getOpenData = () => od2;
    app6.platform.authorize = () => Promise.resolve(true);
    const t6 = createTitleScene(app6);
    app6.scenes.replace(t6);
    const r6 = createRankScene(app6);
    app6.scenes.push(r6);
    await flush();
    app6.scenes.pop();
    check('退出排行榜场景时通知开放数据域隐藏', od2.msgs.some((m) => m.cmd === 'hide'));
  }

  console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
