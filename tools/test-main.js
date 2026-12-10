#!/usr/bin/env node
'use strict';

/**
 * 组合根启动自测（src/main.js）。
 * 覆盖：装配是否完整、平台接线、启动参数路由、主循环驱动、窗口变化重排、
 *       前后台切换、微信端初始化、启动失败时的兜底提示。
 *
 * 用法：node tools/test-main.js
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { makeDom, makeCanvas } = require(path.join(__dirname, 'helpers/fake.js'));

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
const SRC = (rel) => path.join(ROOT, 'game', 'src', rel);

/** 清掉 main.js 及其平台适配层的模块缓存，便于反复"冷启动" */
function clearModules() {
  ['main.js', 'platform/index.js', 'platform/web.js', 'platform/wx.js'].forEach((rel) => {
    delete require.cache[require.resolve(SRC(rel))];
  });
}

function installDom(over) {
  const dom = makeDom();
  if (over) over(dom);
  global.window = dom.window;
  global.document = dom.document;
  Object.defineProperty(global, 'navigator', { value: dom.navigator, configurable: true, writable: true });
  return dom;
}

/**
 * 完整可用的 mock wx（覆盖 main.js 启动所需的全部接口）。
 * 刻意不提供 wx.getCanvas —— 小游戏基础库没有这个 API。
 * createCanvas 按官方语义模拟：首次调用返回上屏画布，之后都是离屏画布。
 */
