'use strict';

/**
 * 极简 UI 组件：按钮 / 面板 / 文本。
 * 全部工作在 CSS 像素坐标系（ctx 已按 dpr 缩放），与触摸坐标一致。
 * 中文用系统字体绘制；按钮按下反馈 ≤150ms（只改位置与颜色，不改布局）。
 */
function createUI(tables) {
  var C = tables.ui.colors;
  var L = tables.ui.layout;
  var A = tables.ui.anim;
  var F = tables.ui.font;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function label(ctx, text, x, y, size, color, align, maxWidth) {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + Math.round(size) + 'px ' + F.family;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    if (maxWidth) ctx.fillText(text, x, y, maxWidth);
    else ctx.fillText(text, x, y);
  }

  function button(ctx, b, now) {
    var pressed = b.pressedUntil && now < b.pressedUntil;
    var off = pressed ? 2 : 0;
    roundRect(ctx, b.x, b.y + off, b.w, b.h, 8);
    ctx.fillStyle = b.disabled
      ? C.uiButtonDisabled
      : pressed
        ? C.uiButtonDown
        : b.primary
          ? C.uiButtonPrimary
          : C.uiButton;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = b.primary ? C.uiPanelBorder : C.uiButtonBorder;
    ctx.stroke();
    label(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2 + off, b.fontPx || F.cjkPx, C.uiButtonText, 'center');
  }

  function panel(ctx, x, y, w, h) {
    roundRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = C.uiPanel;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.uiPanelBorder;
    ctx.stroke();
  }

  function dim(ctx, w, h) {
    ctx.fillStyle = C.uiDim;
    ctx.fillRect(0, 0, w, h);
  }

  function hit(b, x, y) {
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  function press(b, now) {
    b.pressedUntil = now + A.buttonPressMs;
  }

  /** 按可用高度缩放字号（小屏/矮窗口下不挤压） */
  function fit(availH, base) {
    var k = availH / base;
    if (k > 1) k = 1;
    if (k < 0.7) k = 0.7;
    return k;
  }

  return {
    roundRect: roundRect,
    label: label,
    button: button,
    panel: panel,
    dim: dim,
    hit: hit,
    press: press,
    fit: fit,
    colors: C,
    layout: L,
    anim: A
  };
}

module.exports = { createUI: createUI };
