(function(){
var __mods = {};
var __cache = {};
function __resolve(from, p){
  var base = from.split("/").slice(0, -1);
  var parts = p.split("/");
  for (var i = 0; i < parts.length; i++) {
    var s = parts[i];
    if (s === "." || s === "") continue;
    if (s === "..") base.pop(); else base.push(s);
  }
  var id = base.join("/");
  return id.slice(-3) === ".js" ? id : id + ".js";
}
function __req(id){
  if (__cache[id]) return __cache[id].exports;
  if (!__mods[id]) throw new Error("模块未打包: " + id);
  var m = { exports: {} };
  __cache[id] = m;
  __mods[id](m, m.exports, function(p){ return __req(__resolve(id, p)); });
  return m.exports;
}
__mods["game/src/main.js"] = function(module, exports, require){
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

};
__mods["game/src/platform/index.js"] = function(module, exports, require){
'use strict';

/**
 * 平台适配层入口。
 * 业务代码只依赖这里导出的统一接口，不出现任何 wx.* / wx.cloud.* 调用。
 * - 微信小游戏：platform/wx.js
 * - 网页预览：platform/web.js（全部平台能力用本地 mock 替代）
 * 判定依据用 wx.createCanvas（小游戏基础库唯一提供的画布 API）：
 * 小游戏没有 BOM/DOM，也没有 wx.getCanvas，误用它做探测会静默退回 web 适配器，
 * 进而在小游戏里调用 document.* 直接崩溃。
 */
var isWx = typeof wx !== 'undefined' && typeof wx.createCanvas === 'function';

module.exports = isWx ? require('./wx.js') : require('./web.js');

};
__mods["game/src/platform/wx.js"] = function(module, exports, require){
'use strict';

/**
 * 微信小游戏适配器。
 * 所有 API 均来自微信官方文档，调用前已核对：
 * - wx.createCanvas（小游戏唯一画布 API：首次调用得到上屏画布，之后都是离屏画布）
 * - wx.getWindowInfo / wx.getSystemInfoSync（窗口尺寸、DPR、safeArea）
 * - wx.getMenuButtonBoundingClientRect（胶囊按钮避让）
 * - wx.onTouchStart / onTouchMove / onTouchEnd（clientX/clientY 为逻辑像素）
 * - wx.onWindowResize（折叠屏、旋转、PC 拖拽窗口）
 * - wx.createWebAudioContext（音效合成；2.25.3+ 创建后需 resume 一次）
 * - wx.cloud.init / wx.cloud.callFunction（云开发，全服榜）
 * - wx.getOpenDataContext / wx.getSharedCanvas（开放数据域，好友榜）
 * - wx.authorize({ scope: 'scope.WxFriendInteraction' })（好友互动授权）
 * - wx.vibrateShort / wx.shareAppMessage / wx.setKeepScreenOn
 */
/**
 * 上屏画布必须缓存：wx.createCanvas() 首次调用返回上屏画布，之后调用都是离屏画布。
 * 小游戏没有 wx.getCanvas，重复调用 createCanvas 会把主画布变成离屏，导致黑屏。
 */
var screenCanvas = null;

function getCanvas() {
  if (!screenCanvas) screenCanvas = wx.createCanvas();
  return screenCanvas;
}

module.exports = {
  name: 'wx',

  getCanvas: getCanvas,

  createOffscreenCanvas: function (w, h) {
    getCanvas(); // 先把上屏画布占住，避免离屏画布抢走首次调用
    var c = wx.createCanvas();
    c.width = w;
    c.height = h;
    return c;
  },

  requestFrame: function (cb) {
    return requestAnimationFrame(cb);
  },
  cancelFrame: function (h) {
    cancelAnimationFrame(h);
  },
  now: function () {
    return Date.now();
  },
  setTimeout: function (fn, ms) {
    return setTimeout(fn, ms);
  },
  clearTimeout: function (h) {
    clearTimeout(h);
  },
  setInterval: function (fn, ms) {
    return setInterval(fn, ms);
  },
  clearInterval: function (h) {
    clearInterval(h);
  },

  getWindowInfo: function () {
    var info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return {
      windowWidth: info.windowWidth,
      windowHeight: info.windowHeight,
      pixelRatio: info.pixelRatio || 1,
      safeArea: info.safeArea || null
    };
  },

  getMenuButtonRect: function () {
    try {
      return wx.getMenuButtonBoundingClientRect();
    } catch (e) {
      return null;
    }
  },

  getDevicePlatform: function () {
    try {
      return wx.getDeviceInfo ? wx.getDeviceInfo().platform : wx.getSystemInfoSync().platform;
    } catch (e) {
      return 'unknown';
    }
  },

  onTouchStart: function (cb) {
    wx.onTouchStart(function (e) {
      var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      if (t) cb({ x: t.clientX, y: t.clientY });
    });
  },
  onTouchMove: function (cb) {
    wx.onTouchMove(function (e) {
      var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      if (t) cb({ x: t.clientX, y: t.clientY });
    });
  },
  onTouchEnd: function (cb) {
    wx.onTouchEnd(function (e) {
      var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      if (t) cb({ x: t.clientX, y: t.clientY });
    });
  },

  onWindowResize: function (cb) {
    if (wx.onWindowResize) wx.onWindowResize(cb);
  },
  onShow: function (cb) {
    wx.onShow(cb);
  },
  onHide: function (cb) {
    wx.onHide(cb);
  },

  vibrateShort: function () {
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (e) {
      /* iOS 部分机型无效，静默降级 */
    }
  },

  getStorageSync: function (key) {
    try {
      return wx.getStorageSync(key);
    } catch (e) {
      return null;
    }
  },
  setStorageSync: function (key, value) {
    try {
      wx.setStorageSync(key, value);
    } catch (e) {
      /* 存档失败不影响主流程 */
    }
  },

  createAudioContext: function () {
    return wx.createWebAudioContext ? wx.createWebAudioContext() : null;
  },

  initCloud: function (env) {
    if (!wx.cloud) return false;
    var opt = { traceUser: true };
    if (env) opt.env = env;
    wx.cloud.init(opt);
    return true;
  },

  callFunction: function (name, data) {
    return wx.cloud.callFunction({ name: name, data: data }).then(function (res) {
      return res.result;
    });
  },

  /** 开放数据域桥：主域只能 postMessage 与读取 sharedCanvas */
  getOpenData: function () {
    if (!wx.getOpenDataContext || !wx.getSharedCanvas) return null;
    var ctx = wx.getOpenDataContext();
    return {
      postMessage: function (msg) {
        ctx.postMessage(msg);
      },
      getSharedCanvas: function () {
        return wx.getSharedCanvas();
      }
    };
  },

  authorize: function (scope) {
    return new Promise(function (resolve) {
      wx.authorize({
        scope: scope,
        success: function () {
          resolve(true);
        },
        fail: function () {
          resolve(false);
        }
      });
    });
  },

  share: function (payload) {
    try {
      wx.shareAppMessage(payload);
    } catch (e) {
      /* 分享失败不阻断流程 */
    }
  },
  showShareMenu: function () {
    try {
      wx.showShareMenu({ menus: ['shareAppMessage'] });
    } catch (e) {
      /* 忽略 */
    }
  },

  getLaunchOptions: function () {
    try {
      return wx.getLaunchOptionsSync() || {};
    } catch (e) {
      return {};
    }
  },

  keepScreenOn: function () {
    try {
      wx.setKeepScreenOn({ keepScreenOn: true });
    } catch (e) {
      /* 忽略 */
    }
  }
};

};
__mods["game/src/platform/web.js"] = function(module, exports, require){
'use strict';

/**
 * 网页预览适配器：把平台能力全部用本地 mock 替代，保证链接打开即可玩。
 * - 画布：页面里的 #game
 * - 触摸：pointer 事件（clientX/clientY 即逻辑像素）
 * - 安全区：读取 CSS env(safe-area-inset-*)
 * - 存档：localStorage
 * - 好友榜 / 全服榜：由 rank/mockCloud.js 提供假数据（见 src/rank/index.js）
 * - 音频：浏览器 AudioContext
 */
var canvas = null;
var resizeCbs = [];
var showCbs = [];
var hideCbs = [];

function getCanvas() {
  if (!canvas) {
    canvas = document.getElementById('game');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'game';
      document.body.appendChild(canvas);
    }
  }
  return canvas;
}

function readSafeArea() {
  var w = window.innerWidth;
  var h = window.innerHeight;
  var probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;' +
    'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);' +
    'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);';
  document.body.appendChild(probe);
  var cs = window.getComputedStyle(probe);
  var l = parseFloat(cs.paddingLeft) || 0;
  var r = parseFloat(cs.paddingRight) || 0;
  var t = parseFloat(cs.paddingTop) || 0;
  var b = parseFloat(cs.paddingBottom) || 0;
  document.body.removeChild(probe);
  return { left: l, top: t, right: w - r, bottom: h - b, width: w - l - r, height: h - t - b };
}

function parseQuery() {
  var out = {};
  var s = (window.location.search || '').replace(/^\?/, '');
  if (!s) return out;
  s.split('&').forEach(function (kv) {
    var p = kv.split('=');
    if (p[0]) out[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
  });
  return out;
}

function bindPointer(type, cb) {
  getCanvas().addEventListener(
    type,
    function (e) {
      e.preventDefault();
      cb({ x: e.clientX, y: e.clientY });
    },
    { passive: false }
  );
}

window.addEventListener('resize', function () {
  resizeCbs.forEach(function (cb) {
    cb();
  });
});
document.addEventListener('visibilitychange', function () {
  (document.hidden ? hideCbs : showCbs).forEach(function (cb) {
    cb();
  });
});

module.exports = {
  name: 'web',

  getCanvas: getCanvas,
  createOffscreenCanvas: function (w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  },

  requestFrame: function (cb) {
    return window.requestAnimationFrame(cb);
  },
  cancelFrame: function (h) {
    window.cancelAnimationFrame(h);
  },
  now: function () {
    return Date.now();
  },
  setTimeout: function (fn, ms) {
    return window.setTimeout(fn, ms);
  },
  clearTimeout: function (h) {
    window.clearTimeout(h);
  },
  setInterval: function (fn, ms) {
    return window.setInterval(fn, ms);
  },
  clearInterval: function (h) {
    window.clearInterval(h);
  },

  getWindowInfo: function () {
    return {
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      pixelRatio: window.devicePixelRatio || 1,
      safeArea: readSafeArea()
    };
  },
  getMenuButtonRect: function () {
    return null; // 网页没有胶囊按钮
  },
  getDevicePlatform: function () {
    return 'web';
  },

  onTouchStart: function (cb) {
    bindPointer('pointerdown', cb);
  },
  onTouchMove: function (cb) {
    bindPointer('pointermove', cb);
  },
  onTouchEnd: function (cb) {
    bindPointer('pointerup', cb);
  },
  onWindowResize: function (cb) {
    resizeCbs.push(cb);
  },
  onShow: function (cb) {
    showCbs.push(cb);
  },
  onHide: function (cb) {
    hideCbs.push(cb);
  },

  vibrateShort: function () {
    if (navigator.vibrate) {
      try {
        navigator.vibrate(15);
      } catch (e) {
        /* 忽略 */
      }
    }
  },

  getStorageSync: function (key) {
    try {
      var v = window.localStorage.getItem(key);
      return v === null ? null : v;
    } catch (e) {
      return null;
    }
  },
  setStorageSync: function (key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch (e) {
      /* 忽略 */
    }
  },

  createAudioContext: function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    return AC ? new AC() : null;
  },

  initCloud: function () {
    return false;
  },
  callFunction: function () {
    return Promise.reject(new Error('web 预览不直连云函数，由 rank/mockCloud.js 接管'));
  },

  getOpenData: function () {
    return null; // 网页没有开放数据域，好友榜用 mock 数据由主域直接绘制
  },
  authorize: function () {
    return Promise.resolve(true);
  },

  share: function () {
    /* 网页预览不触发分享 */
  },
  showShareMenu: function () {},
  getLaunchOptions: function () {
    return { query: parseQuery() };
  },
  keepScreenOn: function () {}
};

};
__mods["game/src/config/index.js"] = function(module, exports, require){
'use strict';

var tables = require('../generated/tables.js');
var validateTables = require('./validator.js').validateTables;

/**
 * 配置表加载入口。
 * tables.js 由 tools/build.js 从 config/*.json 生成（数值与代码分离）。
 * 启动即校验：校验不通过直接抛错，不带坏数值进入对局。
 */
function loadTables() {
  var errs = validateTables(tables);
  if (errs.length) {
    throw new Error('配置表校验失败：\n' + errs.join('\n'));
  }
  return tables;
}

module.exports = { loadTables: loadTables, tables: tables };

};
__mods["game/src/generated/tables.js"] = function(module, exports, require){
/* 由 tools/build.js 从 config/*.json 生成，请勿手改。改数值只改 config/ 下的表。 */
module.exports = {
  "global": {
    "schemaVersion": 1,
    "core": {
      "w": 256,
      "h": 240
    },
    "field": {
      "skyTop": 12,
      "horizonY": 150,
      "grassTopY": 168,
      "spawnY": 172,
      "spawnXMin": 28,
      "spawnXMax": 228,
      "spawnDirIds": [
        "NE",
        "N",
        "NW"
      ],
      "escapeDirIds": [
        "NE",
        "N",
        "NW"
      ],
      "noDownBelowY": 126,
      "clayStartXMin": 96,
      "clayStartXMax": 160,
      "clayStartY": 158,
      "clayEndXMin": 16,
      "clayEndXMax": 240,
      "clayEndYMin": 24,
      "clayEndYMax": 118
    },
    "loop": {
      "stepHz": 60,
      "maxDeltaMs": 250
    },
    "render": {
      "maxPixelRatio": 3,
      "minUiTouchPx": 44,
      "safeInsetFallback": 12,
      "capsuleGapPx": 8
    },
    "audio": {
      "bgmVolume": 0.3,
      "sfxVolume": 0.7
    },
    "storage": {
      "best": "sd_best",
      "mute": "sd_mute"
    },
    "session": {
      "targetsPerRound": 10,
      "introFrames": 100,
      "groupIntroFrames": 56,
      "groupShowFrames": 84,
      "groupShowFramesNoDog": 30,
      "roundResultFrames": 160,
      "maxRounds": 99,
      "maxFrames": 216000,
      "goodEveryRounds": 10
    }
  },
  "round": {
    "schemaVersion": 1,
    "rows": [
      {
        "id": "r1_10",
        "roundFrom": 1,
        "roundTo": 10,
        "passLine": 6,
        "speedLevel": 1
      },
      {
        "id": "r11_12",
        "roundFrom": 11,
        "roundTo": 12,
        "passLine": 7,
        "speedLevel": 2
      },
      {
        "id": "r13_14",
        "roundFrom": 13,
        "roundTo": 14,
        "passLine": 8,
        "speedLevel": 2
      },
      {
        "id": "r15_19",
        "roundFrom": 15,
        "roundTo": 19,
        "passLine": 9,
        "speedLevel": 3
      },
      {
        "id": "r20_99",
        "roundFrom": 20,
        "roundTo": 99,
        "passLine": 10,
        "speedLevel": 3
      }
    ]
  },
  "score": {
    "schemaVersion": 1,
    "duck": [
      {
        "id": "d1_5",
        "roundFrom": 1,
        "roundTo": 5,
        "points": {
          "black": 500,
          "blue": 1000,
          "red": 1500
        }
      },
      {
        "id": "d6_10",
        "roundFrom": 6,
        "roundTo": 10,
        "points": {
          "black": 800,
          "blue": 1600,
          "red": 2400
        }
      },
      {
        "id": "d11_99",
        "roundFrom": 11,
        "roundTo": 99,
        "points": {
          "black": 1000,
          "blue": 2000,
          "red": 3000
        }
      }
    ],
    "clay": [
      {
        "id": "c1_5",
        "roundFrom": 1,
        "roundTo": 5,
        "clayPoints": 1000
      },
      {
        "id": "c6_10",
        "roundFrom": 6,
        "roundTo": 10,
        "clayPoints": 1500
      },
      {
        "id": "c11_99",
        "roundFrom": 11,
        "roundTo": 99,
        "clayPoints": 2000
      }
    ],
    "perfect": [
      {
        "id": "p1_10",
        "roundFrom": 1,
        "roundTo": 10,
        "bonus": 10000
      },
      {
        "id": "p11_15",
        "roundFrom": 11,
        "roundTo": 15,
        "bonus": 15000
      },
      {
        "id": "p16_20",
        "roundFrom": 16,
        "roundTo": 20,
        "bonus": 20000
      },
      {
        "id": "p21_99",
        "roundFrom": 21,
        "roundTo": 99,
        "bonus": 30000
      }
    ]
  },
  "target": {
    "schemaVersion": 1,
    "dirs": [
      {
        "id": "E",
        "dx": 1,
        "dy": 0
      },
      {
        "id": "NE",
        "dx": 0.7071,
        "dy": -0.7071
      },
      {
        "id": "N",
        "dx": 0,
        "dy": -1
      },
      {
        "id": "NW",
        "dx": -0.7071,
        "dy": -0.7071
      },
      {
        "id": "W",
        "dx": -1,
        "dy": 0
      },
      {
        "id": "SW",
        "dx": -0.7071,
        "dy": 0.7071
      },
      {
        "id": "S",
        "dx": 0,
        "dy": 1
      },
      {
        "id": "SE",
        "dx": 0.7071,
        "dy": 0.7071
      }
    ],
    "spawn": {
      "duckTypeIds": [
        "black",
        "blue",
        "red"
      ],
      "clayTypeId": "clay"
    },
    "rows": [
      {
        "id": "black",
        "kind": "duck",
        "scoreKey": "black",
        "speed": [
          1.05,
          1.3,
          1.55
        ],
        "turnInterval": [
          54,
          46,
          38
        ],
        "maxTurns": [
          3,
          3,
          2
        ],
        "escapeFrames": [
          330,
          280,
          240
        ],
        "escapeSpeedMul": 1.5,
        "fallSpeed": 2.2,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#2c2b3a",
          "wing": "#4a4a63",
          "beak": "#f5a623",
          "eye": "#ffffff"
        }
      },
      {
        "id": "blue",
        "kind": "duck",
        "scoreKey": "blue",
        "speed": [
          1.3,
          1.6,
          1.9
        ],
        "turnInterval": [
          46,
          40,
          34
        ],
        "maxTurns": [
          3,
          2,
          2
        ],
        "escapeFrames": [
          290,
          250,
          210
        ],
        "escapeSpeedMul": 1.5,
        "fallSpeed": 2.4,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#2f6fd6",
          "wing": "#6ea4f2",
          "beak": "#f5a623",
          "eye": "#ffffff"
        }
      },
      {
        "id": "red",
        "kind": "duck",
        "scoreKey": "red",
        "speed": [
          1.6,
          1.95,
          2.3
        ],
        "turnInterval": [
          40,
          34,
          28
        ],
        "maxTurns": [
          2,
          2,
          2
        ],
        "escapeFrames": [
          250,
          215,
          185
        ],
        "escapeSpeedMul": 1.6,
        "fallSpeed": 2.6,
        "fallsOnHit": true,
        "hitFreezeFrames": 8,
        "hitBox": {
          "w": 14,
          "h": 12
        },
        "hitPad": 3,
        "colors": {
          "body": "#d63a2f",
          "wing": "#f28a7a",
          "beak": "#ffd23f",
          "eye": "#ffffff"
        }
      },
      {
        "id": "clay",
        "kind": "clay",
        "scoreKey": "clay",
        "lifeFrames": [
          150,
          125,
          105
        ],
        "minScale": 0.25,
        "fallsOnHit": false,
        "hitFreezeFrames": 6,
        "hitBox": {
          "w": 18,
          "h": 9
        },
        "hitPad": 3,
        "colors": {
          "body": "#e2712d",
          "wing": "#f7b27a"
        }
      }
    ]
  },
  "mode": {
    "schemaVersion": 1,
    "rows": [
      {
        "id": "A",
        "targetsPerGroup": 1,
        "groupsPerRound": 10,
        "shotsPerGroup": 3,
        "targetKind": "duck",
        "hasDog": true
      },
      {
        "id": "B",
        "targetsPerGroup": 2,
        "groupsPerRound": 5,
        "shotsPerGroup": 3,
        "targetKind": "duck",
        "hasDog": true
      },
      {
        "id": "C",
        "targetsPerGroup": 2,
        "groupsPerRound": 5,
        "shotsPerGroup": 3,
        "targetKind": "clay",
        "hasDog": false
      }
    ]
  },
  "ui": {
    "schemaVersion": 1,
    "colors": {
      "skyBands": [
        "#3b8fe0",
        "#4c9fea",
        "#63b2f2",
        "#7fc4f7",
        "#9dd4fa",
        "#bce2fc"
      ],
      "cloud": "#ffffff",
      "hillFar": "#6aa87a",
      "hill": "#3f7d4a",
      "treeTrunk": "#6b4a2a",
      "treeLeaf": "#2f6b3a",
      "treeLeafLight": "#3f8a4a",
      "grassBack": "#4c9a3f",
      "grassFront": "#2f7a2f",
      "grassDark": "#1f5a22",
      "ground": "#8a6a3a",
      "groundDark": "#6f5229",
      "hudBg": "#000000",
      "hudText": "#ffffff",
      "hudLabel": "#ffd23f",
      "hudPass": "#4aa3ff",
      "bullet": "#ffd23f",
      "bulletEmpty": "#555555",
      "hitMark": "#ffffff",
      "hitEmpty": "#3a3a3a",
      "missMark": "#ff5a4a",
      "floatScore": "#ffffff",
      "escapeTipBg": "#ffffff",
      "escapeTipText": "#2c2b3a",
      "feather": "#ffffff",
      "dogBody": "#c8894a",
      "dogDark": "#7a4a22",
      "dogLight": "#f2d6a8",
      "dogNose": "#2a1c14",
      "uiPanel": "#101622",
      "uiPanelBorder": "#ffd23f",
      "uiButton": "#243a66",
      "uiButtonDown": "#16264a",
      "uiButtonPrimary": "#2f5fb8",
      "uiButtonDisabled": "#3a3f4a",
      "uiButtonBorder": "#5b79b8",
      "uiButtonText": "#ffffff",
      "uiText": "#ffffff",
      "uiSubText": "#b8c4d8",
      "uiHighlight": "#ffd23f",
      "uiRow": "#1b2436",
      "uiRowSelf": "#3a4f86",
      "uiDim": "rgba(0,0,0,0.62)"
    },
    "anim": {
      "buttonPressMs": 120,
      "sceneFadeMs": 180,
      "floatScoreFrames": 50,
      "floatScoreRise": 0.5,
      "shotMarkFrames": 14,
      "shakeFrames": 8,
      "shakeAmp": 2,
      "flapFrames": 6,
      "dogWalkCycleFrames": 8,
      "dogRiseFrames": 12,
      "dogPoseCycleFrames": 10,
      "resultDelayFrames": 90
    },
    "escape": {
      "tipFrames": 80,
      "tipFadeFrames": 20,
      "tipFontPx": 9,
      "tipPadX": 4,
      "tipPadY": 2,
      "tipOffsetY": 12,
      "featherCount": 4,
      "featherFrames": 55,
      "featherFall": 0.35,
      "featherSpread": 0.25
    },
    "hud": {
      "panelY": 200,
      "marginX": 8,
      "bulletSize": 4,
      "bulletGap": 2,
      "hitCellW": 6,
      "hitCellH": 6,
      "hitCellGap": 2,
      "hitStartX": 34
    },
    "layout": {
      "buttonW": 150,
      "buttonH": 44,
      "buttonGap": 10,
      "smallButtonW": 60,
      "smallButtonH": 40,
      "panelW": 460,
      "panelH": 270,
      "rowH": 36,
      "tabH": 34,
      "listPad": 8
    },
    "banner": {
      "round": "ROUND",
      "pass": "PASS",
      "fail": "FAIL",
      "perfect": "PERFECT!!",
      "good": "GOOD!!",
      "gameOver": "GAME OVER",
      "clear": "ALL CLEAR",
      "passLine": "PASS LINE"
    },
    "font": {
      "cjkPx": 16,
      "family": "sans-serif"
    }
  },
  "text": {
    "schemaVersion": 1,
    "title": "打鸭子",
    "subtitle": "SHOOT DUCK",
    "modeName": {
      "A": "GAME A · 单鸭",
      "B": "GAME B · 双鸭",
      "C": "GAME C · 泥鸽"
    },
    "modeTip": {
      "A": "每组 1 只鸭 · 3 发子弹",
      "B": "每组 2 只鸭 · 共用 3 发",
      "C": "每组 2 个泥鸽 · 共用 3 发"
    },
    "bestLabel": "最高",
    "escapeTips": [
      "飞走啦~",
      "溜了溜了~",
      "拜拜~",
      "跑掉了~"
    ],
    "btn": {
      "rank": "排行榜",
      "mute": "音效：开",
      "unmute": "音效：关",
      "pause": "暂停",
      "resume": "继续",
      "quit": "退出",
      "retry": "再来一局",
      "back": "返回",
      "close": "关闭",
      "friendTab": "好友榜",
      "globalTab": "全服榜",
      "authorize": "授权好友互动",
      "retryLoad": "重试"
    },
    "pauseTitle": "暂停",
    "resultTitle": "本局结束",
    "newRecord": "新纪录！",
    "scoreLabel": "得分",
    "roundLabel": "到达轮次",
    "hitLabel": "命中总数",
    "modeLabel": "模式",
    "rank": {
      "loading": "加载中…",
      "emptyFriend": "还没有好友上榜，快去邀请吧",
      "emptyGlobal": "榜单暂无数据",
      "error": "加载失败",
      "needAuth": "授权后可查看好友排名",
      "myRank": "我的排名",
      "notRanked": "未上榜",
      "friendDelay": "部分好友可能稍后显示",
      "noScore": "暂无成绩",
      "submitOk": "成绩已同步到排行榜",
      "submitFail": "排行榜同步失败，可稍后重试",
      "submitRejected": "成绩未通过校验，未计入排行榜"
    },
    "shareTitle": "我在《打鸭子》{mode} 模式拿了 {score} 分，来比比！",
    "ageTip": "适龄提示：适合 8 周岁及以上玩家",
    "privacyTip": "打开排行榜时才会申请好友互动授权",
    "error": {
      "config": "配置表校验失败",
      "boot": "启动失败"
    }
  },
  "rank": {
    "schemaVersion": 1,
    "storageKey": "score",
    "cloudFunction": "rank",
    "cloudEnv": "",
    "pageSize": 20,
    "scope": "scope.WxFriendInteraction",
    "avatarSize": 26,
    "mockStorageKey": "sd_mock_rank"
  },
  "audio": {
    "schemaVersion": 1,
    "sfx": {
      "shot": {
        "wave": "noise",
        "dur": 0.12,
        "vol": 0.5
      },
      "hit": {
        "wave": "square",
        "notes": [
          880,
          660
        ],
        "noteDur": 0.05,
        "vol": 0.35
      },
      "escape": {
        "wave": "triangle",
        "notes": [
          300,
          240,
          180
        ],
        "noteDur": 0.08,
        "vol": 0.3
      },
      "bark": {
        "wave": "bark",
        "start": [
          640,
          580
        ],
        "peak": [
          760,
          700
        ],
        "end": [
          340,
          300
        ],
        "dur": 0.3,
        "gap": 0.38,
        "attack": 0.015,
        "hold": 0.55,
        "slide": 0.5,
        "vol": 0.45
      },
      "laugh": {
        "wave": "square",
        "notes": [
          400,
          320,
          400,
          320
        ],
        "noteDur": 0.09,
        "vol": 0.28
      },
      "ui": {
        "wave": "square",
        "notes": [
          660
        ],
        "noteDur": 0.04,
        "vol": 0.22
      },
      "round": {
        "wave": "square",
        "notes": [
          523,
          659,
          784
        ],
        "noteDur": 0.09,
        "vol": 0.32
      },
      "perfect": {
        "wave": "square",
        "notes": [
          523,
          659,
          784,
          1047,
          1319
        ],
        "noteDur": 0.09,
        "vol": 0.36
      },
      "over": {
        "wave": "triangle",
        "notes": [
          392,
          330,
          262,
          196
        ],
        "noteDur": 0.16,
        "vol": 0.4
      }
    },
    "bgm": {
      "wave": "square",
      "root": 262,
      "stepSec": 0.19,
      "vol": 0.2,
      "pattern": [
        0,
        4,
        7,
        4,
        0,
        4,
        7,
        9,
        7,
        4,
        0,
        4,
        7,
        null,
        7,
        null,
        5,
        9,
        12,
        9,
        5,
        9,
        12,
        14,
        12,
        9,
        5,
        9,
        12,
        null,
        12,
        null,
        0,
        4,
        7,
        12,
        11,
        9,
        7,
        4,
        5,
        7,
        9,
        7,
        5,
        4,
        2,
        0,
        0,
        4,
        7,
        4,
        9,
        7,
        4,
        2,
        0,
        null,
        0,
        null,
        0,
        null,
        null,
        null
      ]
    }
  }
};

};
__mods["game/src/config/validator.js"] = function(module, exports, require){
'use strict';

/**
 * 配置表校验：构建期（tools/build.js）与运行期（启动加载）共用同一份规则。
 * 校验失败在 dev 直接抛错，避免带着坏数值上线。
 *
 * 规则：
 * - 必填字段、字段类型（整数/数值/布尔/字符串）；
 * - 区间连续且不重叠，必须覆盖 1..maxRounds；
 * - 引用完整性：mode → target、target.spawn → target.rows、score.duck → 鸭子 scoreKey；
 * - 速度档数组长度必须等于 round 表中出现的 speedLevel 数量。
 */

function isInt(v) {
  return typeof v === 'number' && v === Math.floor(v);
}

function isNum(v) {
  return typeof v === 'number' && isFinite(v);
}

function uniqueIds(rows, label, errs) {
  var seen = {};
  rows.forEach(function (r) {
    if (!r || !r.id) {
      errs.push(label + ': 存在缺少 id 的行');
    } else if (seen[r.id]) {
      errs.push(label + ': id 重复 -> ' + r.id);
    } else {
      seen[r.id] = true;
    }
  });
}

function checkRanges(rows, label, maxRound, errs) {
  var sorted = rows.slice().sort(function (a, b) {
    return a.roundFrom - b.roundFrom;
  });
  var expect = 1;
  sorted.forEach(function (r) {
    if (!isInt(r.roundFrom) || !isInt(r.roundTo)) {
      errs.push(label + '.' + r.id + ': roundFrom/roundTo 必须为整数');
      return;
    }
    if (r.roundFrom > r.roundTo) {
      errs.push(label + '.' + r.id + ': roundFrom > roundTo');
    }
    if (r.roundFrom !== expect) {
      errs.push(label + '.' + r.id + ': 区间应从 ' + expect + ' 开始（当前 ' + r.roundFrom + '），要求连续且不重叠');
    }
    expect = r.roundTo + 1;
  });
  if (expect !== maxRound + 1) {
    errs.push(label + ': 区间必须覆盖到第 ' + maxRound + ' 轮（当前最后结束于 ' + (expect - 1) + '）');
  }
}

function validateTables(t) {
  var errs = [];
  if (!t || !t.global) return ['缺少 global 表'];
  var g = t.global;
  if (!g.core || !isInt(g.core.w) || !isInt(g.core.h) || g.core.w <= 0 || g.core.h <= 0) {
    errs.push('global.core 尺寸非法');
  }
  if (!g.session || !isInt(g.session.maxRounds) || g.session.maxRounds < 1) {
    errs.push('global.session.maxRounds 非法');
    return errs;
  }
  var maxRound = g.session.maxRounds;
  var perRound = g.session.targetsPerRound;
  if (!isInt(perRound) || perRound < 1) {
    errs.push('global.session.targetsPerRound 非法');
    return errs;
  }
  if (!g.field || !isNum(g.field.grassTopY) || !isNum(g.field.horizonY) || !isNum(g.field.skyTop)) {
    errs.push('global.field 缺少 skyTop/horizonY/grassTopY');
  }
  if (!g.loop || !isNum(g.loop.stepHz) || !isNum(g.loop.maxDeltaMs)) {
    errs.push('global.loop 缺少 stepHz/maxDeltaMs');
  }
  if (!g.storage || !g.storage.best || !g.storage.mute) {
    errs.push('global.storage 缺少 best/mute 键名');
  }

  // ---- round ----
  if (!t.round || !Array.isArray(t.round.rows)) {
    errs.push('缺少 round.rows');
    return errs;
  }
  uniqueIds(t.round.rows, 'round', errs);
  checkRanges(t.round.rows, 'round', maxRound, errs);
  var levels = {};
  t.round.rows.forEach(function (r) {
    if (!isInt(r.passLine) || r.passLine < 1 || r.passLine > perRound) {
      errs.push('round.' + r.id + ': passLine 必须在 1..' + perRound + ' 之间');
    }
    if (!isInt(r.speedLevel) || r.speedLevel < 1) {
      errs.push('round.' + r.id + ': speedLevel 必须为正整数');
    } else {
      levels[r.speedLevel] = true;
    }
  });
  var levelCount = Object.keys(levels).length;

  // ---- target ----
  if (!t.target || !Array.isArray(t.target.rows) || !Array.isArray(t.target.dirs)) {
    errs.push('缺少 target.rows / target.dirs');
    return errs;
  }
  uniqueIds(t.target.rows, 'target', errs);
  uniqueIds(t.target.dirs, 'target.dirs', errs);
  var dirIds = {};
  t.target.dirs.forEach(function (d) {
    if (!isNum(d.dx) || !isNum(d.dy)) errs.push('target.dirs.' + d.id + ': dx/dy 必须为数值');
    dirIds[d.id] = true;
  });
  var rowsById = {};
  var duckKeys = [];
  t.target.rows.forEach(function (r) {
    rowsById[r.id] = r;
    if (!r.hitBox || !(r.hitBox.w > 0) || !(r.hitBox.h > 0)) {
      errs.push('target.' + r.id + ': hitBox.w/h 必须为正数');
    }
    if (!isNum(r.hitPad) || r.hitPad < 0) errs.push('target.' + r.id + ': hitPad 必须为非负数值');
    if (!isInt(r.hitFreezeFrames) || r.hitFreezeFrames < 0) {
      errs.push('target.' + r.id + ': hitFreezeFrames 必须为非负整数');
    }
    if (!r.colors || !r.colors.body) errs.push('target.' + r.id + ': colors.body 缺失');
    if (r.kind === 'duck') {
      duckKeys.push(r.scoreKey);
      ['speed', 'turnInterval', 'maxTurns', 'escapeFrames'].forEach(function (k) {
        if (!Array.isArray(r[k]) || r[k].length !== levelCount) {
          errs.push('target.' + r.id + ': ' + k + ' 长度必须等于速度档数 ' + levelCount);
        } else {
          r[k].forEach(function (v) {
            if (!isNum(v) || v <= 0) errs.push('target.' + r.id + ': ' + k + ' 含非正数值');
          });
        }
      });
      if (!isNum(r.escapeSpeedMul) || r.escapeSpeedMul <= 0) {
        errs.push('target.' + r.id + ': escapeSpeedMul 必须为正数');
      }
      if (!isNum(r.fallSpeed) || r.fallSpeed <= 0) {
        errs.push('target.' + r.id + ': fallSpeed 必须为正数');
      }
      if (typeof r.fallsOnHit !== 'boolean') errs.push('target.' + r.id + ': fallsOnHit 必须为布尔');
      if (!r.colors.wing || !r.colors.beak) errs.push('target.' + r.id + ': colors 缺少 wing/beak');
    } else if (r.kind === 'clay') {
      if (!Array.isArray(r.lifeFrames) || r.lifeFrames.length !== levelCount) {
        errs.push('target.' + r.id + ': lifeFrames 长度必须等于速度档数 ' + levelCount);
      }
      if (!(r.minScale > 0 && r.minScale < 1)) errs.push('target.' + r.id + ': minScale 必须在 (0,1)');
    } else {
      errs.push('target.' + r.id + ': kind 必须是 duck 或 clay');
    }
  });
  var spawn = t.target.spawn || {};
  if (!Array.isArray(spawn.duckTypeIds) || !spawn.duckTypeIds.length) {
    errs.push('target.spawn.duckTypeIds 缺失');
  } else {
    spawn.duckTypeIds.forEach(function (id) {
      if (!rowsById[id] || rowsById[id].kind !== 'duck') {
        errs.push('target.spawn.duckTypeIds 引用了不存在的鸭子 -> ' + id);
      }
    });
  }
  if (!rowsById[spawn.clayTypeId] || rowsById[spawn.clayTypeId].kind !== 'clay') {
    errs.push('target.spawn.clayTypeId 引用了不存在的泥鸽 -> ' + spawn.clayTypeId);
  }
  ['spawnDirIds', 'escapeDirIds'].forEach(function (k) {
    var list = g.field && g.field[k];
    if (!Array.isArray(list) || !list.length) {
      errs.push('global.field.' + k + ' 缺失');
    } else {
      list.forEach(function (id) {
        if (!dirIds[id]) errs.push('global.field.' + k + ' 引用了不存在的方向 -> ' + id);
      });
    }
  });

  // ---- score ----
  if (!t.score) {
    errs.push('缺少 score 表');
  } else {
    ['duck', 'clay', 'perfect'].forEach(function (k) {
      if (!Array.isArray(t.score[k])) {
        errs.push('缺少 score.' + k);
        return;
      }
      uniqueIds(t.score[k], 'score.' + k, errs);
      checkRanges(t.score[k], 'score.' + k, maxRound, errs);
    });
    (t.score.duck || []).forEach(function (r) {
      duckKeys.forEach(function (key) {
        if (!r.points || !isInt(r.points[key]) || r.points[key] <= 0) {
          errs.push('score.duck.' + r.id + ': 缺少正整数分值 -> ' + key);
        }
      });
    });
    (t.score.clay || []).forEach(function (r) {
      if (!isInt(r.clayPoints) || r.clayPoints <= 0) errs.push('score.clay.' + r.id + ': clayPoints 必须为正整数');
    });
    (t.score.perfect || []).forEach(function (r) {
      if (!isInt(r.bonus) || r.bonus < 0) errs.push('score.perfect.' + r.id + ': bonus 必须为非负整数');
    });
  }

  // ---- mode ----
  if (!t.mode || !Array.isArray(t.mode.rows) || !t.mode.rows.length) {
    errs.push('缺少 mode.rows');
  } else {
    uniqueIds(t.mode.rows, 'mode', errs);
    t.mode.rows.forEach(function (m) {
      if (!isInt(m.targetsPerGroup) || m.targetsPerGroup < 1) errs.push('mode.' + m.id + ': targetsPerGroup 非法');
      if (!isInt(m.groupsPerRound) || m.groupsPerRound < 1) errs.push('mode.' + m.id + ': groupsPerRound 非法');
      if (isInt(m.targetsPerGroup) && isInt(m.groupsPerRound) && m.targetsPerGroup * m.groupsPerRound !== perRound) {
        errs.push('mode.' + m.id + ': 每轮目标数必须等于 ' + perRound);
      }
      if (!isInt(m.shotsPerGroup) || m.shotsPerGroup < 1) errs.push('mode.' + m.id + ': shotsPerGroup 非法');
      if (m.targetKind !== 'duck' && m.targetKind !== 'clay') errs.push('mode.' + m.id + ': targetKind 必须是 duck/clay');
      if (typeof m.hasDog !== 'boolean') {
        errs.push('mode.' + m.id + ': hasDog 必须为布尔');
      }
      if (!t.text || !t.text.modeName || !t.text.modeName[m.id]) errs.push('text.modeName 缺少模式 -> ' + m.id);
    });
  }

  // ---- ui / text / rank / audio ----
  if (!t.ui || !t.ui.colors || !t.ui.anim || !t.ui.hud || !t.ui.layout || !t.ui.banner || !t.ui.font) {
    errs.push('ui 表缺少 colors/anim/hud/layout/banner/font');
  }
  if (!t.ui || !t.ui.escape) {
    errs.push('ui 表缺少 escape（鸭子逃走提示参数）');
  } else {
    var esc = t.ui.escape;
    ['tipFrames', 'tipFadeFrames', 'tipFontPx', 'tipPadX', 'tipPadY', 'tipOffsetY', 'featherCount'].forEach(function (k) {
      if (!isInt(esc[k]) || esc[k] < 1) errs.push('ui.escape.' + k + ' 必须为正整数');
    });
    if (!isInt(esc.featherFrames) || esc.featherFrames < 1) errs.push('ui.escape.featherFrames 必须为正整数');
    if (!isNum(esc.featherFall) || esc.featherFall <= 0) errs.push('ui.escape.featherFall 必须为正数');
    if (!isNum(esc.featherSpread) || esc.featherSpread < 0) errs.push('ui.escape.featherSpread 必须为非负数');
    if (esc.tipFadeFrames > esc.tipFrames) errs.push('ui.escape.tipFadeFrames 不能大于 tipFrames');
  }
  if (!t.text || typeof t.text.title !== 'string' || !t.text.btn || !t.text.rank) {
    errs.push('text 表缺少 title/btn/rank');
  }
  if (!t.text || !Array.isArray(t.text.escapeTips) || !t.text.escapeTips.length) {
    errs.push('text 表缺少 escapeTips（鸭子逃走提示文案）');
  } else if (!t.text.escapeTips.every(function (s) { return typeof s === 'string' && s.length > 0; })) {
    errs.push('text.escapeTips 必须全为非空字符串');
  }
  if (!t.rank || !t.rank.storageKey || !t.rank.cloudFunction || !isInt(t.rank.pageSize)) {
    errs.push('rank 表缺少 storageKey/cloudFunction/pageSize');
  }
  if (!t.audio || !t.audio.sfx || !t.audio.bgm || !Array.isArray(t.audio.bgm.pattern)) {
    errs.push('audio 表缺少 sfx/bgm.pattern');
  }

  return errs;
}

module.exports = { validateTables: validateTables };

};
__mods["game/src/layout/viewport.js"] = function(module, exports, require){
'use strict';

/**
 * 横屏布局系统：4:3 核心玩法区（256×240 逻辑像素）+ 四周延展区。
 *
 * 关键设计（详见 docs/实现方案.md 第 5 章）：
 * - 核心区按「设备像素整数倍」缩放，像素风不发虚；核心区水平/垂直居中于安全区；
 * - 鸭子飞出核心区边界即判定逃走 —— 与原作"飞出屏幕即逃走"机制 1:1；
 * - 长屏多出来的空间用延展背景填充，不是黑边；
 * - 触摸坐标换算与渲染使用同一套参数，保证"点哪打哪"。
 *
 * 坐标系：
 * - CSS 像素：触摸事件与 UI 按钮使用；
 * - 设备像素：canvas 实际尺寸；
 * - 逻辑像素：核心区内的玩法坐标（256×240）。
 */
function createViewport(platform, tables) {
  var core = tables.global.core;
  var R = tables.global.render;
  var listeners = [];

  var vp = {
    cssW: 0,
    cssH: 0,
    dpr: 1,
    W: 0, // canvas 宽（设备像素）
    H: 0,
    s: 1, // 核心区缩放（设备像素 / 逻辑像素）
    coreX: 0, // 核心区左上角（设备像素）
    coreY: 0,
    logicalW: 0,
    logicalH: 0,
    ext: { left: 0, right: 0, top: 0, bottom: 0 }, // 延展区（逻辑像素）
    ui: { left: 0, right: 0, top: 0, bottom: 0 }, // UI 可用区（CSS 像素）
    safe: { left: 0, right: 0, top: 0, bottom: 0 }
  };

  function clampInset(v, max) {
    if (!(v > 0)) return 0;
    return v > max ? max : v;
  }

  /**
   * 归一化安全区。
   * 已知坑：横屏下部分机型（小米/一加等）返回的 safeArea 仍是竖屏正方向的值，
   * 因此先判断形状，异常时退化为统一内边距兜底，绝不把核心区挤到屏幕外。
   */
  function normalizeSafeArea(info, cssW, cssH) {
    var out = { left: 0, right: 0, top: 0, bottom: 0 };
    var sa = info.safeArea;
    if (!sa) return out;

    var l = sa.left || 0;
    var t = sa.top || 0;
    var r = cssW - (sa.right || cssW);
    var b = cssH - (sa.bottom || cssH);
    var looksPortrait = (sa.height || 0) > (sa.width || 0) && cssW > cssH;

    if (looksPortrait) {
      var m = Math.max(l, t, r, b);
      if (!(m > 0) || m > R.safeInsetFallback * 4) m = R.safeInsetFallback;
      out.left = out.right = out.top = out.bottom = m;
      return out;
    }
    out.left = clampInset(l, cssW / 4);
    out.right = clampInset(r, cssW / 4);
    out.top = clampInset(t, cssH / 4);
    out.bottom = clampInset(b, cssH / 4);
    return out;
  }

  vp.compute = function () {
    var info = platform.getWindowInfo();
    var cssW = info.windowWidth;
    var cssH = info.windowHeight;
    var dpr = Math.min(info.pixelRatio || 1, R.maxPixelRatio);
    var W = Math.max(1, Math.round(cssW * dpr));
    var H = Math.max(1, Math.round(cssH * dpr));

    var safe = normalizeSafeArea(info, cssW, cssH);
    var ui = {
      left: safe.left,
      right: cssW - safe.right,
      top: safe.top,
      bottom: cssH - safe.bottom
    };

    // 胶囊按钮避让：横屏下胶囊通常在右侧，向外扩 gap 后整体让出
    var cap = platform.getMenuButtonRect();
    if (cap && cap.left > cssW / 2) {
      ui.right = Math.min(ui.right, cap.left - R.capsuleGapPx);
    }
    if (ui.right - ui.left < 64) {
      ui.left = 0;
      ui.right = cssW;
    }
    if (ui.bottom - ui.top < 64) {
      ui.top = 0;
      ui.bottom = cssH;
    }

    var availW = (ui.right - ui.left) * dpr;
    var availH = (ui.bottom - ui.top) * dpr;
    var ratio = Math.min(availW / core.w, availH / core.h);
    var s = Math.floor(ratio);
    if (s < 1) s = ratio; // 极端小屏退化为非整数缩放（关闭平滑后仍可接受）

    vp.cssW = cssW;
    vp.cssH = cssH;
    vp.dpr = dpr;
    vp.W = W;
    vp.H = H;
    vp.s = s;
    vp.coreX = Math.round(((ui.left + ui.right) / 2) * dpr - (core.w * s) / 2);
    vp.coreY = Math.round(((ui.top + ui.bottom) / 2) * dpr - (core.h * s) / 2);
    vp.logicalW = W / s;
    vp.logicalH = H / s;
    vp.ext.left = vp.coreX / s;
    vp.ext.right = (W - vp.coreX - core.w * s) / s;
    vp.ext.top = vp.coreY / s;
    vp.ext.bottom = (H - vp.coreY - core.h * s) / s;
    vp.ui = ui;
    vp.safe = safe;

    for (var i = 0; i < listeners.length; i++) listeners[i](vp);
  };

  /** CSS 像素 → 核心区逻辑坐标 */
  vp.toCore = function (cssX, cssY) {
    return {
      x: (cssX * vp.dpr - vp.coreX) / vp.s,
      y: (cssY * vp.dpr - vp.coreY) / vp.s
    };
  };

  vp.inCore = function (x, y) {
    return x >= 0 && x <= core.w && y >= 0 && y <= core.h;
  };

  /** 核心区在 CSS 像素下的矩形（UI 需要判断按钮放延展区还是压在画面上） */
  vp.coreRectCss = function () {
    return {
      x: vp.coreX / vp.dpr,
      y: vp.coreY / vp.dpr,
      w: (core.w * vp.s) / vp.dpr,
      h: (core.h * vp.s) / vp.dpr
    };
  };

  vp.onChange = function (fn) {
    listeners.push(fn);
  };

  vp.compute();
  return vp;
}

module.exports = { createViewport: createViewport };

};
__mods["game/src/core/loop.js"] = function(module, exports, require){
'use strict';

/**
 * 固定步长主循环。
 * - 逻辑按 stepHz 固定推进（本作 60Hz），渲染每帧一次；
 * - delta 超过 maxDeltaMs 时钳制，避免切后台回来"追帧爆炸"；
 * - 单帧最多补 maxSteps 步，超出则丢弃积压。
 */
function createLoop(opts) {
  var stepMs = 1000 / opts.stepHz;
  var maxSteps = opts.maxStepsPerFrame || 8;
  var last = 0;
  var hasLast = false;
  var acc = 0;
  var running = false;
  var handle = 0;

  function frame(now) {
    if (!running) return;
    handle = opts.requestFrame(frame);

    // 用 hasLast 而不是 `if (!last)`：时间戳可能恰好为 0（首帧），
    // 否则会连续两帧都被当成"第一帧"而丢掉一帧时间差。
    var delta = 0;
    if (hasLast) {
      delta = now - last;
      if (delta < 0) delta = 0;
      if (delta > opts.maxDeltaMs) delta = opts.maxDeltaMs;
    }
    last = now;
    hasLast = true;

    acc += delta;
    var steps = 0;
    while (acc >= stepMs && steps < maxSteps) {
      opts.update();
      acc -= stepMs;
      steps++;
    }
    if (steps === maxSteps) acc = 0;
    opts.render();
  }

  return {
    start: function () {
      if (running) return;
      running = true;
      hasLast = false;
      acc = 0;
      handle = opts.requestFrame(frame);
    },
    stop: function () {
      running = false;
      opts.cancelFrame(handle);
    },
    /** 切后台回来时调用：丢弃时间差，避免一次补很多帧 */
    reset: function () {
      hasLast = false;
      acc = 0;
    }
  };
}

module.exports = { createLoop: createLoop };

};
__mods["game/src/save/store.js"] = function(module, exports, require){
'use strict';

/** 本地存档：各模式最高分 + 静音开关（键名来自配置表）。 */
function createSave(platform, tables) {
  var keys = tables.global.storage;

  function get(k) {
    try {
      return platform.getStorageSync(k);
    } catch (e) {
      return null;
    }
  }

  function set(k, v) {
    try {
      platform.setStorageSync(k, v);
    } catch (e) {
      /* 存档失败不影响主流程 */
    }
  }

  function bestMap() {
    var raw = get(keys.best);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  return {
    keys: keys,
    get: get,
    set: set,
    best: function (mode) {
      return bestMap()[mode] || 0;
    },
    /** 写入最高分；刷新了纪录返回 true */
    submitBest: function (mode, score) {
      var m = bestMap();
      if (score > (m[mode] || 0)) {
        m[mode] = score;
        set(keys.best, JSON.stringify(m));
        return true;
      }
      return false;
    }
  };
}

module.exports = { createSave: createSave };

};
__mods["game/src/audio/synth.js"] = function(module, exports, require){
'use strict';

/**
 * 8-bit 风格音频：全部实时合成（原创旋律与音效，不使用原作音乐/采样，也不需要音频文件）。
 * - 音效：WebAudio 振荡器 / 噪声，短促零延迟；
 * - BGM：按配置表的音符序列步进播放（原创旋律）；
 * - 首次触摸后解锁（iOS 自动播放限制）；切后台挂起、回前台恢复。
 * 音符与音量全部来自 config/audio.json，代码里没有具体数值。
 */
function createAudio(platform, tables, save) {
  var cfg = tables.audio;
  var vol = tables.global.audio;
  var ctx = null;
  var master = null;
  var muted = !!save.get(save.keys.mute);
  var unlocked = false;
  var bgmTimer = null;
  var bgmWasPlaying = false; // 挂起前 BGM 是否在播，回前台据此恢复
  var step = 0;

  function ensure() {
    if (ctx) return ctx;
    ctx = platform.createAudioContext();
    if (!ctx) return null;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  }

  function tone(wave, freq, when, dur, gain) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = wave === 'triangle' ? 'triangle' : wave === 'sine' ? 'sine' : 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(master);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  /**
   * 犬吠：两声"汪—汪"。
   *
   * 声学特征（缺一就会变成"咚"或"哔"）：
   * - 频率中频起音后先微微上扬到峰值，再维持一段，最后才下滑收尾；
   * - 终点不低于 300Hz——手机小喇叭对更低频响应很弱，滑太低就成闷响；
   * - 包络必须有持续段：快起音 → 保持 → 尾部衰减。
   *   起音后立刻衰减是打击式包络，听感是"咚"而不是叫声。
   */
  function bark(when, d, gain) {
    for (var i = 0; i < d.start.length; i++) {
      var t = when + i * d.gap;
      var attackAt = t + d.attack;
      var slideAt = t + d.dur * d.slide;
      var holdAt = t + d.dur * d.hold;
      var endAt = t + d.dur;
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sawtooth';
      // 起音 → 上扬（"汪"的开口）→ 维持 → 下滑收尾
      o.frequency.setValueAtTime(d.start[i], t);
      o.frequency.exponentialRampToValueAtTime(d.peak[i], attackAt);
      o.frequency.setValueAtTime(d.peak[i], slideAt);
      o.frequency.exponentialRampToValueAtTime(d.end[i], endAt);
      // 快起音 → 保持中频主体（"汪"的持续段）→ 尾部才衰减
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, attackAt);
      g.gain.setValueAtTime(gain, holdAt);
      g.gain.exponentialRampToValueAtTime(0.0001, endAt);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(endAt + 0.02);
    }
  }

  function noise(when, dur, gain) {
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(master);
    src.start(when);
  }

  function play(name) {
    if (muted) return;
    var d = cfg.sfx[name];
    if (!d) return;
    if (!ensure()) return;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    var t0 = ctx.currentTime + 0.01;
    if (d.wave === 'bark') {
      bark(t0, d, d.vol * vol.sfxVolume);
      return;
    }
    if (d.wave === 'noise') {
      noise(t0, d.dur, d.vol * vol.sfxVolume);
      return;
    }
    for (var i = 0; i < d.notes.length; i++) {
      tone(d.wave, d.notes[i], t0 + i * d.noteDur, d.noteDur * 1.6, d.vol * vol.sfxVolume);
    }
  }

  function bgmTick() {
    // 挂起期间 currentTime 冻结：若定时器仍在跑，每个音符都会被排到同一时刻，
    // 恢复瞬间会一起炸响。suspend() 已清定时器，这里是第二道保险。
    if (!ctx || muted || ctx.state === 'suspended') return;
    var b = cfg.bgm;
    var n = b.pattern[step % b.pattern.length];
    step++;
    if (n === null || n === undefined) return;
    tone(b.wave, b.root * Math.pow(2, n / 12), ctx.currentTime + 0.01, b.stepSec * 0.9, b.vol * vol.bgmVolume);
  }

  function startBgm() {
    if (bgmTimer) return;
    bgmTimer = platform.setInterval(bgmTick, cfg.bgm.stepSec * 1000);
  }

  function stopBgm() {
    if (bgmTimer) {
      platform.clearInterval(bgmTimer);
      bgmTimer = null;
    }
    bgmWasPlaying = false; // 显式停止后，回前台不再自动恢复
  }

  return {
    play: play,
    startBgm: startBgm,
    stopBgm: stopBgm,

    /** 首次触摸时调用：创建/恢复 AudioContext */
    unlock: function () {
      if (unlocked) return;
      unlocked = true;
      if (ensure() && ctx.state === 'suspended' && ctx.resume) ctx.resume();
    },

    isMuted: function () {
      return muted;
    },
    setMuted: function (m) {
      muted = !!m;
      save.set(save.keys.mute, muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 1;
    },

    /** 切后台：停掉 BGM 定时器，记住是否要恢复 */
    suspend: function () {
      if (bgmTimer) {
        platform.clearInterval(bgmTimer);
        bgmTimer = null;
        bgmWasPlaying = true;
      }
      if (ctx && ctx.suspend) ctx.suspend();
    },
    /** 回前台：恢复上下文；只有挂起前在播的 BGM 才自动恢复 */
    resume: function () {
      if (ctx && ctx.resume) ctx.resume();
      if (bgmWasPlaying && !bgmTimer) {
        bgmWasPlaying = false;
        startBgm();
      }
    }
  };
}

module.exports = { createAudio: createAudio };

};
__mods["game/src/render/font.js"] = function(module, exports, require){
'use strict';

/**
 * 原创 5×7 点阵字体（英文大写、数字、常用符号）。
 * 每个字形 7 行、每行 5 bit，高位在左，用 14 个十六进制字符表示。
 * 仅用于 HUD 与横幅等 ASCII 文本；中文用系统字体绘制（见 ui/widgets.js）。
 *
 * 性能：点阵字原本每帧逐像素 fillRect，HUD 一帧要发几百次绘制调用。
 * 注入离屏画布能力后，按「字符 × 字号 × 颜色」烘焙成小图，绘制时只发一次 drawImage。
 * 未注入时退回逐像素路径（测试替身 / 无离屏能力的平台仍可用）。
 */
var GLYPHS = {
  '0': '0E11131519110E',
  '1': '040C040404040E',
  '2': '0E11010204081F',
  '3': '1E01010E01011E',
  '4': '02060A121F0202',
  '5': '1F101E0101110E',
  '6': '0608101E11110E',
  '7': '1F010204080808',
  '8': '0E11110E11110E',
  '9': '0E11110F01020C',
  A: '0E11111F111111',
  B: '1E11111E11111E',
  C: '0E11101010110E',
  D: '1E11111111111E',
  E: '1F10101E10101F',
  F: '1F10101E101010',
  G: '0E11101711110F',
  H: '1111111F111111',
  I: '0E04040404040E',
  J: '0702020202120C',
  K: '11121418141211',
  L: '1010101010101F',
  M: '111B1515111111',
  N: '11191513111111',
  O: '0E11111111110E',
  P: '1E11111E101010',
  Q: '0E11111115120D',
  R: '1E11111E141211',
  S: '0F10100E01011E',
  T: '1F040404040404',
  U: '1111111111110E',
  V: '11111111110A04',
  W: '11111115151B11',
  X: '11110A040A1111',
  Y: '11110A04040404',
  Z: '1F01020408101F',
  ' ': '00000000000000',
  '!': '04040404040004',
  '.': '00000000000C0C',
  ':': '000C0C000C0C00',
  '-': '0000001F000000',
  '/': '01010204081010',
  '+': '0004041F040400',
  '?': '0E110102040004',
  '%': '18190204081303',
  '*': '00150E1F0E1500',
  '=': '00001F001F0000'
};

var CHAR_W = 6; // 5 列 + 1 列间隔
var CHAR_H = 7;
var cache = {};
var bakeCache = {};
var canvasFactory = null;

/** 注入离屏画布能力（由组合根传入 platform.createOffscreenCanvas） */
function setCanvasFactory(fn) {
  if (canvasFactory === fn) return;
  canvasFactory = typeof fn === 'function' ? fn : null;
  bakeCache = {}; // 平台切换后旧画布不可复用
}

function glyph(ch) {
  var g = GLYPHS[ch];
  if (!g) g = GLYPHS['?'];
  if (!cache[ch]) {
    var rows = [];
    for (var i = 0; i < CHAR_H; i++) rows.push(parseInt(g.substr(i * 2, 2), 16));
    cache[ch] = rows;
  }
  return cache[ch];
}

function measure(text, scale) {
  scale = scale || 1;
  var n = String(text).length;
  return n ? n * CHAR_W * scale - scale : 0;
}

/** 把单个字形烘焙成小图；同字符 / 字号 / 颜色只烘焙一次 */
function baked(ch, color, scale) {
  var key = ch + '|' + scale + '|' + color;
  var c = bakeCache[key];
  if (c) return c;
  c = canvasFactory(CHAR_W * scale, CHAR_H * scale);
  var bc = c.getContext('2d');
  bc.imageSmoothingEnabled = false;
  bc.fillStyle = color;
  var rows = glyph(ch);
  for (var r = 0; r < CHAR_H; r++) {
    var bits = rows[r];
    if (!bits) continue;
    for (var col = 0; col < 5; col++) {
      if (bits & (16 >> col)) bc.fillRect(col * scale, r * scale, scale, scale);
    }
  }
  bakeCache[key] = c;
  return c;
}

function draw(ctx, text, x, y, color, scale) {
  scale = scale || 1;
  var s = String(text).toUpperCase();
  var i;
  if (canvasFactory) {
    for (i = 0; i < s.length; i++) {
      ctx.drawImage(baked(s.charAt(i), color, scale), x + i * CHAR_W * scale, y);
    }
    return;
  }
  // 无离屏画布时逐像素绘制，行为与烘焙路径一致
  ctx.fillStyle = color;
  for (i = 0; i < s.length; i++) {
    var rows = glyph(s.charAt(i));
    var bx = x + i * CHAR_W * scale;
    for (var r = 0; r < CHAR_H; r++) {
      var bits = rows[r];
      if (!bits) continue;
      for (var c = 0; c < 5; c++) {
        if (bits & (16 >> c)) ctx.fillRect(bx + c * scale, y + r * scale, scale, scale);
      }
    }
  }
}

function drawCentered(ctx, text, cx, y, color, scale) {
  draw(ctx, text, Math.round(cx - measure(text, scale) / 2), y, color, scale);
}

module.exports = {
  draw: draw,
  drawCentered: drawCentered,
  measure: measure,
  setCanvasFactory: setCanvasFactory,
  CHAR_W: CHAR_W,
  CHAR_H: CHAR_H
};

};
__mods["game/src/render/sprites.js"] = function(module, exports, require){
'use strict';

var shapes = require('./shapes.js');

/**
 * 原创像素素材（全部由代码生成，不使用任何原作 ROM 素材或第三方资源包）。
 * - 鸭子：按方向向量程序化绘制 → 8 方向 × 3 帧扇翅 × 3 种配色 × 命中闪白
 * - 泥鸽：按缩放实时绘制（远去变小）
 * - 猎狗：原创造型（行走嗅探 / 跳入草丛 / 叼鸭摇尾 / 仰头嘲笑），不复刻原作形象
 *
 * 精灵先烘焙到离屏 canvas（1 逻辑像素 = 1 像素），绘制时按整数倍放大，保持颗粒感。
 */
function createSprites(platform, tables) {
  var C = tables.ui.colors;
  var rowsById = {};
  tables.target.rows.forEach(function (r) {
    rowsById[r.id] = r;
  });
  var dirById = {};
  tables.target.dirs.forEach(function (d) {
    dirById[d.id] = d;
  });

  var DUCK_SIZE = 24;
  var DUCK_OX = 12;
  var DUCK_OY = 12;
  var DOG_W = 36;
  var DOG_H = 26;
  var DOG_OX = 18;
  var DOG_OY = 24;

  function bake(w, h, fn) {
    var c = platform.createOffscreenCanvas(w, h);
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    fn(ctx);
    return c;
  }

  function drawDuck(ctx, dir, frame, col, flash) {
    var white = '#ffffff';
    var body = flash ? white : col.body;
    var wing = flash ? white : col.wing;
    var beak = flash ? white : col.beak;
    var eye = flash ? white : col.eye;
    var sx = dir.dx > 0.3 ? 1 : dir.dx < -0.3 ? -1 : 0;
    var sy = dir.dy > 0.3 ? 1 : dir.dy < -0.3 ? -1 : 0;
    var wy = frame === 0 ? -1 : frame === 1 ? 0 : 1; // 翅膀上/中/下

    if (sx !== 0 && sy === 0) {
      // 水平飞行
      shapes.ellipse(ctx, 0, 0, 5, 3, body);
      shapes.ellipse(ctx, sx * 5, -3, 2.4, 2.2, body);
      shapes.rect(ctx, sx > 0 ? 7 : -9, -3, 2, 1, beak);
      shapes.rect(ctx, sx > 0 ? 5 : -6, -4, 1, 1, eye);
      shapes.rect(ctx, sx > 0 ? -7 : 5, -1, 2, 2, body);
      shapes.ellipse(ctx, -sx, -1 + wy * 3, 3, 2, wing);
    } else if (sx === 0) {
      // 垂直飞行（背向 / 腹向）
      shapes.ellipse(ctx, 0, 0, 3, 5, body);
      shapes.ellipse(ctx, 0, sy * 5, 2.2, 2.4, body);
      shapes.rect(ctx, 0, sy < 0 ? -8 : 7, 1, 2, beak);
      shapes.rect(ctx, 1, sy * 5 - 1, 1, 1, eye);
      shapes.ellipse(ctx, -4, wy * 2, 3, 1.8, wing);
      shapes.ellipse(ctx, 4, wy * 2, 3, 1.8, wing);
    } else {
      // 斜向飞行
      shapes.ellipse(ctx, 0, 0, 4.5, 3.4, body);
      shapes.ellipse(ctx, sx * 4, sy * 4, 2.3, 2.2, body);
      shapes.rect(ctx, sx * 6 + (sx > 0 ? 0 : -1), sy * 6 + (sy > 0 ? 0 : -1), 2, 2, beak);
      shapes.rect(ctx, sx * 4, sy * 4 - 1, 1, 1, eye);
      shapes.ellipse(ctx, -sx, -sy + wy * 3, 3, 2, wing);
    }
  }

  function drawDog(ctx, pose, duckCol) {
    var body = C.dogBody;
    var dark = C.dogDark;
    var light = C.dogLight;
    var nose = C.dogNose;
    var bob = pose === 'walk2' || pose === 'laugh2' || pose === 'hold2' ? 1 : 0;

    if (pose === 'walk1' || pose === 'walk2') {
      shapes.ellipse(ctx, 0, -8 + bob, 8, 4.2, body);
      shapes.rect(ctx, -6, -4, 2, 4 - bob, dark);
      shapes.rect(ctx, -3, -4, 2, 3 + bob, dark);
      shapes.rect(ctx, 3, -4, 2, 3 + bob, dark);
      shapes.rect(ctx, 6, -4, 2, 4 - bob, dark);
      shapes.ellipse(ctx, 8, -9 + bob, 3.4, 3, body);
      shapes.ellipse(ctx, 6, -10 + bob, 1.6, 2.6, dark);
      shapes.rect(ctx, 11, -8 + bob, 2, 2, light);
      shapes.rect(ctx, 13, -8 + bob, 1, 1, nose);
      shapes.rect(ctx, 9, -10 + bob, 1, 1, nose);
      shapes.rect(ctx, -10, -12 + bob, 2, 4, dark);
    } else if (pose === 'jump') {
      shapes.ellipse(ctx, 0, -9, 7.5, 4, body);
      shapes.rect(ctx, 5, -13, 2, 5, dark);
      shapes.rect(ctx, 7, -14, 2, 5, dark);
      shapes.rect(ctx, -7, -5, 2, 4, dark);
      shapes.rect(ctx, -5, -4, 2, 4, dark);
      shapes.ellipse(ctx, 8, -14, 3.2, 3, body);
      shapes.ellipse(ctx, 6, -15, 1.5, 2.4, dark);
      shapes.rect(ctx, 11, -14, 2, 2, light);
      shapes.rect(ctx, 13, -14, 1, 1, nose);
      shapes.rect(ctx, 9, -15, 1, 1, nose);
      shapes.rect(ctx, -10, -13, 2, 3, dark);
    } else if (pose === 'hold1' || pose === 'hold2') {
      var wag = pose === 'hold1' ? -1 : 1;
      shapes.ellipse(ctx, 0, -7, 7, 5, body);
      shapes.ellipse(ctx, 6, -15, 3.6, 3.4, body);
      shapes.ellipse(ctx, 4, -15, 1.6, 2.8, dark);
      shapes.rect(ctx, 9, -15, 3, 2, light);
      shapes.rect(ctx, 12, -15, 1, 1, nose);
      shapes.rect(ctx, 7, -16, 1, 1, nose);
      shapes.rect(ctx, -8, -12 + wag, 2, 4, dark);
      shapes.rect(ctx, -4, -2, 2, 2, dark);
      shapes.rect(ctx, 3, -2, 2, 2, dark);
      if (duckCol) {
        shapes.ellipse(ctx, 12, -13, 3.5, 2.4, duckCol.body);
        shapes.ellipse(ctx, 15, -15, 1.8, 1.6, duckCol.body);
        shapes.rect(ctx, 17, -15, 2, 1, duckCol.beak);
        shapes.ellipse(ctx, 11, -12, 2, 1.4, duckCol.wing);
      }
    } else {
      // laugh1 / laugh2：仰头嘲笑
      shapes.ellipse(ctx, 0, -7 - bob, 7, 5, body);
      shapes.ellipse(ctx, 5, -16 - bob, 3.6, 3.4, body);
      shapes.ellipse(ctx, 3, -16 - bob, 1.6, 2.8, dark);
      shapes.rect(ctx, 7, -17 - bob, 3, 1, nose);
      shapes.rect(ctx, 8, -14 - bob, 3, 2 + bob, dark);
      shapes.rect(ctx, -8, -11, 2, 4, dark);
      shapes.rect(ctx, -4, -2, 2, 2, dark);
      shapes.rect(ctx, 3, -2, 2, 2, dark);
    }
  }

  var duckCache = {};
  var dogCache = {};

  return {
    /** 取鸭子精灵；typeId 决定配色，dirId 决定朝向，frame 为扇翅帧 */
    duck: function (typeId, dirId, frame, flash) {
      var key = typeId + '|' + dirId + '|' + frame + '|' + (flash ? 1 : 0);
      if (duckCache[key]) return duckCache[key];
      var row = rowsById[typeId];
      var dir = dirById[dirId] || dirById.E;
      var sprite = {
        canvas: bake(DUCK_SIZE, DUCK_SIZE, function (ctx) {
          ctx.translate(DUCK_OX, DUCK_OY);
          drawDuck(ctx, dir, frame, row.colors, flash);
        }),
        ox: DUCK_OX,
        oy: DUCK_OY
      };
      duckCache[key] = sprite;
      return sprite;
    },

    /** 泥鸽按缩放实时绘制（最多 2 个，开销可忽略） */
    drawClay: function (ctx, x, y, scale, col, flash) {
      var rx = 9 * scale;
      var ry = 3.5 * scale;
      shapes.ellipse(ctx, x, y, rx, ry, flash ? '#ffffff' : col.body);
      shapes.ellipse(ctx, x, y - ry * 0.4, rx * 0.7, ry * 0.4, flash ? '#ffffff' : col.wing);
    },

    /** 取猎狗精灵；duckTypeId 为叼着的鸭子配色（可为空） */
    dog: function (pose, duckTypeId) {
      var key = pose + '|' + (duckTypeId || '');
      if (dogCache[key]) return dogCache[key];
      var duckCol = duckTypeId && rowsById[duckTypeId] ? rowsById[duckTypeId].colors : null;
      var sprite = {
        canvas: bake(DOG_W, DOG_H, function (ctx) {
          ctx.translate(DOG_OX, DOG_OY);
          drawDog(ctx, pose, duckCol);
        }),
        ox: DOG_OX,
        oy: DOG_OY
      };
      dogCache[key] = sprite;
      return sprite;
    },

    /** 以 (x, y) 为锚点绘制精灵（锚点 = 精灵原点） */
    blit: function (ctx, sprite, x, y) {
      ctx.drawImage(sprite.canvas, Math.round(x - sprite.ox), Math.round(y - sprite.oy));
    }
  };
}

module.exports = { createSprites: createSprites };

};
__mods["game/src/render/shapes.js"] = function(module, exports, require){
'use strict';

/** 像素绘制基础形状：全部按 1 逻辑像素 = 1 格绘制，保证复古颗粒感。 */
function ellipse(ctx, cx, cy, rx, ry, color) {
  if (rx <= 0 || ry <= 0) return;
  ctx.fillStyle = color;
  var x0 = Math.floor(cx - rx);
  var x1 = Math.ceil(cx + rx);
  var y0 = Math.floor(cy - ry);
  var y1 = Math.ceil(cy + ry);
  for (var y = y0; y <= y1; y++) {
    for (var x = x0; x <= x1; x++) {
      var dx = (x - cx) / rx;
      var dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) ctx.fillRect(x, y, 1, 1);
    }
  }
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

module.exports = { ellipse: ellipse, rect: rect };

};
__mods["game/src/render/background.js"] = function(module, exports, require){
'use strict';

var shapes = require('./shapes.js');

/**
 * 背景：天空色带 / 云 / 远山 / 树 / 草丛 / 地面。
 * 预渲染到离屏 canvas（每帧只 drawImage 一次），并向左右延展铺满长屏，
 * 因此长屏两侧看到的是"更宽的风景"而不是黑边。
 *
 * 分两层：
 * - back：天空到草丛（鸭子、猎狗画在它之上）
 * - front：前景草丛与地面（盖住猎狗下半身、落地的鸭子）
 */
function createBackground(platform, tables) {
  var C = tables.ui.colors;
  var core = tables.global.core;
  var field = tables.global.field;

  var state = { back: null, front: null, w: 0, h: core.h, ox: 0, vp: null };

  function tree(ctx, x, baseY) {
    shapes.rect(ctx, x - 2, baseY - 26, 5, 26, C.treeTrunk);
    shapes.ellipse(ctx, x, baseY - 34, 14, 12, C.treeLeaf);
    shapes.ellipse(ctx, x - 8, baseY - 28, 9, 8, C.treeLeaf);
    shapes.ellipse(ctx, x + 9, baseY - 28, 9, 8, C.treeLeaf);
    shapes.ellipse(ctx, x - 3, baseY - 38, 7, 5, C.treeLeafLight);
  }

  function build(vp) {
    var w = Math.ceil(vp.logicalW) + 2;
    var h = core.h;
    var ox = Math.round(vp.ext.left); // 核心区 x=0 在画布上的位置

    var back = platform.createOffscreenCanvas(w, h);
    var front = platform.createOffscreenCanvas(w, h);
    var b = back.getContext('2d');
    var f = front.getContext('2d');
    b.imageSmoothingEnabled = false;
    f.imageSmoothingEnabled = false;

    // 天空色带
    var bands = C.skyBands;
    var bh = field.horizonY / bands.length;
    for (var i = 0; i < bands.length; i++) {
      b.fillStyle = bands[i];
      b.fillRect(0, Math.floor(i * bh), w, Math.ceil(bh) + 1);
    }

    // 云（以核心区为基准向两侧平铺）
    for (var k = -2; k * 96 < w + 96; k++) {
      var cx = ox + k * 96 + 30;
      var cy = 28 + ((((k * 37) % 30) + 30) % 30);
      shapes.ellipse(b, cx, cy, 14, 4, C.cloud);
      shapes.ellipse(b, cx + 8, cy - 3, 9, 4, C.cloud);
      shapes.ellipse(b, cx - 9, cy + 1, 8, 3, C.cloud);
    }

    // 远山
    for (var hk = -3; hk * 128 < w + 128; hk++) {
      var hx = ox + hk * 128;
      shapes.ellipse(b, hx + 40, field.horizonY + 8, 62, 30, C.hillFar);
      shapes.ellipse(b, hx + 110, field.horizonY + 10, 46, 22, C.hill);
    }

    // 远处草地
    b.fillStyle = C.grassBack;
    b.fillRect(0, field.horizonY, w, field.grassTopY - field.horizonY);
    for (var gx = 0; gx < w; gx += 3) {
      var gh = 2 + ((gx * 13 + 5) % 5);
      b.fillStyle = C.grassFront;
      b.fillRect(gx, field.grassTopY - gh, 2, gh);
    }

    // 树：核心区左侧一棵，延展区按 256 逻辑像素重复
    for (var tk = -2; tk * 256 < w + 256; tk++) {
      tree(b, ox + tk * 256 + 34, field.grassTopY - 2);
    }

    // 前景草丛 + 地面
    f.fillStyle = C.grassFront;
    f.fillRect(0, field.grassTopY, w, 10);
    for (var fx = 0; fx < w; fx += 3) {
      var fh = 1 + ((fx * 7) % 3);
      f.fillStyle = C.grassDark;
      f.fillRect(fx, field.grassTopY - fh, 2, fh);
    }
    f.fillStyle = C.ground;
    f.fillRect(0, field.grassTopY + 10, w, h - field.grassTopY - 10);
    f.fillStyle = C.groundDark;
    for (var dy = field.grassTopY + 14; dy < h; dy += 6) {
      for (var dx = 0; dx < w; dx += 8) {
        f.fillRect(dx + ((dy / 6) % 2) * 4, dy, 4, 1);
      }
    }

    state.back = back;
    state.front = front;
    state.w = w;
    state.ox = ox;
    state.vp = vp;
  }

  function fillTop(ctx, color) {
    var vp = state.vp;
    if (!vp || vp.ext.top <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(-state.ox, -vp.ext.top - 1, state.w, vp.ext.top + 1);
  }

  function fillBottom(ctx, color) {
    var vp = state.vp;
    if (!vp || vp.ext.bottom <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(-state.ox, core.h, state.w, vp.ext.bottom + 1);
  }

  return {
    rebuild: build,

    /** 绘制背景层（ctx 已切到核心区逻辑坐标系） */
    drawBack: function (ctx) {
      if (!state.back) return;
      fillTop(ctx, C.skyBands[0]);
      fillBottom(ctx, C.ground);
      ctx.drawImage(state.back, -state.ox, 0);
    },

    /** 绘制前景层（草丛 + 地面）；顶部延展区已由背景层填充，这里只补底部 */
    drawFront: function (ctx) {
      if (!state.front) return;
      fillBottom(ctx, C.ground);
      ctx.drawImage(state.front, -state.ox, 0);
    }
  };
}

module.exports = { createBackground: createBackground };

};
__mods["game/src/render/hud.js"] = function(module, exports, require){
'use strict';

var font = require('./font.js');

/**
 * HUD：ROUND / SHOT（子弹）/ HIT（10 格 + 及格线）/ SCORE。
 * 信息项与原作一致（功能性信息），具体美术为原创排版。
 */
function createHud(tables) {
  var C = tables.ui.colors;
  var H = tables.ui.hud;
  var core = tables.global.core;

  function draw(ctx, st) {
    ctx.fillStyle = C.hudBg;
    ctx.fillRect(0, H.panelY, core.w, core.h - H.panelY);

    var y1 = H.panelY + 5;
    var y2 = H.panelY + 21;

    font.draw(ctx, 'ROUND', H.marginX, y1, C.hudLabel);
    font.draw(ctx, String(st.round), H.marginX + 32, y1, C.hudText);

    font.draw(ctx, 'SHOT', 78, y1, C.hudLabel);
    for (var i = 0; i < st.shotsPerGroup; i++) {
      ctx.fillStyle = i < st.shotsLeft ? C.bullet : C.bulletEmpty;
      ctx.fillRect(104 + i * (H.bulletSize + H.bulletGap), y1 + 1, H.bulletSize, H.bulletSize + 2);
    }

    font.draw(ctx, 'SCORE', 168, y1, C.hudLabel);
    var s = String(st.score);
    font.draw(ctx, s, core.w - H.marginX - font.measure(s), y1, C.hudText);

    font.draw(ctx, 'HIT', H.marginX, y2, C.hudLabel);
    var step = H.hitCellW + H.hitCellGap;
    for (var j = 0; j < st.targetsPerRound; j++) {
      ctx.fillStyle = j < st.hits ? C.hitMark : C.hitEmpty;
      ctx.fillRect(H.hitStartX + j * step, y2, H.hitCellW, H.hitCellH);
    }
    // 及格线：画在第 passLine 格之后
    ctx.fillStyle = C.hudPass;
    ctx.fillRect(Math.round(H.hitStartX + st.passLine * step - H.hitCellGap / 2), y2 - 2, 1, H.hitCellH + 4);

    font.draw(ctx, st.hits + '/' + st.targetsPerRound, H.hitStartX + st.targetsPerRound * step + 4, y2, C.hudText);
  }

  return { draw: draw };
}

module.exports = { createHud: createHud };

};
__mods["game/src/ui/widgets.js"] = function(module, exports, require){
'use strict';

/**
 * 极简 UI 组件：按钮 / 面板 / 文本。
 * 全部工作在 CSS 像素坐标系（ctx 已按 dpr 缩放），与触摸坐标一致。
 * 中文用系统字体绘制；按钮按下反馈 ≤150ms（只改位置与颜色，不改布局）。
 */
function createUI(tables) {
  var C = tables.ui.colors;
  var L = tables.ui.layout;
  var A = tables.ui.anim;
  var F = tables.ui.font;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function label(ctx, text, x, y, size, color, align, maxWidth) {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + Math.round(size) + 'px ' + F.family;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    if (maxWidth) ctx.fillText(text, x, y, maxWidth);
    else ctx.fillText(text, x, y);
  }

  function button(ctx, b, now) {
    var pressed = b.pressedUntil && now < b.pressedUntil;
    var off = pressed ? 2 : 0;
    roundRect(ctx, b.x, b.y + off, b.w, b.h, 8);
    ctx.fillStyle = b.disabled
      ? C.uiButtonDisabled
      : pressed
        ? C.uiButtonDown
        : b.primary
          ? C.uiButtonPrimary
          : C.uiButton;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = b.primary ? C.uiPanelBorder : C.uiButtonBorder;
    ctx.stroke();
    label(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2 + off, b.fontPx || F.cjkPx, C.uiButtonText, 'center');
  }

  function panel(ctx, x, y, w, h) {
    roundRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = C.uiPanel;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.uiPanelBorder;
    ctx.stroke();
  }

  function dim(ctx, w, h) {
    ctx.fillStyle = C.uiDim;
    ctx.fillRect(0, 0, w, h);
  }

  function hit(b, x, y) {
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  function press(b, now) {
    b.pressedUntil = now + A.buttonPressMs;
  }

  /** 按可用高度缩放字号（小屏/矮窗口下不挤压） */
  function fit(availH, base) {
    var k = availH / base;
    if (k > 1) k = 1;
    if (k < 0.7) k = 0.7;
    return k;
  }

  return {
    roundRect: roundRect,
    label: label,
    button: button,
    panel: panel,
    dim: dim,
    hit: hit,
    press: press,
    fit: fit,
    colors: C,
    layout: L,
    anim: A
  };
}

module.exports = { createUI: createUI };

};
__mods["game/src/scene/manager.js"] = function(module, exports, require){
'use strict';

/**
 * 场景管理：栈式结构（push / pop / replace），同一时刻只有栈顶场景接收输入与更新。
 * 切换时带一次短促淡入（只改透明度）。
 */
function createSceneManager(app) {
  var stack = [];
  var fadeMs = app.tables.ui.anim.sceneFadeMs;
  var fadeStart = 0;

  function top() {
    return stack[stack.length - 1] || null;
  }

  function apply(scene, params) {
    stack.push(scene);
    if (scene.enter) scene.enter(params);
    fadeStart = app.platform.now();
  }

  function removeTop() {
    var s = top();
    if (!s) return;
    if (s.exit) s.exit();
    stack.pop();
  }

  return {
    top: top,

    replace: function (scene, params) {
      removeTop();
      apply(scene, params);
    },

    push: function (scene, params) {
      apply(scene, params);
    },

    pop: function () {
      if (stack.length > 1) removeTop();
    },

    update: function () {
      var s = top();
      if (s && s.update) s.update();
    },

    draw: function (ctx) {
      var s = top();
      if (!s) return;
      s.draw(ctx);
      if (fadeMs > 0) {
        var k = 1 - (app.platform.now() - fadeStart) / fadeMs;
        if (k > 0) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = 'rgba(0,0,0,' + (k > 1 ? 1 : k).toFixed(3) + ')';
          ctx.fillRect(0, 0, app.vp.W, app.vp.H);
        }
      }
    },

    tap: function (pt) {
      var s = top();
      if (s && s.onTap) s.onTap(pt);
    },
    move: function (pt) {
      var s = top();
      if (s && s.onMove) s.onMove(pt);
    },
    end: function (pt) {
      var s = top();
      if (s && s.onEnd) s.onEnd(pt);
    },

    /** 视口变化后通知栈顶场景重排按钮 */
    notifyResize: function () {
      for (var i = 0; i < stack.length; i++) {
        if (stack[i].onResize) stack[i].onResize();
      }
    }
  };
}

module.exports = { createSceneManager: createSceneManager };

};
__mods["game/src/rank/index.js"] = function(module, exports, require){
'use strict';

/**
 * 排行榜数据层：
 * - 好友榜：微信走开放数据域（数据出不来，只能 postMessage + sharedCanvas）；
 *   网页预览走 mock 数据；
 * - 全服榜：云函数（微信）/ mock（网页预览）。
 * 业务层只调用这里的接口，不直接碰 wx.cloud / 开放数据域。
 */
function createRank(app, mockCloud) {
  var cfg = app.tables.rank;
  var platform = app.platform;

  function call(action, data) {
    if (platform.name === 'web') {
      if (!mockCloud) return Promise.reject(new Error('网页预览未配置 mock 云'));
      return mockCloud.call(action, data, app);
    }
    var payload = { action: action };
    for (var k in data) {
      if (Object.prototype.hasOwnProperty.call(data, k)) payload[k] = data[k];
    }
    return platform.callFunction(cfg.cloudFunction, payload);
  }

  return {
    /**
     * 好友榜数据源。
     * native = true：开放数据域绘制（主域只 drawImage / 转发滚动）。
     * native = false：主域直接绘制 load() 返回的行。
     */
    friendSource: function () {
      var od = platform.getOpenData();
      if (!od) {
        return {
          native: false,
          load: function () {
            return mockCloud ? mockCloud.friends(app) : Promise.resolve([]);
          }
        };
      }
      return {
        native: true,
        attach: function (rect, dpr, selfScore) {
          var c = od.getSharedCanvas();
          c.width = Math.max(1, Math.round(rect.w * dpr));
          c.height = Math.max(1, Math.round(rect.h * dpr));
          od.postMessage({
            cmd: 'show',
            width: c.width,
            height: c.height,
            dpr: dpr,
            key: cfg.storageKey,
            selfScore: selfScore || 0
          });
        },
        draw: function (ctx, rect) {
          ctx.drawImage(od.getSharedCanvas(), rect.x, rect.y, rect.w, rect.h);
        },
        scroll: function (dyCss) {
          od.postMessage({ cmd: 'scroll', dy: Math.round(dyCss) });
        },
        detach: function () {
          od.postMessage({ cmd: 'hide' });
        }
      };
    },

    /** 全服榜：返回 { list, total, myRank, myScore } */
    fetchGlobal: function (offset, limit) {
      return call('list', { offset: offset || 0, limit: limit || cfg.pageSize });
    },

    /** 提交成绩（云函数内重放校验后才落库） */
    submit: function (record) {
      return call('submit', { record: record });
    }
  };
}

module.exports = { createRank: createRank };

};
__mods["game/src/rank/mockCloud.js"] = function(module, exports, require){
'use strict';

var verify = require('../gameplay/replay.js').verify;

/**
 * 网页预览用的假云：本地模拟全服榜与好友榜。
 * 关键点：submit 走与云函数完全相同的「确定性重放校验」，
 * 所以预览版也能验证防作弊链路是通的（伪造分数会被拒）。
 */
var SEED_PLAYERS = [
  { nickName: '像素猎人', score: 26800 },
  { nickName: '老电视', score: 19400 },
  { nickName: '八位机', score: 15200 },
  { nickName: '草地守望者', score: 9800 },
  { nickName: '猎鸭新手', score: 4500 },
  { nickName: '路过的狗', score: 1500 }
];

var ME = '我（预览）';

function load(app) {
  var raw = app.platform.getStorageSync(app.tables.rank.mockStorageKey);
  if (raw) {
    try {
      var list = JSON.parse(raw);
      if (Array.isArray(list) && list.length) return list;
    } catch (e) {
      /* 落到默认数据 */
    }
  }
  return SEED_PLAYERS.map(function (p) {
    return { nickName: p.nickName, score: p.score };
  });
}

function save(app, list) {
  app.platform.setStorageSync(app.tables.rank.mockStorageKey, JSON.stringify(list));
}

function sortDesc(list) {
  return list.slice().sort(function (a, b) {
    return b.score - a.score;
  });
}

module.exports = {
  call: function (action, data, app) {
    var list = load(app);

    if (action === 'submit') {
      var v = verify(app.tables, data.record);
      if (!v.ok) {
        return Promise.resolve({ ok: false, reason: 'verify_failed', server: v.server });
      }
      var score = v.server.score;
      var me = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].nickName === ME) me = list[i];
      }
      if (!me) {
        me = { nickName: ME, score: 0 };
        list.push(me);
      }
      var isBest = score > me.score;
      if (isBest) me.score = score;
      save(app, list);
      return Promise.resolve({ ok: true, score: score, best: me.score, isBest: isBest });
    }

    if (action === 'list') {
      var sorted = sortDesc(list);
      var offset = data.offset || 0;
      var limit = data.limit || app.tables.rank.pageSize;
      var myRank = null;
      var myScore = 0;
      for (var j = 0; j < sorted.length; j++) {
        if (sorted[j].nickName === ME) {
          myRank = j + 1;
          myScore = sorted[j].score;
        }
      }
      return Promise.resolve({
        ok: true,
        list: sorted.slice(offset, offset + limit).map(function (p, idx) {
          return { nickName: p.nickName, score: p.score, isSelf: p.nickName === ME, rank: offset + idx + 1 };
        }),
        total: sorted.length,
        myRank: myRank,
        myScore: myScore
      });
    }

    return Promise.reject(new Error('未知 action: ' + action));
  },

  /** 假好友榜：把 mock 榜单当作好友（预览用） */
  friends: function (app) {
    return Promise.resolve(
      sortDesc(load(app)).map(function (p) {
        return { nickName: p.nickName, score: p.score, isSelf: p.nickName === ME };
      })
    );
  }
};

};
__mods["game/src/gameplay/replay.js"] = function(module, exports, require){
'use strict';

var createSession = require('./session.js').createSession;

/**
 * 确定性重放：客户端与云函数共用。
 * 用同一份配置表 + 同一个种子 + 同一串输入事件流，重跑一遍逻辑得到权威分数。
 * 分数不可伪造；顺带具备"对局回放"能力。
 */
function replay(tables, record) {
  var s = createSession(tables, record.mode, record.seed);
  var inputs = (record.inputs || []).slice().sort(function (a, b) {
    return a.f - b.f;
  });
  var maxFrames = tables.global.session.maxFrames;
  var i = 0;

  while (!s.gameOver && s.frame < maxFrames) {
    while (i < inputs.length && inputs[i].f <= s.frame) {
      s.input(inputs[i].x, inputs[i].y);
      i++;
    }
    s.step();
  }

  return {
    score: s.score,
    round: s.round,
    totalHits: s.totalHits,
    frames: s.frame,
    gameOver: s.gameOver,
    cleared: s.cleared
  };
}

/** 校验客户端上报的分数是否与重放结果一致 */
function verify(tables, record) {
  var server = replay(tables, record);
  var ok = server.score === record.score && server.round === record.round;
  return { ok: ok, server: server };
}

module.exports = { replay: replay, verify: verify };

};
__mods["game/src/gameplay/session.js"] = function(module, exports, require){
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

};
__mods["game/src/core/rng.js"] = function(module, exports, require){
'use strict';

/**
 * 可设种子的确定性随机数（mulberry32）。
 * 只使用整数运算与 Math.imul，不依赖 Math.sin/cos 等跨引擎可能有差异的函数，
 * 保证「客户端跑一遍、云函数重放一遍」得到完全相同的结果（防作弊的基础）。
 */
function createRng(seed) {
  var a = (seed >>> 0) || 1;

  function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function int(n) {
    return Math.floor(next() * n);
  }

  function range(min, max) {
    return min + next() * (max - min);
  }

  function pick(arr) {
    return arr[int(arr.length)];
  }

  return { next: next, int: int, range: range, pick: pick };
}

module.exports = { createRng: createRng };

};
__mods["game/src/gameplay/rules.js"] = function(module, exports, require){
'use strict';

/**
 * 规则查询：把配置表按轮次预建索引，运行时只查表、不遍历整表。
 * 代码里只有"查哪张表的哪个字段"，没有任何具体数值。
 */
var cache = typeof WeakMap === 'function' ? new WeakMap() : null;

function buildRangeMap(rows, maxRound) {
  var map = new Array(maxRound + 2);
  rows.forEach(function (r) {
    for (var i = r.roundFrom; i <= r.roundTo; i++) map[i] = r;
  });
  return map;
}

function clampRound(round, maxRound) {
  if (round < 1) return 1;
  if (round > maxRound) return maxRound;
  return round;
}

function createRules(tables) {
  if (cache) {
    var hit = cache.get(tables);
    if (hit) return hit;
  }

  var maxRound = tables.global.session.maxRounds;
  var roundMap = buildRangeMap(tables.round.rows, maxRound);
  var duckMap = buildRangeMap(tables.score.duck, maxRound);
  var clayMap = buildRangeMap(tables.score.clay, maxRound);
  var perfectMap = buildRangeMap(tables.score.perfect, maxRound);

  var rules = {
    roundRow: function (round) {
      return roundMap[clampRound(round, maxRound)];
    },
    passLine: function (round) {
      return rules.roundRow(round).passLine;
    },
    speedLevel: function (round) {
      return rules.roundRow(round).speedLevel;
    },
    duckPoints: function (round, scoreKey) {
      return duckMap[clampRound(round, maxRound)].points[scoreKey];
    },
    clayPoints: function (round) {
      return clayMap[clampRound(round, maxRound)].clayPoints;
    },
    perfectBonus: function (round) {
      return perfectMap[clampRound(round, maxRound)].bonus;
    },
    /** 按目标类型取分：鸭子查 scoreKey，泥鸽查 clayPoints */
    pointsOf: function (round, targetRow) {
      return targetRow.kind === 'clay'
        ? rules.clayPoints(round)
        : rules.duckPoints(round, targetRow.scoreKey);
    }
  };

  if (cache) cache.set(tables, rules);
  return rules;
}

module.exports = { createRules: createRules };

};
__mods["game/src/gameplay/targets.js"] = function(module, exports, require){
'use strict';

/**
 * 目标系统：鸭子（8 方向飞行 / 随机转向 / 逃走 / 命中坠落）与泥鸽（远去缩小）。
 *
 * 确定性要求（防作弊重放的基础）：
 * - 只用固定步长（每 step 推进一次）与可设种子随机数；
 * - 方向向量来自配置表常量，不使用 Math.sin/cos 等跨引擎可能有差异的函数；
 * - 命中判定只做四则运算与比较。
 */
function createTargetSystem(tables) {
  var coreW = tables.global.core.w;
  var field = tables.global.field;
  var dirs = tables.target.dirs;
  var byId = {};
  var rowsById = {};

  dirs.forEach(function (d) {
    byId[d.id] = d;
  });
  tables.target.rows.forEach(function (r) {
    rowsById[r.id] = r;
  });

  function spawn(typeId, rng, speedLevel) {
    var row = rowsById[typeId];
    var lv = speedLevel - 1;

    if (row.kind === 'clay') {
      var startX = rng.range(field.clayStartXMin, field.clayStartXMax);
      return {
        kind: 'clay',
        typeId: typeId,
        row: row,
        state: 'fly', // fly | shot | gone | landed
        frames: 0,
        life: 0,
        lifeFrames: row.lifeFrames[lv],
        startX: startX,
        startY: field.clayStartY,
        endX: rng.range(field.clayEndXMin, field.clayEndXMax),
        endY: rng.range(field.clayEndYMin, field.clayEndYMax),
        x: startX,
        y: field.clayStartY,
        scale: 1,
        freeze: 0,
        wasHit: false,
        escaped: false
      };
    }

    return {
      kind: 'duck',
      typeId: typeId,
      row: row,
      state: 'fly',
      frames: 0,
      x: rng.range(field.spawnXMin, field.spawnXMax),
      y: field.spawnY,
      dir: byId[rng.pick(field.spawnDirIds)],
      speed: row.speed[lv],
      turnInterval: row.turnInterval[lv],
      maxTurns: row.maxTurns[lv],
      escapeFrames: row.escapeFrames[lv],
      turns: 0,
      lastTurn: 0,
      escaping: false,
      freeze: 0,
      wasHit: false,
      escaped: false
    };
  }

  /** 点击点是否落在目标碰撞盒内（包围盒 + 配置外扩 hitPad） */
  function hitTest(t, x, y) {
    var w = t.row.hitBox.w;
    var h = t.row.hitBox.h;
    if (t.kind === 'clay') {
      w *= t.scale;
      h *= t.scale;
    }
    var pad = t.row.hitPad;
    return Math.abs(x - t.x) <= w / 2 + pad && Math.abs(y - t.y) <= h / 2 + pad;
  }

  function markHit(t) {
    t.state = 'shot';
    t.wasHit = true;
    t.freeze = t.row.hitFreezeFrames;
  }

  /** 随机转向：不掉头；贴近地面时不向下飞 */
  function pickTurnDir(t, rng) {
    var cur = t.dir;
    var list = [];
    for (var i = 0; i < dirs.length; i++) {
      var d = dirs[i];
      if (d.dx === -cur.dx && d.dy === -cur.dy) continue;
      if (d.dy > 0 && t.y >= field.noDownBelowY) continue;
      list.push(d);
    }
    if (!list.length) list = dirs;
    return rng.pick(list);
  }

  function updateDuck(t, rng, emit) {
    if (t.state === 'fly') {
      if (!t.escaping) {
        var mustEscape = t.frames >= t.escapeFrames || t.turns >= t.maxTurns;
        var nearGround = t.dir.dy > 0 && t.y >= field.noDownBelowY;
        if (mustEscape) {
          t.escaping = true;
          t.dir = byId[rng.pick(field.escapeDirIds)];
          emit('flyAway', { x: t.x, y: t.y, kind: 'duck' });
        } else if (nearGround || t.frames - t.lastTurn >= t.turnInterval) {
          t.dir = pickTurnDir(t, rng);
          t.turns++;
          t.lastTurn = t.frames;
        }
      }
      var sp = t.speed * (t.escaping ? t.row.escapeSpeedMul : 1);
      t.x += t.dir.dx * sp;
      t.y += t.dir.dy * sp;
      if (t.y > field.grassTopY - 2) t.y = field.grassTopY - 2;

      // 飞出核心区边界即逃走（与原作"飞出屏幕"一致）
      if (t.x < 0 || t.x > coreW || t.y < field.skyTop) {
        t.state = 'gone';
        t.escaped = true;
        emit('escape', { x: t.x, y: t.y, kind: 'duck' });
      }
      return;
    }

    if (t.state === 'shot') {
      if (t.freeze > 0) {
        t.freeze--;
        return;
      }
      if (!t.row.fallsOnHit) {
        t.state = 'gone';
        emit('shatter', { x: t.x, y: t.y });
        return;
      }
      t.y += t.row.fallSpeed;
      if (t.y >= field.grassTopY) {
        t.state = 'landed';
        emit('land', { x: t.x, y: t.y });
      }
    }
  }

  function updateClay(t, emit) {
    if (t.state === 'fly') {
      t.life++;
      var k = t.life / t.lifeFrames;
      if (k > 1) k = 1;
      t.x = t.startX + (t.endX - t.startX) * k;
      t.y = t.startY + (t.endY - t.startY) * k;
      t.scale = 1 + (t.row.minScale - 1) * k;
      if (t.life >= t.lifeFrames) {
        t.state = 'gone';
        t.escaped = true;
        emit('escape', { x: t.x, y: t.y, kind: 'clay' });
      }
      return;
    }
    if (t.state === 'shot') {
      if (t.freeze > 0) t.freeze--;
      else {
        t.state = 'gone';
        emit('shatter', { x: t.x, y: t.y });
      }
    }
  }

  function update(t, rng, emit) {
    t.frames++;
    if (t.kind === 'clay') updateClay(t, emit);
    else updateDuck(t, rng, emit);
  }

  return { spawn: spawn, update: update, hitTest: hitTest, markHit: markHit };
}

module.exports = { createTargetSystem: createTargetSystem };

};
__mods["game/src/scene/title.js"] = function(module, exports, require){
'use strict';

/** 标题页：三个模式入口 + 排行榜 + 音效开关 + 各模式最高分。 */
function createTitleScene(app) {
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var buttons = [];
  var k = 1;

  function layout() {
    var ui = app.vp.ui;
    var w = ui.right - ui.left;
    var h = ui.bottom - ui.top;
    var cx = (ui.left + ui.right) / 2;
    var cy = (ui.top + ui.bottom) / 2;
    k = app.ui.fit(h, 390);

    var minTouch = app.tables.global.render.minUiTouchPx;
    var bw = Math.min(L.buttonW * k + 20, (w - L.buttonGap * 4) / 3);
    var bh = Math.max(minTouch, Math.round(L.buttonH * k));
    var by = Math.round(cy - bh / 2 + 8 * k);

    var modes = app.tables.mode.rows;
    var total = bw * modes.length + L.buttonGap * (modes.length - 1);
    buttons = [];
    modes.forEach(function (m, i) {
      buttons.push({
        id: 'mode',
        mode: m.id,
        x: Math.round(cx - total / 2 + i * (bw + L.buttonGap)),
        y: by,
        w: Math.round(bw),
        h: bh,
        label: T.modeName[m.id],
        primary: true,
        fontPx: 15 * k
      });
    });

    var bw2 = Math.min(130 * k + 20, (w - L.buttonGap * 3) / 2);
    var by2 = Math.round(ui.bottom - bh - 20 * k);
    buttons.push({
      id: 'rank',
      x: Math.round(cx - bw2 - L.buttonGap / 2),
      y: by2,
      w: Math.round(bw2),
      h: bh,
      label: T.btn.rank,
      fontPx: 15 * k
    });
    buttons.push({
      id: 'mute',
      x: Math.round(cx + L.buttonGap / 2),
      y: by2,
      w: Math.round(bw2),
      h: bh,
      label: app.audio.isMuted() ? T.btn.unmute : T.btn.mute,
      fontPx: 15 * k
    });
  }

  return {
    enter: function () {
      layout();
      app.audio.startBgm();
    },
    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      var ui = app.vp.ui;
      var cx = (ui.left + ui.right) / 2;
      app.ui.label(ctx, T.title, cx, ui.top + 34 * k, 36 * k, C.uiHighlight);
      app.ui.label(ctx, T.subtitle, cx, ui.top + 64 * k, 13 * k, C.uiText);

      buttons.forEach(function (b) {
        if (b.id !== 'mode') return;
        app.ui.label(ctx, T.modeTip[b.mode], b.x + b.w / 2, b.y + b.h + 12 * k, 11 * k, C.uiSubText);
        app.ui.label(
          ctx,
          T.bestLabel + ' ' + app.save.best(b.mode),
          b.x + b.w / 2,
          b.y + b.h + 27 * k,
          12 * k,
          C.uiHighlight
        );
      });

      var now = app.platform.now();
      buttons.forEach(function (b) {
        app.ui.button(ctx, b, now);
      });

      app.ui.label(ctx, T.ageTip, cx, ui.bottom - 8 * k, 10 * k, C.uiSubText);
    },

    onTap: function (pt) {
      var now = app.platform.now();
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'mode') {
          app.scenes.replace(app.go.play({ mode: b.mode }));
        } else if (b.id === 'rank') {
          app.scenes.push(app.go.rank());
        } else if (b.id === 'mute') {
          app.audio.setMuted(!app.audio.isMuted());
          layout();
        }
        return;
      }
    }
  };
}