function makeWx() {
  const calls = [];
  const canvas = makeCanvas(0, 0);
  let created = 0;
  return {
    _calls: calls,
    _canvas: canvas,
    _touch: {},
    _info: {
      windowWidth: 844,
      windowHeight: 390,
      pixelRatio: 3,
      safeArea: { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }
    },
    createCanvas: () => {
      calls.push(['createCanvas']);
      created++;
      return created === 1 ? canvas : makeCanvas(1, 1);
    },
    getWindowInfo() {
      return this._info;
    },
    getMenuButtonBoundingClientRect: () => ({ left: 760, right: 827, top: 175, bottom: 215, width: 67, height: 40 }),
    onTouchStart(cb) {
      this._touch.start = cb;
    },
    onTouchMove(cb) {
      this._touch.move = cb;
    },
    onTouchEnd(cb) {
      this._touch.end = cb;
    },
    onWindowResize(cb) {
      this._resize = cb;
    },
    onShow(cb) {
      this._show = cb;
    },
    onHide(cb) {
      this._hide = cb;
    },
    vibrateShort(o) {
      calls.push(['vibrateShort', o]);
    },
    getStorageSync: (k) => {
      calls.push(['getStorageSync', k]);
      return null;
    },
    setStorageSync: (k, v) => calls.push(['setStorageSync', k, v]),
    createWebAudioContext: () => ({
      state: 'running',
      currentTime: 0,
      sampleRate: 8000,
      destination: {},
      createGain: () => ({ gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }),
      createOscillator: () => ({ type: 'square', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }),
      createBuffer: (c, len) => ({ getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => ({ buffer: null, connect() {}, start() {} }),
      resume() {
        calls.push(['audio.resume']);
      },
      suspend() {
        calls.push(['audio.suspend']);
      }
    }),
    cloud: {
      init(o) {
        calls.push(['cloud.init', o]);
      },
      callFunction(o) {
        calls.push(['callFunction', o]);
        return Promise.resolve({ result: { ok: true } });
      }
    },
    getOpenDataContext: () => ({ postMessage: (m) => calls.push(['postMessage', m]) }),
    getSharedCanvas: () => makeCanvas(10, 10),
    authorize: (o) => {
      calls.push(['authorize', o]);
      if (o && o.success) o.success();
    },
    shareAppMessage: (p) => calls.push(['share', p]),
    showShareMenu: (o) => calls.push(['showShareMenu', o]),
    getLaunchOptionsSync: () => ({ scene: 1001, query: {} }),
    setKeepScreenOn: (o) => calls.push(['keepScreenOn', o])
  };
}

function called(wx, name) {
  return wx._calls.filter((c) => c[0] === name);
}

async function main() {
  // ---------- 1. 网页端启动 ----------
  section('1. 网页端冷启动（platform = web）');
  {
    delete global.wx;
    let audioResumed = 0;
    let audioSuspended = 0;
    const dom = installDom((d) => {
      d.window.AudioContext = function () {
        this.state = 'suspended';
        this.currentTime = 0;
        this.sampleRate = 8000;
        this.destination = {};
        this.createGain = () => ({ gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
        this.createOscillator = () => ({ type: 'square', frequency: { value: 0 }, connect() {}, start() {}, stop() {} });
        this.createBuffer = (c, len) => ({ getChannelData: () => new Float32Array(len) });
        this.createBufferSource = () => ({ buffer: null, connect() {}, start() {} });
        this.resume = () => {
          audioResumed++;
          this.state = 'running';
        };
        this.suspend = () => {
          audioSuspended++;
          this.state = 'suspended';
        };
      };
      d.window.location.search = '';
    });
    clearModules();
    require(SRC('main.js'));
    const app = global.window.__shootduck;

    check('启动成功并暴露调试入口', !!app);
    check('装配齐全（视口 / 存档 / 音频 / 精灵 / 背景 / HUD / UI / 排行榜 / 场景）',
      !!app.vp && !!app.save && !!app.audio && !!app.sprites && !!app.bg && !!app.hud && !!app.ui && !!app.rank && !!app.scenes);
    check('选用 web 适配器', app.platform.name === 'web');
    check('配置表校验通过并注入 app', app.tables === tables);
    check('画布尺寸 = 视口设备像素尺寸', app.canvas.width === app.vp.W && app.canvas.height === app.vp.H, {
      canvas: [app.canvas.width, app.canvas.height],
      vp: [app.vp.W, app.vp.H]
    });
    check('默认进入标题页', app.scenes.top() && typeof app.scenes.top().draw === 'function' && !app.debugSession);
    check('场景工厂齐全（title / play / result / rank）',
      ['title', 'play', 'result', 'rank'].every((k) => typeof app.go[k] === 'function'));
    check('newSession 可创建对局', app.newSession('A', 1).mode.id === 'A');
    check('主循环已启动（已排队一帧）', typeof dom.window._frame === 'function');

    // 驱动主循环：标题页 update/draw 不抛错
    let threw = false;
    try {
      dom.window._frame(1000);
      dom.window._frame(1017);
      dom.window._frame(1034);
    } catch (e) {
      threw = true;
      console.log('    异常：', e && e.stack);
    }
    check('主循环驱动标题页不抛错', !threw);
    check('渲染确实发生（画布上下文有绘制记录）', app.ctx.rects.length > 0 || app.ctx.fills > 0);

    // 触摸接线：首次触摸解锁音频
    check('首次触摸前音频未解锁', audioResumed === 0);
    app.canvas.dispatch('pointerdown', { clientX: 10, clientY: 10, preventDefault() {} });
    check('首次触摸解锁音频', audioResumed >= 1);

    // 触摸进入对局
    const btns = [];
    const orig = app.ui.button;
    app.ui.button = (c, b, now) => {
      btns.push(b);
      return orig(c, b, now);
    };
    app.scenes.top().draw(app.ctx);
    app.ui.button = orig;
    const modeA = btns.find((b) => b.id === 'mode' && b.mode === 'A');
    app.canvas.dispatch('pointerdown', { clientX: modeA.x + 5, clientY: modeA.y + 5, preventDefault() {} });
    check('触摸模式按钮进入对局', !!app.debugSession && app.debugSession.mode.id === 'A');
    const f0 = app.debugSession.frame;
    dom.window._frame(2000);
    dom.window._frame(2017);
    dom.window._frame(2034);
    check('对局逻辑帧被主循环推进', app.debugSession.frame > f0, { f0, now: app.debugSession.frame });

    // 窗口尺寸变化 → 重排
    const W0 = app.vp.W;
    dom.window.innerWidth = 667;
    dom.window.innerHeight = 375;
    dom.window.devicePixelRatio = 2;
    dom.window.dispatch('resize');
    check('窗口变化后视口重算', app.vp.W !== W0 && app.vp.W === Math.round(667 * 2), { W0, W: app.vp.W });
    check('画布尺寸同步更新', app.canvas.width === app.vp.W && app.canvas.height === app.vp.H);

    // 前后台切换
    dom.document.hidden = true;
    dom.document.dispatch('visibilitychange');
    check('切后台挂起音频', audioSuspended === 1, audioSuspended);
    dom.document.hidden = false;
    dom.document.dispatch('visibilitychange');
    check('回前台恢复音频', audioResumed >= 2, audioResumed);
  }

  // ---------- 2. 启动参数路由 ----------
  section('2. 启动参数路由');
  {
    delete global.wx;
    installDom((d) => {
      d.window.location.search = '?scene=play&mode=B&seed=7';
    });
    clearModules();
    require(SRC('main.js'));
    let app = global.window.__shootduck;
    check('scene=play&mode=B&seed=7 直接进入对局', !!app.debugSession && app.debugSession.mode.id === 'B' && app.debugSession.seed === 7, app.debugSession && app.debugSession.mode);

    installDom((d) => {
      d.window.location.search = '?scene=play&mode=A';
    });
    clearModules();
    require(SRC('main.js'));
    app = global.window.__shootduck;
    check('只给 mode 不给 seed 时随机种子', !!app.debugSession && app.debugSession.mode.id === 'A' && app.debugSession.seed > 0);

    installDom((d) => {
      d.window.location.search = '?scene=rank';
    });
    clearModules();
    require(SRC('main.js'));
    app = global.window.__shootduck;
    check('scene=rank 时标题页上压排行榜', !app.debugSession && app.scenes.top() && typeof app.scenes.top().onMove === 'function');

    installDom((d) => {
      d.window.location.search = '?scene=play&mode=Z';
    });
    clearModules();
    let threw = false;
    const errLog = [];
    const origErr = console.error;
    console.error = (...a) => errLog.push(a);
    try {
      require(SRC('main.js'));
    } catch (e) {
      threw = true;
    }
    console.error = origErr;
    check('非法模式不会让启动崩溃（有兜底提示）', !threw && errLog.length > 0, errLog.length);
  }

  // ---------- 3. 微信端启动 ----------
  section('3. 微信端冷启动（platform = wx）');
  {
    const wx = makeWx();
    global.wx = wx;
    let raf = null;
    global.requestAnimationFrame = (cb) => {
      raf = cb;
      return 1;
    };
    global.cancelAnimationFrame = () => {
      raf = null;
    };
    installDom();
    clearModules();
    require(SRC('main.js'));

    check('选用 wx 适配器（精灵烘焙走 wx.createCanvas）', called(wx, 'createCanvas').length > 0);
    check('微信端不暴露 web 调试入口', global.window.__shootduck === undefined);
    check('初始化云开发', called(wx, 'cloud.init').length === 1 && called(wx, 'cloud.init')[0][1].traceUser === true);
    check('开启分享菜单', called(wx, 'showShareMenu').length === 1);
    check('设置屏幕常亮', called(wx, 'keepScreenOn').length === 1 && called(wx, 'keepScreenOn')[0][1].keepScreenOn === true);
    check('注册触摸 / 窗口变化 / 前后台回调',
      typeof wx._touch.start === 'function' && typeof wx._touch.move === 'function' && typeof wx._touch.end === 'function' &&
        typeof wx._resize === 'function' && typeof wx._show === 'function' && typeof wx._hide === 'function');
    check('主循环已排队一帧', typeof raf === 'function');
    check('画布尺寸按微信窗口信息设置', wx._canvas.width === Math.round(844 * 3) && wx._canvas.height === Math.round(390 * 3), {
      w: wx._canvas.width,
      h: wx._canvas.height
    });

    // 驱动一帧：标题页渲染
    let threw = false;
    try {
      raf(1000);
      raf(1017);
    } catch (e) {
      threw = true;
      console.log('    异常：', e && e.stack);
    }
    check('微信端主循环渲染不抛错', !threw && wx._canvas._ctx.rects.length > 0);

    // 触摸 → 标题页静音按钮（按文案定位按钮中心，验证 触摸 → 场景 → 存档 整条链路）
    const muteLabel = wx._canvas._ctx.texts.find((t) => t.text === tables.text.btn.mute);
    check('标题页绘制了静音按钮文案', !!muteLabel);
    wx._touch.start({ changedTouches: [{ clientX: muteLabel.x, clientY: muteLabel.y }] });
    check('微信触摸 → 场景 → 静音 → 写入存档（端到端）',
      called(wx, 'setStorageSync').some((c) => c[1] === tables.global.storage.mute && c[2] === '1'),
      called(wx, 'setStorageSync'));

    // 前后台
    wx._hide({});
    wx._show({});
    check('前后台回调被触发（音频挂起 / 恢复 + 丢弃时间差）', called(wx, 'audio.suspend').length === 1 && called(wx, 'audio.resume').length >= 1);

    // 窗口变化
    const wBefore = wx._canvas.width;
    wx._info = { windowWidth: 667, windowHeight: 375, pixelRatio: 2, safeArea: null };
    wx._resize({ size: { windowWidth: 667, windowHeight: 375 } });
    check('窗口变化后画布按新尺寸重设', wx._canvas.width === Math.round(667 * 2) && wx._canvas.width !== wBefore, {
      before: wBefore,
      after: wx._canvas.width
    });

    delete global.wx;
  }

  // ---------- 4. 启动失败兜底 ----------
  section('4. 启动失败兜底（showFatal）');
  {
    delete global.wx;
    installDom((d) => {
      d.document.createElement = () => {
        throw new Error('模拟 DOM 不可用');
      };
    });
    clearModules();
    const errLog = [];
    const origErr = console.error;
    console.error = (...a) => errLog.push(a);
    let threw = false;
    try {
      require(SRC('main.js'));
    } catch (e) {
      threw = true;
    }
    console.error = origErr;
    check('启动失败不把异常抛到模块外', !threw);
    check('失败时通过 console.error 记录原因', errLog.length > 0 && String(errLog[0][0]).indexOf('模拟 DOM 不可用') >= 0, errLog.length && String(errLog[0][0]));
    check('失败后不暴露半成品 app', global.window.__shootduck === undefined);
  }

  console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
