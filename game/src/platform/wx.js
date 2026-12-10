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