module.exports = { createTitleScene: createTitleScene };

};
__mods["game/src/scene/play.js"] = function(module, exports, require){
'use strict';

var font = require('../render/font.js');

/**
 * 对局场景：只负责「读逻辑状态 → 画」「消费事件 → 播音效/加特效」「把点击转成开火」。
 * 判定全部在 gameplay/session.js 里，这里不参与任何规则计算。
 */
function createPlayScene(app, params) {
  var tables = app.tables;
  var T = tables.text;
  var C = tables.ui.colors;
  var A = tables.ui.anim;
  var B = tables.ui.banner;
  var E = tables.ui.escape;
  var F = tables.ui.font;
  var L = tables.ui.layout;
  var H = tables.ui.hud;
  var core = tables.global.core;
  var field = tables.global.field;
  var S = tables.global.session;

  var session = null;
  var paused = false;
  var overFrames = 0;
  var floats = [];
  var marks = [];
  var shake = 0;
  var banner = null;
  var dog = null;
  var lastLandX = core.w / 2;
  var lastHitType = null;
  var buttons = [];
  var popupButtons = [];
  var popup = null;
  var tips = [];
  var feathers = [];
  var tipSeq = 0;

  function newSeed() {
    return Math.floor(Math.random() * 2147483647) + 1;
  }

  function setBanner(text, sub, frames) {
    banner = { text: text, sub: sub || '', frames: frames };
  }

  /** 找到刚触发逃走的那只鸭子（事件只带坐标，取距离最近且正在逃走的） */
  function findEscaping(x, y) {
    var best = null;
    var bestD = 1e9;
    for (var i = 0; i < session.targets.length; i++) {
      var t = session.targets[i];
      if (t.kind !== 'duck' || !t.escaping || t.state !== 'fly') continue;
      var d = Math.abs(t.x - x) + Math.abs(t.y - y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** 鸭子逃走：头顶冒出一个小气泡 + 飘落几片羽毛（不刷屏、不放大字） */
  function spawnEscapeTip(e) {
    tips.push({
      target: findEscaping(e.x, e.y),
      x: e.x,
      y: e.y,
      frames: E.tipFrames,
      text: T.escapeTips[tipSeq % T.escapeTips.length]
    });
    tipSeq++;
    for (var i = 0; i < E.featherCount; i++) {
      feathers.push({
        x: e.x,
        y: e.y,
        vx: (i - (E.featherCount - 1) / 2) * E.featherSpread,
        frames: E.featherFrames
      });
    }
  }

  function drain() {
    var evs = session.events;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.type) {
        case 'roundStart':
          setBanner(B.round + ' ' + e.round, B.passLine + ' ' + e.passLine, S.introFrames);
          app.audio.play('round');
          break;
        case 'groupStart':
          dog = session.mode.hasDog ? { state: 'walk', frames: 0, x: 0, duckType: null } : null;
          break;
        case 'flush':
          if (dog) dog.state = 'hidden';
          break;
        case 'shot':
          marks.push({ x: e.x, y: e.y, hit: e.hit, frames: A.shotMarkFrames });
          shake = A.shakeFrames;
          app.audio.play('shot');
          app.platform.vibrateShort();
          break;
        case 'hit':
          floats.push({ x: e.x, y: e.y, text: String(e.points), frames: A.floatScoreFrames });
          lastHitType = e.targetType;
          app.audio.play('hit');
          break;
        case 'flyAway':
          app.audio.play('escape');
          spawnEscapeTip(e);
          break;
        case 'land':
          lastLandX = e.x;
          break;
        case 'groupEnd':
          if (session.mode.hasDog) {
            dog = {
              state: e.dog,
              frames: 0,
              x: e.hit ? lastLandX : core.w / 2,
              duckType: lastHitType
            };
          }
          // 狗叼回击落的鸭子时"汪汪"两声；空手而归才是嘲笑
          if (e.dog === 'hold') app.audio.play('bark');
          else if (e.dog === 'laugh') app.audio.play('laugh');
          break;
        case 'roundEnd':
          if (e.perfect) {
            setBanner(B.perfect, '+' + e.bonus, S.roundResultFrames);
            app.audio.play('perfect');
          } else {
            setBanner(e.passed ? B.pass : B.fail, e.hits + '/' + S.targetsPerRound, S.roundResultFrames);
          }
          break;
        case 'good':
          if (banner) banner.sub = (banner.sub ? banner.sub + '  ' : '') + B.good;
          break;
        case 'gameOver':
          overFrames = 0;
          setBanner(e.cleared ? B.clear : B.gameOver, '', 99999);
          app.audio.play('over');
          break;
        default:
          break;
      }
    }
    evs.length = 0;
  }

  function layout() {
    var ui = app.vp.ui;
    var bw = L.smallButtonW;
    var bh = Math.max(tables.global.render.minUiTouchPx, L.smallButtonH);
    var rect = app.vp.coreRectCss();
    var extLeft = rect.x - ui.left;
    var x = ui.left + 6;
    var y = ui.top + 6;
    if (extLeft < bw + 12) {
      // 左侧延展区放不下：退而放在核心区左上角（会遮挡一小块天空）
      x = Math.max(ui.left + 6, rect.x + 6);
      y = Math.max(ui.top + 6, rect.y + 6);
    }
    buttons = [
      { id: 'pause', x: Math.round(x), y: Math.round(y), w: bw, h: bh, label: T.btn.pause, fontPx: 13 },
      {
        id: 'mute',
        x: Math.round(x),
        y: Math.round(y + bh + 6),
        w: bw,
        h: bh,
        label: app.audio.isMuted() ? T.btn.unmute : T.btn.mute,
        fontPx: 12
      }
    ];

    popupButtons = [];
    popup = null;
    if (paused) {
      var cx = (ui.left + ui.right) / 2;
      var cy = (ui.top + ui.bottom) / 2;
      var pw = Math.min(260, ui.right - ui.left - 24);
      var ph = 60 + bh * 2 + 10;
      var px = cx - pw / 2;
      var py = cy - ph / 2;
      popup = { x: px, y: py, w: pw, h: ph };
      var bw2 = Math.min(170, pw - 40);
      popupButtons = [
        { id: 'resume', x: Math.round(cx - bw2 / 2), y: Math.round(py + 44), w: Math.round(bw2), h: bh, label: T.btn.resume, primary: true, fontPx: 15 },
        { id: 'quit', x: Math.round(cx - bw2 / 2), y: Math.round(py + 44 + bh + 10), w: Math.round(bw2), h: bh, label: T.btn.quit, fontPx: 15 }
      ];
    }
  }

  function drawTargets(ctx) {
    for (var i = 0; i < session.targets.length; i++) {
      var t = session.targets[i];
      if (t.state === 'gone') continue;
      var isShot = t.state === 'shot';
      var flashNow = isShot && t.freeze > 0 && t.freeze % 2 === 0;
      if (t.kind === 'clay') {
        app.sprites.drawClay(ctx, t.x, t.y, t.scale, t.row.colors, flashNow);
        continue;
      }
      var frame = isShot ? 1 : Math.floor(t.frames / A.flapFrames) % 3;
      var dirId = isShot ? 'S' : t.dir.id;
      app.sprites.blit(ctx, app.sprites.duck(t.typeId, dirId, frame, flashNow), t.x, t.y);
    }
  }

  function drawDog(ctx) {
    if (!dog || dog.state === 'hidden') return;
    var pose;
    var yOff = 0;
    var x = dog.x;

    if (dog.state === 'walk') {
      if (session.phase !== 'groupIntro') return;
      var total = S.groupIntroFrames;
      x = -20 + (session.phaseFrame / total) * 120;
      pose = Math.floor(session.phaseFrame / A.dogWalkCycleFrames) % 2 ? 'walk2' : 'walk1';
    } else {
      var rise = Math.min(1, dog.frames / A.dogRiseFrames);
      yOff = (1 - rise) * 18;
      var cyc = Math.floor(dog.frames / A.dogPoseCycleFrames) % 2;
      if (dog.state === 'hold') pose = cyc ? 'hold2' : 'hold1';
      else pose = cyc ? 'laugh2' : 'laugh1';
    }

    app.sprites.blit(ctx, app.sprites.dog(pose, dog.state === 'hold' ? dog.duckType : null), x, field.grassTopY + 6 + yOff);
  }

  function drawEffects(ctx) {
    var i;
    for (i = 0; i < marks.length; i++) {
      var m = marks[i];
      ctx.fillStyle = m.hit ? C.hitMark : C.missMark;
      ctx.fillRect(Math.round(m.x) - 3, Math.round(m.y), 7, 1);
      ctx.fillRect(Math.round(m.x), Math.round(m.y) - 3, 1, 7);
    }
    for (i = 0; i < floats.length; i++) {
      var f = floats[i];
      var rise = (A.floatScoreFrames - f.frames) * A.floatScoreRise;
      font.drawCentered(ctx, f.text, f.x, f.y - 10 - rise, C.floatScore, 1);
    }
  }

  function drawBanner(ctx) {
    var y = 54;
    if (banner.text) font.drawCentered(ctx, banner.text, core.w / 2, y, C.uiHighlight, 2);
    if (banner.sub) font.drawCentered(ctx, banner.sub, core.w / 2, y + 20, C.uiText, 1);
  }

  /**
   * 逃走提示：鸭子头顶的小气泡（跟随鸭子、贴边时夹在画面内、末尾淡出）+ 飘落的羽毛。
   * 刻意做小：不再整屏刷色、不再放大字，只提示"这只跑了"。
   */
  function drawEscapeTips(ctx) {
    var i;
    for (i = 0; i < feathers.length; i++) {
      var f = feathers[i];
      ctx.globalAlpha = f.frames < 12 ? f.frames / 12 : 1;
      ctx.fillStyle = C.feather;
      ctx.fillRect(Math.round(f.x), Math.round(f.y), 2, 1);
    }
    for (i = 0; i < tips.length; i++) {
      var tp = tips[i];
      ctx.font = 'bold ' + E.tipFontPx + 'px ' + F.family;
      var w = Math.ceil(ctx.measureText(tp.text).width) + E.tipPadX * 2;
      var h = E.tipFontPx + E.tipPadY * 2;
      var bx = Math.round(tp.x - w / 2);
      var by = Math.round(tp.y - E.tipOffsetY - h);
      if (bx < 1) bx = 1;
      if (bx > core.w - w - 1) bx = core.w - w - 1;
      if (by < 1) by = 1;
      if (by > H.panelY - h - 1) by = H.panelY - h - 1;

      ctx.globalAlpha = tp.frames < E.tipFadeFrames ? tp.frames / E.tipFadeFrames : 1;
      app.ui.roundRect(ctx, bx, by, w, h, 3);
      ctx.fillStyle = C.escapeTipBg;
      ctx.fill();
      // 气泡小尾巴：指向鸭子（气泡被夹到边缘时尾巴跟着收回气泡内）
      var cx = Math.round(tp.x);
      if (cx < bx + 3) cx = bx + 3;
      if (cx > bx + w - 4) cx = bx + w - 4;
      ctx.fillRect(cx - 1, by + h, 3, 1);
      app.ui.label(ctx, tp.text, bx + w / 2, by + h / 2, E.tipFontPx, C.escapeTipText, 'center');
    }
    ctx.globalAlpha = 1;
  }

  return {
    enter: function () {
      session = app.newSession(params.mode, params.seed || newSeed());
      floats = [];
      marks = [];
      shake = 0;
      banner = null;
      dog = null;
      paused = false;
      overFrames = 0;
      lastHitType = null;
      lastLandX = core.w / 2;
      tips = [];
      feathers = [];
      tipSeq = 0;
      layout();
      drain();
      app.debugSession = session; // 调试/自测入口（不影响玩法）
    },

    onResize: layout,

    update: function () {
      if (paused) return;
      session.step();
      drain();

      if (shake > 0) shake--;
      if (banner && banner.frames < 90000 && --banner.frames <= 0) banner = null;

      var i;
      for (i = floats.length - 1; i >= 0; i--) {
        if (--floats[i].frames <= 0) floats.splice(i, 1);
      }
      for (i = marks.length - 1; i >= 0; i--) {
        if (--marks[i].frames <= 0) marks.splice(i, 1);
      }
      for (i = tips.length - 1; i >= 0; i--) {
        var tp = tips[i];
        // 气泡跟随正在逃走的鸭子；鸭子飞出画面后停在最后位置淡出
        if (tp.target && tp.target.state === 'fly') {
          tp.x = tp.target.x;
          tp.y = tp.target.y;
        }
        if (--tp.frames <= 0) tips.splice(i, 1);
      }
      for (i = feathers.length - 1; i >= 0; i--) {
        var fe = feathers[i];
        fe.x += fe.vx;
        fe.y += E.featherFall;
        if (--fe.frames <= 0) feathers.splice(i, 1);
      }
      if (dog) dog.frames++;

      if (session.gameOver) {
        overFrames++;
        if (overFrames >= A.resultDelayFrames) {
          app.scenes.replace(app.go.result({ summary: session.summary() }));
        }
      }
    },

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);

      if (shake > 0) ctx.translate(((shake % 2) * 2 - 1) * A.shakeAmp, 0);

      drawTargets(ctx);
      drawDog(ctx);
      app.drawFrontLayer(ctx);
      drawEffects(ctx);
      if (tips.length || feathers.length) drawEscapeTips(ctx);

      app.hud.draw(ctx, {
        round: session.round,
        shotsLeft: session.shotsLeft,
        shotsPerGroup: session.mode.shotsPerGroup,
        hits: session.hits,
        passLine: session.rules.passLine(session.round),
        targetsPerRound: S.targetsPerRound,
        score: session.score
      });

      if (banner) drawBanner(ctx);

      // ---- UI（CSS 像素）----
      app.applyUi(ctx);
      var now = app.platform.now();
      if (paused) {
        app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
        app.ui.panel(ctx, popup.x, popup.y, popup.w, popup.h);
        app.ui.label(ctx, T.pauseTitle, popup.x + popup.w / 2, popup.y + 24, 18, C.uiHighlight);
        popupButtons.forEach(function (b) {
          app.ui.button(ctx, b, now);
        });
      } else {
        buttons.forEach(function (b) {
          app.ui.button(ctx, b, now);
        });
      }
    },

    onTap: function (pt) {
      var now = app.platform.now();
      var i;

      if (paused) {
        for (i = 0; i < popupButtons.length; i++) {
          var pb = popupButtons[i];
          if (!app.ui.hit(pb, pt.x, pt.y)) continue;
          app.ui.press(pb, now);
          app.audio.play('ui');
          if (pb.id === 'resume') {
            paused = false;
            layout();
          } else {
            app.scenes.replace(app.go.title());
          }
          return;
        }
        return;
      }

      for (i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'pause') {
          paused = true;
          layout();
        } else {
          app.audio.setMuted(!app.audio.isMuted());
          layout();
        }
        return;
      }

      if (session.gameOver) return;

      // 点击 → 核心区逻辑坐标；延展区与 HUD 面板上的点击不消耗子弹
      var c = app.vp.toCore(pt.x, pt.y);
      if (!app.vp.inCore(c.x, c.y) || c.y >= H.panelY) return;
      session.input(Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10);
    }
  };
}

