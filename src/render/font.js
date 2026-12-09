'use strict';

/**
 * 原创 5×7 点阵字体（英文大写、数字、常用符号）。
 * 每个字形 7 行、每行 5 bit，高位在左，用 14 个十六进制字符表示。
 * 仅用于 HUD 与横幅等 ASCII 文本；中文用系统字体绘制（见 ui/widgets.js）。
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

function draw(ctx, text, x, y, color, scale) {
  scale = scale || 1;
  var s = String(text).toUpperCase();
  ctx.fillStyle = color;
  for (var i = 0; i < s.length; i++) {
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

module.exports = { draw: draw, drawCentered: drawCentered, measure: measure, CHAR_W: CHAR_W, CHAR_H: CHAR_H };
