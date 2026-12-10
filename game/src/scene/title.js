'use strict';

/** 标题页：三个模式入口 + 排行榜 + 音效开关 + 各模式最高分。 */
function createTitleScene(app) {
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var buttons = [];
  var k = 1;

  function layout() {
    var ui = app.vp.ui;
    var w = ui.right - ui.left;
    var h = ui.bottom - ui.top;
    var cx = (ui.left + ui.right) / 2;
    var cy = (ui.top + ui.bottom) / 2;
    k = app.ui.fit(h, 390);

    var minTouch = app.tables.global.render.minUiTouchPx;
    var bw = Math.min(L.buttonW * k + 20, (w - L.buttonGap * 4) / 3);
    var bh = Math.max(minTouch, Math.round(L.buttonH * k));
    var by = Math.round(cy - bh / 2 + 8 * k);

    var modes = app.tables.mode.rows;
    var total = bw * modes.length + L.buttonGap * (modes.length - 1);
    buttons = [];
    modes.forEach(function (m, i) {
      buttons.push({
        id: 'mode',
        mode: m.id,
        x: Math.round(cx - total / 2 + i * (bw + L.buttonGap)),
        y: by,
        w: Math.round(bw),
        h: bh,
        label: T.modeName[m.id],
        primary: true,
        fontPx: 15 * k
      });
    });

    var bw2 = Math.min(130 * k + 20, (w - L.buttonGap * 3) / 2);
    var by2 = Math.round(ui.bottom - bh - 20 * k);
    buttons.push({
      id: 'rank',
      x: Math.round(cx - bw2 - L.buttonGap / 2),
      y: by2,
      w: Math.round(bw2),
      h: bh,
      label: T.btn.rank,
      fontPx: 15 * k
    });
    buttons.push({
      id: 'mute',
      x: Math.round(cx + L.buttonGap / 2),
      y: by2,
      w: Math.round(bw2),
      h: bh,
      label: app.audio.isMuted() ? T.btn.unmute : T.btn.mute,
      fontPx: 15 * k
    });
  }

  return {
    enter: function () {
      layout();
      app.audio.startBgm();
    },
    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      var ui = app.vp.ui;
      var cx = (ui.left + ui.right) / 2;
      app.ui.label(ctx, T.title, cx, ui.top + 34 * k, 36 * k, C.uiHighlight);
      app.ui.label(ctx, T.subtitle, cx, ui.top + 64 * k, 13 * k, C.uiText);

      buttons.forEach(function (b) {
        if (b.id !== 'mode') return;
        app.ui.label(ctx, T.modeTip[b.mode], b.x + b.w / 2, b.y + b.h + 12 * k, 11 * k, C.uiSubText);
        app.ui.label(
          ctx,
          T.bestLabel + ' ' + app.save.best(b.mode),
          b.x + b.w / 2,
          b.y + b.h + 27 * k,
          12 * k,
          C.uiHighlight
        );
      });

      var now = app.platform.now();
      buttons.forEach(function (b) {
        app.ui.button(ctx, b, now);
      });

      app.ui.label(ctx, T.ageTip, cx, ui.bottom - 8 * k, 10 * k, C.uiSubText);
    },

    onTap: function (pt) {
      var now = app.platform.now();
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'mode') {
          app.scenes.replace(app.go.play({ mode: b.mode }));
        } else if (b.id === 'rank') {
          app.scenes.push(app.go.rank());
        } else if (b.id === 'mute') {
          app.audio.setMuted(!app.audio.isMuted());
          layout();
        }
        return;
      }
    }
  };
}

module.exports = { createTitleScene: createTitleScene };