module.exports = { createPlayScene: createPlayScene };

};
__mods["game/src/scene/result.js"] = function(module, exports, require){
'use strict';

/** 结算页：分数 / 轮次 / 命中 / 新纪录 + 再来一局 / 排行榜 / 返回。 */
function createResultScene(app, params) {
  var sum = params.summary;
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var minTouch = app.tables.global.render.minUiTouchPx;

  var isRecord = false;
  var submitState = 'idle'; // idle | ok | rejected | failed
  var buttons = [];
  var panel = null;
  var k = 1;

  function layout() {
    var ui = app.vp.ui;
    var availW = ui.right - ui.left;
    var availH = ui.bottom - ui.top;
    k = app.ui.fit(availH, 390);

    var pw = Math.min(L.panelW * 0.85, availW - 16);
    var bh = Math.max(minTouch, Math.round(L.buttonH * k));
    var ph = Math.min(availH - 16, 96 * k + bh * 2 + 12);
    var px = (ui.left + ui.right) / 2 - pw / 2;
    var py = (ui.top + ui.bottom) / 2 - ph / 2;
    panel = { x: px, y: py, w: pw, h: ph };

    var bw = Math.min(150, (pw - 24 - L.buttonGap) / 2);
    var by2 = py + ph - bh - 12;
    var cx = px + pw / 2;
    buttons = [
      { id: 'retry', x: Math.round(cx - bw - L.buttonGap / 2), y: Math.round(by2), w: Math.round(bw), h: bh, label: T.btn.retry, primary: true, fontPx: 15 * k },
      { id: 'rank', x: Math.round(cx + L.buttonGap / 2), y: Math.round(by2), w: Math.round(bw), h: bh, label: T.btn.rank, fontPx: 15 * k },
      { id: 'back', x: Math.round(cx - bw / 2), y: Math.round(by2 - bh - 8), w: Math.round(bw), h: bh, label: T.btn.back, fontPx: 15 * k }
    ];
  }

  function submitText() {
    if (submitState === 'ok') return T.rank.submitOk;
    if (submitState === 'rejected') return T.rank.submitRejected;
    if (submitState === 'failed') return T.rank.submitFail;
    return '';
  }

  return {
    enter: function () {
      isRecord = app.save.submitBest(sum.mode, sum.score);
      layout();
      app.audio.play('ui');
      // 上报全服榜（云函数内做重放校验）；失败不影响结算展示
      app.rank
        .submit(sum)
        .then(function (res) {
          submitState = res && res.ok ? 'ok' : 'rejected';
        })
        .catch(function () {
          submitState = 'failed';
        });
    },

    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
      app.ui.panel(ctx, panel.x, panel.y, panel.w, panel.h);

      var cx = panel.x + panel.w / 2;
      var y = panel.y + 22 * k;
      app.ui.label(ctx, T.resultTitle, cx, y, 18 * k, C.uiText);
      y += 26 * k;
      app.ui.label(ctx, T.modeName[sum.mode], cx, y, 13 * k, C.uiSubText);
      y += 28 * k;
      app.ui.label(ctx, String(sum.score), cx, y, 34 * k, C.uiHighlight);
      y += 26 * k;
      app.ui.label(
        ctx,
        T.roundLabel + ' ' + sum.round + '   ' + T.hitLabel + ' ' + sum.totalHits,
        cx,
        y,
        13 * k,
        C.uiText
      );
      if (isRecord) {
        y += 18 * k;
        app.ui.label(ctx, T.newRecord, cx, y, 14 * k, C.uiHighlight);
      }
      var st = submitText();
      if (st) app.ui.label(ctx, st, cx, panel.y + panel.h - 8, 10 * k, C.uiSubText);

      var now = app.platform.now();
      buttons.forEach(function (b) {
        app.ui.button(ctx, b, now);
      });
    },

    onTap: function (pt) {
      var now = app.platform.now();
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'retry') app.scenes.replace(app.go.play({ mode: sum.mode }));
        else if (b.id === 'rank') app.scenes.push(app.go.rank());
        else app.scenes.replace(app.go.title());
        return;
      }
    }
  };
}

