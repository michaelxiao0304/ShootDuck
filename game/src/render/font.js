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
