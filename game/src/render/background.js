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
