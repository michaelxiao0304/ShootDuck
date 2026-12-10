#!/usr/bin/env node
'use strict';

/**
 * 平台适配层 / 存档 / 配置加载 / 随机数 自测（Node，不需要微信环境）。
 *
 * 覆盖：
 * - platform/index.js：按环境选择 wx / web 适配器
 * - platform/web.js：画布、触摸、窗口信息、安全区、存档、音频、URL 参数、降级路径
 * - platform/wx.js：全部官方 API 的包装与失败降级（用 mock wx，不发真实请求）
 * - save/store.js：最高分读写、损坏存档兜底、存储异常不影响主流程
 * - config/index.js + validator.js：启动即校验、关键规则锁定
 * - core/rng.js：确定性、取值范围、分布
 *
 * 用法：node tools/test-platform.js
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

const SRC = (rel) => path.join(ROOT, 'game', 'src', rel);
function fresh(rel) {
  const abs = SRC(rel);
  delete require.cache[require.resolve(abs)];
  return require(abs);
}

let dom = makeDom();
function installDom(d) {
  dom = d || makeDom();
  global.window = dom.window;
  global.document = dom.document;
  // Node 22 自带只读的 global.navigator，必须用 defineProperty 覆盖
  Object.defineProperty(global, 'navigator', {
    value: dom.navigator,
    configurable: true,
    writable: true
  });
}
installDom();

/**
 * mock wx：记录所有调用，便于断言参数与降级。
 * 刻意不提供 wx.getCanvas —— 小游戏基础库没有这个 API，
 * 留着它会让「用不存在的 API 做平台探测」这类缺陷在单测里蒙混过关。
 * createCanvas 按官方语义模拟：首次调用返回上屏画布，之后都是离屏画布。
 */
