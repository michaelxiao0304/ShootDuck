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
