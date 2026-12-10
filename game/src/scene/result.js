'use strict';

/** 结算页：分数 / 轮次 / 命中 / 新纪录 + 再来一局 / 排行榜 / 返回。 */
function createResultScene(app, params) {
  var sum = params.summary;
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var minTouch = app.tables.global.render.minUiTouchPx;

  var isRecord = false;
  var submitState = 'idle'; // idle | ok | rejected | failed
  var buttons = [];
  var panel = null;
  var k = 1;

  function layout() {
    var ui = app.vp.ui;
    var availW = ui.right - ui.left;
    var availH = ui.bottom - ui.top;
    k = app.ui.fit(availH, 390);

    var pw = Math.min(L.panelW * 0.85, availW - 16);
    var bh = Math.max(minTouch, Math.round(L.buttonH * k));
    var ph = Math.min(availH - 16, 96 * k + bh * 2 + 12);
    var px = (ui.left + ui.right) / 2 - pw / 2;
    var py = (ui.top + ui.bottom) / 2 - ph / 2;
    panel = { x: px, y: py, w: pw, h: ph };

    var bw = Math.min(150, (pw - 24 - L.buttonGap) / 2);
    var by2 = py + ph - bh - 12;
    var cx = px + pw / 2;
    buttons = [
      { id: 'retry', x: Math.round(cx - bw - L.buttonGap / 2), y: Math.round(by2), w: Math.round(bw), h: bh, label: T.btn.retry, primary: true, fontPx: 15 * k },
      { id: 'rank', x: Math.round(cx + L.buttonGap / 2), y: Math.round(by2), w: Math.round(bw), h: bh, label: T.btn.rank, fontPx: 15 * k },
      { id: 'back', x: Math.round(cx - bw / 2), y: Math.round(by2 - bh - 8), w: Math.round(bw), h: bh, label: T.btn.back, fontPx: 15 * k }
    ];
  }

  function submitText() {
    if (submitState === 'ok') return T.rank.submitOk;
    if (submitState === 'rejected') return T.rank.submitRejected;
    if (submitState === 'failed') return T.rank.submitFail;
    return '';
  }

  return {
    enter: function () {
      isRecord = app.save.submitBest(sum.mode, sum.score);
      layout();
      app.audio.play('ui');
      // 上报全服榜（云函数内做重放校验）；失败不影响结算展示
      app.rank
        .submit(sum)
        .then(function (res) {
          submitState = res && res.ok ? 'ok' : 'rejected';
        })
        .catch(function () {
          submitState = 'failed';
        });
    },

    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
      app.ui.panel(ctx, panel.x, panel.y, panel.w, panel.h);

      var cx = panel.x + panel.w / 2;
      var y = panel.y + 22 * k;
      app.ui.label(ctx, T.resultTitle, cx, y, 18 * k, C.uiText);
      y += 26 * k;
      app.ui.label(ctx, T.modeName[sum.mode], cx, y, 13 * k, C.uiSubText);
      y += 28 * k;
      app.ui.label(ctx, String(sum.score), cx, y, 34 * k, C.uiHighlight);
      y += 26 * k;
      app.ui.label(
        ctx,
        T.roundLabel + ' ' + sum.round + '   ' + T.hitLabel + ' ' + sum.totalHits,
        cx,
        y,
        13 * k,
        C.uiText
      );
      if (isRecord) {
        y += 18 * k;
        app.ui.label(ctx, T.newRecord, cx, y, 14 * k, C.uiHighlight);
      }
      var st = submitText();
      if (st) app.ui.label(ctx, st, cx, panel.y + panel.h - 8, 10 * k, C.uiSubText);

      var now = app.platform.now();
      buttons.forEach(function (b) {
        app.ui.button(ctx, b, now);
      });
    },

    onTap: function (pt) {
      var now = app.platform.now();
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'retry') app.scenes.replace(app.go.play({ mode: sum.mode }));
        else if (b.id === 'rank') app.scenes.push(app.go.rank());
        else app.scenes.replace(app.go.title());
        return;
      }
    }
  };
}

module.exports = { createResultScene: createResultScene };
