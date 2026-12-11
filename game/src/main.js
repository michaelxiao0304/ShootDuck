'use strict';

/**
 * 装配与启动（组合根）。
 * 依赖方向：场景 → 框架 → 平台；玩法逻辑（gameplay）不依赖平台与渲染。
 */
var platform = require('./platform/index.js');
var loadTables = require('./config/index.js').loadTables;
var createViewport = require('./layout/viewport.js').createViewport;
var createLoop = require('./core/loop.js').createLoop;
var createSave = require('./save/store.js').createSave;
var createAudio = require('./audio/synth.js').createAudio;
var font = require('./render/font.js');
var createSprites = require('./render/sprites.js').createSprites;
var createBackground = require('./render/background.js').createBackground;
var createHud = require('./render/hud.js').createHud;
var createUI = require('./ui/widgets.js').createUI;
var createSceneManager = require('./scene/manager.js').createSceneManager;
var createRank = require('./rank/index.js').createRank;
var mockCloud = require('./rank/mockCloud.js');
var createSession = require('./gameplay/session.js').createSession;
var createTitleScene = require('./scene/title.js').createTitleScene;
var createPlayScene = require('./scene/play.js').createPlayScene;
var createResultScene = require('./scene/result.js').createResultScene;
var createRankScene = require('./scene/rank.js').createRankScene;

function showFatal(err) {
  try {
    var canvas = platform.getCanvas();
    var ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#2a0b0b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    var lines = String((err && err.message) || err).split('\n');
    for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], 12, 12 + i * 18);
  } catch (e) {
    /* 连画布都拿不到就只能靠日志 */
  }
  console.error(err);
}

function boot() {
  var tables = loadTables(); // 启动即校验配置表
  var canvas = platform.getCanvas();
  var ctx = canvas.getContext('2d');

  // 点阵字烘焙到离屏画布：HUD 每帧只发 drawImage，不再逐像素 fillRect
  font.setCanvasFactory(platform.createOffscreenCanvas);

  var vp = createViewport(platform, tables);
  var save = createSave(platform, tables);
  var audio = createAudio(platform, tables, save);

  var app = {
    platform: platform,
    tables: tables,
    canvas: canvas,
    ctx: ctx,
    vp: vp,
    save: save,
    audio: audio
  };

  app.sprites = createSprites(platform, tables);
  app.bg = createBackground(platform, tables);
  app.hud = createHud(tables);
  app.ui = createUI(tables);
  app.rank = createRank(app, mockCloud);
  app.scenes = createSceneManager(app);

  /** 场景工厂：避免场景之间互相 require 形成循环依赖 */
  app.go = {
    title: function () {
      return createTitleScene(app);
    },
    play: function (params) {
      return createPlayScene(app, params);
    },
    result: function (params) {
      return createResultScene(app, params);
    },
    rank: function () {
      return createRankScene(app);
    }
  };

  app.newSession = function (mode, seed) {
    return createSession(tables, mode, seed);
  };

  // ---- 坐标变换 ----
  /** 切到核心区逻辑坐标系（256×240） */
  app.applyCore = function (c) {
    c.setTransform(vp.s, 0, 0, vp.s, vp.coreX, vp.coreY);
    c.imageSmoothingEnabled = false;
  };
  /** 切到 UI 坐标系（CSS 像素） */
  app.applyUi = function (c) {
    c.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
  };
  /** 清屏并绘制背景层（含四周延展区） */
  app.drawBackdrop = function (c) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000000';
    c.fillRect(0, 0, vp.W, vp.H);
    app.applyCore(c);
    app.bg.drawBack(c);
  };
  /** 在当前（核心区）变换下绘制前景层 */
  app.drawFrontLayer = function (c) {
    app.bg.drawFront(c);
  };

  function resize() {
    vp.compute();
    // 赋相同的宽高也会清空画布并重新分配显存；尺寸没变时跳过
    if (canvas.width !== vp.W || canvas.height !== vp.H) {
      canvas.width = vp.W;
      canvas.height = vp.H;
      app.bg.rebuild(vp);
    }
    app.scenes.notifyResize();
  }
  app.resize = resize;
  resize();

  // ---- 平台能力接线 ----
  if (platform.name === 'wx') {
    platform.initCloud(tables.rank.cloudEnv);
    platform.showShareMenu();
    platform.keepScreenOn();
  }

  var loop = createLoop({
    stepHz: tables.global.loop.stepHz,
    maxDeltaMs: tables.global.loop.maxDeltaMs,
    requestFrame: platform.requestFrame,
    cancelFrame: platform.cancelFrame,
    update: function () {
      app.scenes.update();
    },
    render: function () {
      app.scenes.draw(ctx);
    }
  });

  platform.onTouchStart(function (pt) {
    audio.unlock(); // 首次触摸解锁音频
    app.scenes.tap(pt);
  });
  platform.onTouchMove(function (pt) {
    app.scenes.move(pt);
  });
  platform.onTouchEnd(function (pt) {
    app.scenes.end(pt);
  });
  platform.onWindowResize(resize);
  platform.onHide(function () {
    audio.suspend();
  });
  platform.onShow(function () {
    loop.reset(); // 丢弃后台期间的时间差
    audio.resume();
  });

  // ---- 启动页 ----
  var launch = platform.getLaunchOptions() || {};
  var q = launch.query || {};
  if (q.scene === 'play' && q.mode) {
    app.scenes.replace(app.go.play({ mode: q.mode, seed: q.seed ? parseInt(q.seed, 10) : undefined }));
  } else {
    app.scenes.replace(app.go.title());
    if (q.scene === 'rank') app.scenes.push(app.go.rank());
  }

  loop.start();

  if (platform.name === 'web') {
    window.__shootduck = app; // 预览调试入口
  }
}

try {
  boot();
} catch (err) {
  showFatal(err);
}
