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