module.exports = { createResultScene: createResultScene };

};
__mods["game/src/scene/rank.js"] = function(module, exports, require){
'use strict';

/**
 * 排行榜页：好友榜 / 全服榜 双 Tab。
 * - 好友榜（微信）：由开放数据域绘制到 sharedCanvas，主域只做 drawImage 与转发滚动；
 * - 好友榜（网页预览）：mock 数据，主域直接绘制；
 * - 全服榜：云函数返回 JSON，主域绘制。
 * 三态齐全：加载 / 空 / 失败（可重试），另有"未授权好友互动"引导。
 */
function createRankScene(app) {
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var R = app.tables.rank;
  var minTouch = app.tables.global.render.minUiTouchPx;

  var tab = 'friend';
  var state = 'loading'; // loading | ready | native | empty | error | needAuth
  var rows = [];
  var scroll = 0;
  var maxScroll = 0;
  var myRank = null;
  var myScore = 0;
  var friendSrc = null;
  var panel = null;
  var listRect = null;
  var tabs = [];
  var closeBtn = null;
  var actionBtn = null;
  var dragY = null;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function attachNative() {
    if (friendSrc && friendSrc.native && state === 'native') {
      friendSrc.attach(listRect, app.vp.dpr, myScore);
    }
  }

  function layout() {
    var ui = app.vp.ui;
    var w = Math.min(L.panelW, ui.right - ui.left - 16);
    var h = Math.min(L.panelH, ui.bottom - ui.top - 16);
    var x = (ui.left + ui.right) / 2 - w / 2;
    var y = (ui.top + ui.bottom) / 2 - h / 2;
    panel = { x: x, y: y, w: w, h: h };

    var th = Math.max(32, L.tabH);
    var tw = Math.min(112, (w - L.listPad * 2 - 6 - 70) / 2);
    tabs = [
      { id: 'friend', x: x + L.listPad, y: y + L.listPad, w: tw, h: th, label: T.btn.friendTab, fontPx: 14 },
      { id: 'global', x: x + L.listPad + tw + 6, y: y + L.listPad, w: tw, h: th, label: T.btn.globalTab, fontPx: 14 }
    ];
    closeBtn = { id: 'close', x: x + w - 66 - L.listPad, y: y + L.listPad, w: 66, h: th, label: T.btn.close, fontPx: 13 };

    var footerH = 22;
    listRect = {
      x: x + L.listPad,
      y: y + L.listPad + th + 6,
      w: w - L.listPad * 2,
      h: h - L.listPad * 2 - th - 6 - footerH
    };
    actionBtn = {
      id: 'action',
      x: x + w / 2 - 85,
      y: listRect.y + listRect.h / 2 + 4,
      w: 170,
      h: Math.max(minTouch, 40),
      label: T.btn.authorize,
      primary: true,
      fontPx: 14
    };

    maxScroll = Math.max(0, rows.length * L.rowH - listRect.h);
    scroll = clamp(scroll, 0, maxScroll);
    attachNative();
  }

  function showFriend() {
    tab = 'friend';
    state = 'loading';
    rows = [];
    scroll = 0;
    friendSrc = app.rank.friendSource();

    if (friendSrc.native) {
      // 好友互动授权放在"点开排行榜"时申请，不在启动时打扰
      app.platform.authorize(R.scope).then(function (ok) {
        if (tab !== 'friend') return;
        if (!ok) {
          state = 'needAuth';
          return;
        }
        state = 'native';
        attachNative();
      });
      return;
    }

    friendSrc
      .load()
      .then(function (list) {
        if (tab !== 'friend') return;
        rows = list || [];
        state = rows.length ? 'ready' : 'empty';
        layout();
      })
      .catch(function () {
        if (tab === 'friend') state = 'error';
      });
  }

  function showGlobal() {
    tab = 'global';
    state = 'loading';
    rows = [];
    scroll = 0;
    if (friendSrc && friendSrc.native) friendSrc.detach();

    app.rank
      .fetchGlobal(0, R.pageSize)
      .then(function (res) {
        if (tab !== 'global') return;
        rows = (res && res.list) || [];
        myRank = res && res.myRank ? res.myRank : null;
        myScore = (res && res.myScore) || 0;
        state = rows.length ? 'ready' : 'empty';
        layout();
      })
      .catch(function () {
        if (tab === 'global') state = 'error';
      });
  }

  function centerText(ctx, text, color) {
    app.ui.label(ctx, text, listRect.x + listRect.w / 2, listRect.y + listRect.h / 2 - 12, 14, color);
  }

  function drawRow(ctx, r, index, x, y, w, h) {
    app.ui.roundRect(ctx, x, y + 1, w, h - 2, 6);
    ctx.fillStyle = r.isSelf ? C.uiRowSelf : C.uiRow;
    ctx.fill();

    app.ui.label(ctx, String(index + 1), x + 18, y + h / 2, 13, C.uiHighlight, 'center');

    var av = R.avatarSize;
    var ax = x + 46;
    ctx.fillStyle = C.uiButton;
    ctx.beginPath();
    ctx.arc(ax, y + h / 2, av / 2, 0, Math.PI * 2);
    ctx.fill();
    app.ui.label(ctx, String(r.nickName || '?').charAt(0), ax, y + h / 2, 13, C.uiText, 'center');

    var nameX = ax + av / 2 + 8;
    var scoreW = 76;
    app.ui.label(ctx, String(r.nickName || ''), nameX, y + h / 2, 13, C.uiText, 'left', w - (nameX - x) - scoreW);
    app.ui.label(ctx, String(r.score), x + w - 10, y + h / 2, 14, C.uiHighlight, 'right');
  }

  function leave() {
    if (friendSrc && friendSrc.native) friendSrc.detach();
  }

  return {
    enter: function () {
      layout();
      app.audio.play('ui');
      showFriend();
    },
    exit: leave,
    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
      app.ui.panel(ctx, panel.x, panel.y, panel.w, panel.h);

      var now = app.platform.now();
      tabs.forEach(function (t) {
        t.primary = t.id === tab;
        app.ui.button(ctx, t, now);
      });
      app.ui.button(ctx, closeBtn, now);

      ctx.save();
      ctx.beginPath();
      ctx.rect(listRect.x, listRect.y, listRect.w, listRect.h);
      ctx.clip();

      if (state === 'native') {
        friendSrc.draw(ctx, listRect, app.vp.dpr);
      } else if (state === 'ready') {
        for (var i = 0; i < rows.length; i++) {
          var y = listRect.y + i * L.rowH - scroll;
          if (y + L.rowH < listRect.y || y > listRect.y + listRect.h) continue;
          drawRow(ctx, rows[i], i, listRect.x, y, listRect.w, L.rowH);
        }
      } else if (state === 'loading') {
        centerText(ctx, T.rank.loading, C.uiSubText);
      } else if (state === 'empty') {
        centerText(ctx, tab === 'friend' ? T.rank.emptyFriend : T.rank.emptyGlobal, C.uiSubText);
      } else if (state === 'error') {
        centerText(ctx, T.rank.error, C.missMark);
      } else if (state === 'needAuth') {
        centerText(ctx, T.rank.needAuth, C.uiSubText);
      }
      ctx.restore();

      if (state === 'needAuth' || state === 'error') {
        actionBtn.label = state === 'needAuth' ? T.btn.authorize : T.btn.retryLoad;
        app.ui.button(ctx, actionBtn, now);
      }

      var footer =
        tab === 'friend'
          ? T.rank.friendDelay
          : myRank
            ? T.rank.myRank + ' ' + myRank + '   ' + myScore
            : T.rank.notRanked;
      app.ui.label(ctx, footer, panel.x + panel.w / 2, panel.y + panel.h - 12, 11, C.uiSubText);
    },

    onTap: function (pt) {
      var now = app.platform.now();
      var i;

      if (app.ui.hit(closeBtn, pt.x, pt.y)) {
        app.ui.press(closeBtn, now);
        app.audio.play('ui');
        leave();
        app.scenes.pop();
        return;
      }

      for (i = 0; i < tabs.length; i++) {
        var t = tabs[i];
        if (!app.ui.hit(t, pt.x, pt.y)) continue;
        app.ui.press(t, now);
        app.audio.play('ui');
        if (t.id !== tab) {
          if (t.id === 'friend') showFriend();
          else showGlobal();
        }
        return;
      }

      if ((state === 'needAuth' || state === 'error') && app.ui.hit(actionBtn, pt.x, pt.y)) {
        app.ui.press(actionBtn, now);
        app.audio.play('ui');
        if (tab === 'friend') showFriend();
        else showGlobal();
        return;
      }

      dragY = pt.y;
    },

    onMove: function (pt) {
      if (dragY === null) return;
      var dy = pt.y - dragY;
      dragY = pt.y;
      if (state === 'native') {
        friendSrc.scroll(dy);
        return;
      }
      if (state !== 'ready') return;
      scroll = clamp(scroll - dy, 0, maxScroll);
    },

    onEnd: function () {
      dragY = null;
    }
  };
}

module.exports = { createRankScene: createRankScene };

};
__req("game/src/main.js");
})();