function makeWx(over) {
  const calls = [];
  const screen = makeCanvas(300, 150);
  let created = 0;
  const wx = {
    _calls: calls,
    _screen: screen,
    createCanvas() {
      calls.push(['createCanvas']);
      created++;
      // 首次调用 = 上屏画布；之后 = 离屏画布（与官方文档一致）
      return created === 1 ? screen : makeCanvas(1, 1);
    },
    getWindowInfo() {
      calls.push(['getWindowInfo']);
      return {
        windowWidth: 844,
        windowHeight: 390,
        pixelRatio: 3,
        safeArea: { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }
      };
    },
    getSystemInfoSync() {
      calls.push(['getSystemInfoSync']);
      return { windowWidth: 667, windowHeight: 375, pixelRatio: 2, platform: 'android' };
    },
    getMenuButtonBoundingClientRect() {
      calls.push(['getMenuButtonRect']);
      return { left: 760, right: 827, top: 175, bottom: 215, width: 67, height: 40 };
    },
    getDeviceInfo() {
      calls.push(['getDeviceInfo']);
      return { platform: 'ios' };
    },
    onTouchStart(cb) {
      this._ts = cb;
    },
    onTouchMove(cb) {
      this._tm = cb;
    },
    onTouchEnd(cb) {
      this._te = cb;
    },
    onWindowResize(cb) {
      this._rs = cb;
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
    getStorageSync(k) {
      calls.push(['getStorageSync', k]);
      return 'v-' + k;
    },
    setStorageSync(k, v) {
      calls.push(['setStorageSync', k, v]);
    },
    createWebAudioContext() {
      calls.push(['createWebAudioContext']);
      return { tag: 'webaudio' };
    },
    cloud: {
      init(o) {
        calls.push(['cloud.init', o]);
      },
      callFunction(o) {
        calls.push(['callFunction', o]);
        return Promise.resolve({ result: { ok: true, echo: o.data } });
      }
    },
    getOpenDataContext() {
      calls.push(['getOpenDataContext']);
      return {
        postMessage(m) {
          calls.push(['postMessage', m]);
        }
      };
    },
    getSharedCanvas() {
      calls.push(['getSharedCanvas']);
      return makeCanvas(10, 10);
    },
    authorize(o) {
      calls.push(['authorize', o]);
      if (o && o.success) o.success();
    },
    shareAppMessage(p) {
      calls.push(['share', p]);
    },
    showShareMenu(o) {
      calls.push(['showShareMenu', o]);
    },
    getLaunchOptionsSync() {
      calls.push(['getLaunchOptionsSync']);
      return { scene: 1001, query: { from: 'test' } };
    },
    setKeepScreenOn(o) {
      calls.push(['keepScreenOn', o]);
    }
  };
  return Object.assign(wx, over || {});
}

function called(wx, name) {
  return wx._calls.filter((c) => c[0] === name);
}

async function main() {
  // ---------- 1. 平台选择 ----------
  section('1. 平台适配器选择（platform/index.js）');
  {
    delete global.wx;
    let p = fresh('platform/index.js');
    check('无 wx 时选用 web 适配器', p.name === 'web', p.name);

    global.wx = makeWx();
    p = fresh('platform/index.js');
    check('有 wx.createCanvas 时选用 wx 适配器', p.name === 'wx', p.name);

    global.wx = {}; // 有 wx 但没有 createCanvas
    p = fresh('platform/index.js');
    check('wx 缺少 createCanvas 时退回 web', p.name === 'web', p.name);

    // 回归：小游戏没有 wx.getCanvas，探测条件不能依赖它
    global.wx = { getCanvas() {} };
    p = fresh('platform/index.js');
    check('只有 wx.getCanvas（不存在的 API）时退回 web', p.name === 'web', p.name);
    delete global.wx;
  }

  // ---------- 2. web 适配器 ----------
  section('2. web 适配器（platform/web.js）');
  {
    installDom(makeDom());
    const p = fresh('platform/web.js');

    check('name = web', p.name === 'web');
    const c1 = p.getCanvas();
    const c2 = p.getCanvas();
    check('getCanvas 首次创建并缓存同一实例', c1 === c2 && c1.tagName === 'CANVAS');
    check('画布被挂到 body', dom.body.children.indexOf(c1) >= 0);

    dom.body.children.length = 0; // 清掉上一步自动创建的画布，模拟"页面上已有 #game"
    const pre = makeCanvas(0, 0);
    pre.id = 'game';
    dom.body.appendChild(pre);
    installDom(dom);
    const p2 = fresh('platform/web.js');
    check('页面上已有 #game 时直接复用，不重复创建', p2.getCanvas() === pre && dom.body.children.length === 1);

    const off = p.createOffscreenCanvas(64, 32);
    check('createOffscreenCanvas 尺寸正确', off.width === 64 && off.height === 32);

    check('requestFrame 走 requestAnimationFrame', p.requestFrame(() => {}) === 7 && dom.window._frame !== null);
    p.cancelFrame(7);
    check('cancelFrame 清掉回调', dom.window._frame === null);
    check('now() 返回时间戳', typeof p.now() === 'number' && p.now() > 0);
    check('setTimeout / setInterval 返回句柄', p.setTimeout(() => {}, 10) === 11 && p.setInterval(() => {}, 10) === 12);
    p.clearTimeout(11);
    p.clearInterval(12);

    const info = p.getWindowInfo();
    check('getWindowInfo 返回窗口尺寸与 DPR', info.windowWidth === 844 && info.windowHeight === 390 && info.pixelRatio === 3);
    check('getWindowInfo 带 safeArea（四个方向 + 宽高）',
      info.safeArea && info.safeArea.left === 0 && info.safeArea.right === 844 && info.safeArea.width === 844);
    check('getMenuButtonRect 返回 null（网页无胶囊）', p.getMenuButtonRect() === null);
    check('getDevicePlatform = web', p.getDevicePlatform() === 'web');

    // 安全区读取：模拟刘海屏
    dom.window.getComputedStyle = () => ({
      paddingLeft: '44px',
      paddingRight: '0px',
      paddingTop: '0px',
      paddingBottom: '21px'
    });
    const sa = p.getWindowInfo().safeArea;
    check('安全区来自 CSS env() 探针', sa.left === 44 && sa.bottom === 390 - 21 && sa.height === 390 - 21, sa);

    // 触摸
    const got = [];
    p.onTouchStart((pt) => got.push(['start', pt]));
    p.onTouchMove((pt) => got.push(['move', pt]));
    p.onTouchEnd((pt) => got.push(['end', pt]));
    let prevented = 0;
    const ev = { clientX: 12, clientY: 34, preventDefault: () => prevented++ };
    c1.dispatch('pointerdown', ev);
    c1.dispatch('pointermove', ev);
    c1.dispatch('pointerup', ev);
    check('pointer 事件转成 {x, y}', got.length === 3 && got[0][1].x === 12 && got[0][1].y === 34, got);
    check('触摸回调里调用了 preventDefault', prevented === 3);

    // 窗口尺寸 / 前后台
    let resized = 0;
    let shown = 0;
    let hidden = 0;
    p.onWindowResize(() => resized++);
    p.onShow(() => shown++);
    p.onHide(() => hidden++);
    dom.window.dispatch('resize');
    check('onWindowResize 被触发', resized === 1);
    dom.document.hidden = true;
    dom.document.dispatch('visibilitychange');
    dom.document.hidden = false;
    dom.document.dispatch('visibilitychange');
    check('切后台 / 回前台分别触发 onHide / onShow', hidden === 1 && shown === 1, { hidden, shown });

    // 震动
    let vib = 0;
    dom.navigator.vibrate = (ms) => {
      vib = ms;
    };
    p.vibrateShort();
    check('vibrateShort 调用 navigator.vibrate(15)', vib === 15);
    dom.navigator.vibrate = () => {
      throw new Error('不支持');
    };
    let threw = false;
    try {
      p.vibrateShort();
    } catch (e) {
      threw = true;
    }
    check('navigator.vibrate 抛错时静默降级', !threw);

    // 存档
    check('getStorageSync 未写入时返回 null', p.getStorageSync('nope') === null);
    p.setStorageSync('k', 123);
    check('setStorageSync 写入后能读回（字符串）', p.getStorageSync('k') === '123');
    dom.storage.getItem = () => {
      throw new Error('隐私模式禁用');
    };
    check('localStorage 抛错时返回 null', p.getStorageSync('k') === null);
    dom.storage.setItem = () => {
      throw new Error('配额已满');
    };
    threw = false;
    try {
      p.setStorageSync('k', 1);
    } catch (e) {
      threw = true;
    }
    check('setStorageSync 失败不抛错', !threw);

    // 音频
    class FakeAC {
      constructor() {
        this.tag = 'ac';
      }
    }
    dom.window.AudioContext = FakeAC;
    check('createAudioContext 使用 window.AudioContext', p.createAudioContext() instanceof FakeAC);
    dom.window.AudioContext = null;
    dom.window.webkitAudioContext = FakeAC;
    check('回退到 webkitAudioContext', p.createAudioContext() instanceof FakeAC);
    dom.window.webkitAudioContext = null;
    check('都不存在时返回 null', p.createAudioContext() === null);

    // 云 / 开放数据 / 授权 / 分享
    check('initCloud 返回 false（网页不直连云）', p.initCloud() === false);
    let rejected = null;
    await p.callFunction('rank', {}).catch((e) => {
      rejected = e;
    });
    check('callFunction 明确拒绝并说明原因', !!rejected && /mockCloud/.test(rejected.message), rejected && rejected.message);
    check('getOpenData 返回 null', p.getOpenData() === null);
    check('authorize 直接 resolve(true)', (await p.authorize('scope.X')) === true);
    check('share / showShareMenu / keepScreenOn 不抛错', (() => {
      try {
        p.share({});
        p.showShareMenu();
        p.keepScreenOn();
        return true;
      } catch (e) {
        return false;
      }
    })());

    // 启动参数
    dom.window.location.search = '?scene=play&mode=B&seed=7&name=%E6%89%93%E9%B8%AD%E5%AD%90&flag';
    const q = p.getLaunchOptions().query;
    check('getLaunchOptions 解析 query（含 URL 解码与无值参数）',
      q.scene === 'play' && q.mode === 'B' && q.seed === '7' && q.name === '打鸭子' && q.flag === '', q);
    dom.window.location.search = '';
    check('空 query 返回空对象', Object.keys(p.getLaunchOptions().query).length === 0);
  }

  // ---------- 3. wx 适配器 ----------
  section('3. wx 适配器（platform/wx.js，全部用 mock wx）');
  {
    global.requestAnimationFrame = (cb) => {
      global.__raf = cb;
      return 5;
    };
    global.cancelAnimationFrame = () => {
      global.__raf = null;
    };

    let wx = makeWx();
    global.wx = wx;
    let p = fresh('platform/wx.js');

    check('name = wx', p.name === 'wx');
    const main1 = p.getCanvas();
    const main2 = p.getCanvas();
    check('getCanvas 用 wx.createCanvas 且缓存同一上屏画布', main1 === wx._screen && main1 === main2 && called(wx, 'createCanvas').length === 1);
    const oc = p.createOffscreenCanvas(40, 20);
    check('createOffscreenCanvas 拿到离屏画布并设置尺寸', oc !== wx._screen && oc.width === 40 && oc.height === 20);
    check('离屏画布不会抢走上屏画布', p.getCanvas() === wx._screen);
    check('requestFrame / cancelFrame 走全局 rAF', p.requestFrame(() => {}) === 5 && !!global.__raf && (p.cancelFrame(5), global.__raf === null));

    const info = p.getWindowInfo();
    check('getWindowInfo 优先用 wx.getWindowInfo', called(wx, 'getWindowInfo').length === 1 && info.windowWidth === 844 && info.pixelRatio === 3);
    check('safeArea 原样透传', info.safeArea && info.safeArea.right === 844);
    const cap = p.getMenuButtonRect();
    check('getMenuButtonRect 转发胶囊矩形', cap && cap.left === 760 && cap.width === 67);
    check('getDevicePlatform 优先用 wx.getDeviceInfo', p.getDevicePlatform() === 'ios');

    // 触摸：changedTouches 优先
    const got = [];
    p.onTouchStart((pt) => got.push(['start', pt]));
    p.onTouchMove((pt) => got.push(['move', pt]));
    p.onTouchEnd((pt) => got.push(['end', pt]));
    wx._ts({ changedTouches: [{ clientX: 11, clientY: 22 }], touches: [{ clientX: 99, clientY: 99 }] });
    wx._tm({ touches: [{ clientX: 33, clientY: 44 }] });
    wx._te({});
    check('触摸取 changedTouches[0]，其次 touches[0]', got.length === 2 && got[0][1].x === 11 && got[1][1].y === 44, got);
    check('没有任何触摸点时不回调', got.length === 2);

    let resized = 0;
    p.onWindowResize(() => resized++);
    wx._rs({ size: {} });
    check('onWindowResize 注册到 wx.onWindowResize', resized === 1);
    let shown = 0;
    let hidden = 0;
    p.onShow(() => shown++);
    p.onHide(() => hidden++);
    wx._show({});
    wx._hide({});
    check('onShow / onHide 转发', shown === 1 && hidden === 1);

    p.vibrateShort();
    const vib = called(wx, 'vibrateShort')[0];
    check('vibrateShort 用 light 强度', vib && vib[1].type === 'light');

    check('getStorageSync 转发', p.getStorageSync('k') === 'v-k');
    p.setStorageSync('k', 'v');
    check('setStorageSync 转发', called(wx, 'setStorageSync')[0][2] === 'v');
    check('createAudioContext 用 wx.createWebAudioContext', p.createAudioContext().tag === 'webaudio');

    // 云开发
    check('initCloud 返回 true', p.initCloud('env-1') === true);
    const initCall = called(wx, 'cloud.init')[0][1];
    check('cloud.init 带 traceUser 与 env', initCall.traceUser === true && initCall.env === 'env-1', initCall);
    p.initCloud();
    check('不传 env 时不带 env 字段', !('env' in called(wx, 'cloud.init')[1][1]));
    const res = await p.callFunction('rank', { action: 'list' });
    check('callFunction 返回 res.result', res.ok === true && res.echo.action === 'list');
    check('callFunction 参数为 { name, data }', called(wx, 'callFunction')[0][1].name === 'rank');

    // 开放数据域
    const od = p.getOpenData();
    check('getOpenData 返回 postMessage / getSharedCanvas 桥', od && typeof od.postMessage === 'function' && typeof od.getSharedCanvas === 'function');
    od.postMessage({ cmd: 'show', width: 100 });
    check('postMessage 转发到开放数据域', called(wx, 'postMessage')[0][1].cmd === 'show');
    check('getSharedCanvas 转发 wx.getSharedCanvas', od.getSharedCanvas().width === 10);

    // 授权
    check('authorize 成功 resolve(true)', (await p.authorize('scope.WxFriendInteraction')) === true);
    check('authorize 传入 scope', called(wx, 'authorize')[0][1].scope === 'scope.WxFriendInteraction');

    // 分享 / 常亮 / 启动参数
    p.share({ title: 't' });
    check('share 转发 wx.shareAppMessage', called(wx, 'share')[0][1].title === 't');
    p.showShareMenu();
    check('showShareMenu 只开 shareAppMessage', called(wx, 'showShareMenu')[0][1].menus[0] === 'shareAppMessage');
    p.keepScreenOn();
    check('keepScreenOn 置 true', called(wx, 'keepScreenOn')[0][1].keepScreenOn === true);
    const lo = p.getLaunchOptions();
    check('getLaunchOptions 转发', lo.scene === 1001 && lo.query.from === 'test');

    // ---- 降级路径 ----
    wx = makeWx({ getWindowInfo: undefined });
    global.wx = wx;
    p = fresh('platform/wx.js');
    const fb = p.getWindowInfo();
    check('无 getWindowInfo 时回退 getSystemInfoSync', fb.windowWidth === 667 && called(wx, 'getSystemInfoSync').length >= 1);

    wx = makeWx({
      getWindowInfo: () => ({ windowWidth: 800, windowHeight: 360 }),
      getMenuButtonBoundingClientRect: () => {
        throw new Error('不支持');
      },
      getDeviceInfo: undefined,
      getSystemInfoSync: () => {
        throw new Error('失败');
      },
      createWebAudioContext: undefined,
      onWindowResize: undefined,
      vibrateShort: () => {
        throw new Error('iOS 无效');
      },
      getStorageSync: () => {
        throw new Error('读取失败');
      },
      setStorageSync: () => {
        throw new Error('写入失败');
      },
      shareAppMessage: () => {
        throw new Error('失败');
      },
      showShareMenu: () => {
        throw new Error('失败');
      },
      getLaunchOptionsSync: () => {
        throw new Error('失败');
      },
      setKeepScreenOn: () => {
        throw new Error('失败');
      }
    });
    delete wx.cloud;
    delete wx.getOpenDataContext;
    global.wx = wx;
    p = fresh('platform/wx.js');

    const fb2 = p.getWindowInfo();
    check('safeArea 缺失时为 null，pixelRatio 缺省为 1', fb2.safeArea === null && fb2.pixelRatio === 1, fb2);
    check('胶囊接口抛错时返回 null', p.getMenuButtonRect() === null);
    check('设备信息都不可用时返回 unknown', p.getDevicePlatform() === 'unknown');
    check('无 createWebAudioContext 时返回 null', p.createAudioContext() === null);
    check('无 wx.cloud 时 initCloud 返回 false', p.initCloud() === false);
    check('无开放数据域接口时 getOpenData 返回 null', p.getOpenData() === null);
    check('getStorageSync 抛错返回 null', p.getStorageSync('k') === null);
    check('getLaunchOptionsSync 抛错返回 {}', Object.keys(p.getLaunchOptions()).length === 0);

    const safe = (fn) => {
      try {
        fn();
        return true;
      } catch (e) {
        return false;
      }
    };
    check('onWindowResize / vibrateShort / setStorageSync / share / showShareMenu / keepScreenOn 失败均静默降级',
      safe(() => p.onWindowResize(() => {})) &&
        safe(() => p.vibrateShort()) &&
        safe(() => p.setStorageSync('k', 'v')) &&
        safe(() => p.share({})) &&
        safe(() => p.showShareMenu()) &&
        safe(() => p.keepScreenOn()));

    // 授权失败
    wx = makeWx({
      authorize(o) {
        if (o && o.fail) o.fail();
      }
    });
    global.wx = wx;
    p = fresh('platform/wx.js');
    check('authorize 失败 resolve(false)，不抛错', (await p.authorize('scope.X')) === false);

    delete global.wx;
  }

  // ---------- 4. 存档 ----------
  section('4. 本地存档（save/store.js）');
  {
    const tables = require(SRC('generated/tables.js'));
    const { createSave } = require(SRC('save/store.js'));
    const mem = {};
    const platform = {
      getStorageSync: (k) => (k in mem ? mem[k] : null),
      setStorageSync: (k, v) => {
        mem[k] = String(v);
      }
    };
    const save = createSave(platform, tables);

    check('键名来自配置表', save.keys.best === tables.global.storage.best && save.keys.mute === tables.global.storage.mute);
    check('未存档时最高分为 0', save.best('A') === 0 && save.best('B') === 0);
    check('首次提交返回 true（刷新纪录）', save.submitBest('A', 5000) === true);
    check('最高分被写入', save.best('A') === 5000);
    check('更低分不覆盖且返回 false', save.submitBest('A', 3000) === false && save.best('A') === 5000);
    check('同分不算刷新', save.submitBest('A', 5000) === false);
    check('更高分覆盖并返回 true', save.submitBest('A', 8000) === true && save.best('A') === 8000);
    check('各模式互不影响', save.submitBest('B', 1200) === true && save.best('A') === 8000 && save.best('B') === 1200);
    check('存档内容是 JSON 字符串', JSON.parse(mem[save.keys.best]).A === 8000);

    // 损坏存档
    mem[save.keys.best] = '{坏掉的 JSON';
    check('存档损坏时最高分降级为 0，不抛错', save.best('A') === 0);
    check('存档损坏后仍可正常写入', save.submitBest('A', 100) === true && save.best('A') === 100);
    mem[save.keys.best] = 'null';
    check('存档为 null 时降级为空对象', save.best('A') === 0);

    // 存储异常
    const broken = createSave(
      {
        getStorageSync: () => {
          throw new Error('读取失败');
        },
        setStorageSync: () => {
          throw new Error('写入失败');
        }
      },
      tables
    );
    let threw = false;
    let r = null;
    try {
      r = broken.submitBest('A', 999);
    } catch (e) {
      threw = true;
    }
    check('存储抛错时不抛异常，提交仍返回 true（不影响主流程）', !threw && r === true);
    check('存储抛错时读取降级为 0', broken.best('A') === 0);
    check('get / set 透传平台接口', (() => {
      const p2 = { getStorageSync: () => 'x', setStorageSync: () => {} };
      const s2 = createSave(p2, tables);
      return s2.get('any') === 'x';
    })());
  }

  // ---------- 5. 配置加载与校验 ----------
  section('5. 配置加载（config/index.js）与校验规则');
  {
    const cfg = require(SRC('config/index.js'));
    const { validateTables } = require(SRC('config/validator.js'));
    const tables = cfg.loadTables();

    check('loadTables 通过校验并返回表', !!tables && tables.global.core.w === 256 && tables.global.core.h === 240);
    check('导出的 tables 与 loadTables 同一引用', cfg.tables === tables);
    check('九张表齐全', ['global', 'round', 'score', 'target', 'mode', 'ui', 'text', 'rank', 'audio'].every((n) => !!tables[n]));
    check('正式表零错误', validateTables(tables).length === 0);

    const clone = () => JSON.parse(JSON.stringify(tables));
    const bad = (mut) => {
      const t = clone();
      mut(t);
      return validateTables(t).length > 0;
    };
    check('缺 global 表被检出', validateTables(null).length > 0 && validateTables({}).length > 0);
    check('core 尺寸非法被检出', bad((t) => (t.global.core.w = 0)));
    check('maxRounds 非法被检出', bad((t) => (t.global.session.maxRounds = 0)));
    check('targetsPerRound 非法被检出', bad((t) => (t.global.session.targetsPerRound = 0)));
    check('field 缺字段被检出', bad((t) => delete t.global.field.grassTopY));
    check('loop 缺字段被检出', bad((t) => delete t.global.loop.stepHz));
    check('storage 缺键名被检出', bad((t) => delete t.global.storage.mute));
    check('缺 round.rows 被检出', bad((t) => (t.round.rows = null)));
    check('id 重复被检出', bad((t) => t.round.rows.push(Object.assign({}, t.round.rows[0]))));
    check('passLine 越界被检出', bad((t) => (t.round.rows[0].passLine = 99)));
    check('speedLevel 非正整数被检出', bad((t) => (t.round.rows[0].speedLevel = 0)));
    check('区间不连续被检出', bad((t) => (t.round.rows[1].roundFrom = t.round.rows[1].roundFrom + 1)));
    check('区间未覆盖到 maxRounds 被检出', bad((t) => (t.round.rows[t.round.rows.length - 1].roundTo = 50)));
    check('hitBox 非法被检出', bad((t) => (t.target.rows[0].hitBox.w = 0)));
    check('hitPad 负数被检出', bad((t) => (t.target.rows[0].hitPad = -1)));
    check('hitFreezeFrames 非法被检出', bad((t) => (t.target.rows[0].hitFreezeFrames = -1)));
    check('colors.body 缺失被检出', bad((t) => delete t.target.rows[0].colors.body));
    check('鸭子速度档长度不符被检出', bad((t) => t.target.rows[0].speed.pop()));
    check('速度档含非正数被检出', bad((t) => (t.target.rows[0].speed[0] = 0)));
    check('escapeSpeedMul / fallSpeed 非法被检出', bad((t) => (t.target.rows[0].escapeSpeedMul = 0)) && bad((t) => (t.target.rows[0].fallSpeed = -1)));
    check('fallsOnHit 非布尔被检出', bad((t) => (t.target.rows[0].fallsOnHit = 'yes')));
    check('鸭子缺 wing / beak 被检出', bad((t) => delete t.target.rows[0].colors.wing) && bad((t) => delete t.target.rows[0].colors.beak));
    check('kind 非法被检出', bad((t) => (t.target.rows[0].kind = 'bird')));
    check('spawn 引用不存在的鸭子被检出', bad((t) => t.target.spawn.duckTypeIds.push('ghost')));
    check('spawn.duckTypeIds 缺失被检出', bad((t) => (t.target.spawn.duckTypeIds = [])));
    check('clayTypeId 引用错误被检出', bad((t) => (t.target.spawn.clayTypeId = 'black')));
    check('泥鸽 lifeFrames 长度不符被检出', bad((t) => t.target.rows.find((r) => r.kind === 'clay').lifeFrames.pop()));
    check('泥鸽 minScale 越界被检出', bad((t) => (t.target.rows.find((r) => r.kind === 'clay').minScale = 1.5)));
    check('spawnDirIds 引用不存在方向被检出', bad((t) => t.global.field.spawnDirIds.push('UP')));
    check('escapeDirIds 缺失被检出', bad((t) => (t.global.field.escapeDirIds = [])));
    check('target.dirs dx 非数值被检出', bad((t) => (t.target.dirs[0].dx = 'x')));
    check('缺 score 表被检出', bad((t) => delete t.score));
    check('score.duck 缺分值被检出', bad((t) => delete t.score.duck[0].points.black));
    check('score.clay 分值非法被检出', bad((t) => (t.score.clay[0].clayPoints = 0)));
    check('score.perfect 奖励非法被检出', bad((t) => (t.score.perfect[0].bonus = -1)));
    check('mode 每轮目标数不符被检出', bad((t) => (t.mode.rows[0].groupsPerRound = 3)));
    check('mode 字段非法被检出',
      bad((t) => (t.mode.rows[0].shotsPerGroup = 0)) &&
        bad((t) => (t.mode.rows[0].targetKind = 'fish')) &&
        bad((t) => (t.mode.rows[0].hasDog = 1)));
    check('text.modeName 缺模式文案被检出', bad((t) => delete t.text.modeName.A));
    check('ui 表缺字段被检出', bad((t) => delete t.ui.hud));
    check('缺 ui.escape 被检出', bad((t) => delete t.ui.escape));
    check('ui.escape 数值非法被检出',
      bad((t) => (t.ui.escape.tipFrames = 0)) &&
        bad((t) => (t.ui.escape.tipFontPx = 1.5)) &&
        bad((t) => (t.ui.escape.featherFall = 0)) &&
        bad((t) => (t.ui.escape.featherSpread = -1)) &&
        bad((t) => (t.ui.escape.featherFrames = 0)) &&
        bad((t) => (t.ui.escape.tipFadeFrames = t.ui.escape.tipFrames + 1)));
    check('缺 text.escapeTips 被检出', bad((t) => delete t.text.escapeTips));
    check('text.escapeTips 为空数组被检出', bad((t) => (t.text.escapeTips = [])));
    check('text.escapeTips 含非字符串被检出', bad((t) => (t.text.escapeTips = ['ok', 1])));
    check('text 表缺字段被检出', bad((t) => delete t.text.btn));
    check('rank 表缺字段被检出', bad((t) => delete t.rank.storageKey));
    check('audio 表缺字段被检出', bad((t) => delete t.audio.bgm.pattern));
  }

  // ---------- 6. 随机数 ----------
  section('6. 确定性随机数（core/rng.js）');
  {
    const { createRng } = require(SRC('core/rng.js'));
    const a = createRng(12345);
    const b = createRng(12345);
    const c = createRng(54321);

    const sa = [];
    const sb = [];
    for (let i = 0; i < 200; i++) {
      sa.push(a.next());
      sb.push(b.next());
    }
    check('同种子序列完全一致', sa.every((v, i) => v === sb[i]));
    const sc = [];
    for (let i = 0; i < 200; i++) sc.push(c.next());
    check('不同种子序列不同', sc.some((v, i) => v !== sa[i]));
    check('next() 落在 [0,1)', sa.every((v) => v >= 0 && v < 1));

    const r = createRng(7);
    let intOk = true;
    let rangeOk = true;
    for (let i = 0; i < 2000; i++) {
      const n = r.int(5);
      if (!(Number.isInteger(n) && n >= 0 && n < 5)) intOk = false;
      const v = r.range(10, 20);
      if (!(v >= 10 && v < 20)) rangeOk = false;
    }
    check('int(n) 返回 [0,n) 整数', intOk);
    check('range(min,max) 落在区间内', rangeOk);

    const p = createRng(3);
    const arr = ['a', 'b', 'c'];
    const picked = new Set();
    for (let i = 0; i < 300; i++) picked.add(p.pick(arr));
    check('pick 只返回数组内元素且三种都出现过', [...picked].every((v) => arr.includes(v)) && picked.size === 3, [...picked]);

    const mean = sa.reduce((s, v) => s + v, 0) / sa.length;
    check('分布大致均匀（200 个样本均值在 0.35~0.65）', mean > 0.35 && mean < 0.65, mean);

    const z1 = createRng(0);
    const z2 = createRng(0);
    check('seed=0 被规整为 1，仍保持确定性且不抛错', z1.next() === z2.next());

    // 与标准 mulberry32 参考实现逐个比对：算法被改动会直接破坏云端重放，必须锁定
    function refMulberry32(seed) {
      let s = seed >>> 0;
      return function () {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const impl = createRng(20240229);
    const ref = refMulberry32(20240229);
    let sameAsRef = true;
    for (let i = 0; i < 500; i++) if (impl.next() !== ref()) sameAsRef = false;
    check('与标准 mulberry32 参考实现逐值一致（防算法漂移）', sameAsRef);
  }

  console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
