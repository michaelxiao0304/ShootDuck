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
