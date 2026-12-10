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
