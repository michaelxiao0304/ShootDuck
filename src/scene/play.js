'use strict';

var font = require('../render/font.js');

/**
 * 对局场景：只负责「读逻辑状态 → 画」「消费事件 → 播音效/加特效」「把点击转成开火」。
 * 判定全部在 gameplay/session.js 里，这里不参与任何规则计算。
 */
function createPlayScene(app, params) {
  var tables = app.tables;
  var T = tables.text;
  var C = tables.ui.colors;
  var A = tables.ui.anim;
  var B = tables.ui.banner;
  var L = tables.ui.layout;
  var H = tables.ui.hud;
  var core = tables.global.core;
  var field = tables.global.field;
  var S = tables.global.session;

  var session = null;
  var paused = false;
  var overFrames = 0;
  var floats = [];
  var marks = [];
  var shake = 0;
  var flash = 0;
  var banner = null;
  var dog = null;
  var lastLandX = core.w / 2;
  var lastHitType = null;
  var buttons = [];
  var popupButtons = [];
  var popup = null;

  function newSeed() {
    return Math.floor(Math.random() * 2147483647) + 1;
  }

  function setBanner(text, sub, frames) {
    banner = { text: text, sub: sub || '', frames: frames };
  }

  function drain() {
    var evs = session.events;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.type) {
        case 'roundStart':
          setBanner(B.round + ' ' + e.round, B.passLine + ' ' + e.passLine, S.introFrames);
          app.audio.play('round');
          break;
        case 'groupStart':
          dog = session.mode.hasDog ? { state: 'walk', frames: 0, x: 0, duckType: null } : null;
          break;
        case 'flush':
          if (dog) dog.state = 'hidden';
          break;
        case 'shot':
          marks.push({ x: e.x, y: e.y, hit: e.hit, frames: A.shotMarkFrames });
          shake = A.shakeFrames;
          app.audio.play('shot');
          app.platform.vibrateShort();
          break;
        case 'hit':
          floats.push({ x: e.x, y: e.y, text: String(e.points), frames: A.floatScoreFrames });
          lastHitType = e.targetType;
          app.audio.play('hit');
          break;
        case 'flyAway':
          if (session.mode.skyFlashOnEscape) flash = A.skyFlashFrames;
          app.audio.play('escape');
          setBanner(B.flyAway, '', A.bannerMinFrames);
          break;
        case 'land':
          lastLandX = e.x;
          break;
        case 'groupEnd':
          if (session.mode.hasDog) {
            dog = {
              state: e.dog,
              frames: 0,
              x: e.hit ? lastLandX : core.w / 2,
              duckType: lastHitType
            };
          }
          if (e.dog) app.audio.play(e.dog === 'laugh' ? 'laugh' : 'dog');
          break;
        case 'roundEnd':
          if (e.perfect) {
            setBanner(B.perfect, '+' + e.bonus, S.roundResultFrames);
            app.audio.play('perfect');
          } else {
            setBanner(e.passed ? B.pass : B.fail, e.hits + '/' + S.targetsPerRound, S.roundResultFrames);
          }
          break;
        case 'good':
          if (banner) banner.sub = (banner.sub ? banner.sub + '  ' : '') + B.good;
          break;
        case 'gameOver':
          overFrames = 0;
          setBanner(e.cleared ? B.clear : B.gameOver, '', 99999);
          app.audio.play('over');
          break;
        default:
          break;
      }
    }
    evs.length = 0;
  }

  function layout() {
    var ui = app.vp.ui;
    var bw = L.smallButtonW;
    var bh = Math.max(tables.global.render.minUiTouchPx, L.smallButtonH);
    var rect = app.vp.coreRectCss();
    var extLeft = rect.x - ui.left;
    var x = ui.left + 6;
    var y = ui.top + 6;
    if (extLeft < bw + 12) {
      // 左侧延展区放不下：退而放在核心区左上角（会遮挡一小块天空）
      x = Math.max(ui.left + 6, rect.x + 6);
      y = Math.max(ui.top + 6, rect.y + 6);
    }
    buttons = [
      { id: 'pause', x: Math.round(x), y: Math.round(y), w: bw, h: bh, label: T.btn.pause, fontPx: 13 },
      {
        id: 'mute',
        x: Math.round(x),
        y: Math.round(y + bh + 6),
        w: bw,
        h: bh,
        label: app.audio.isMuted() ? T.btn.unmute : T.btn.mute,
        fontPx: 12
      }
    ];

    popupButtons = [];
    popup = null;
    if (paused) {
      var cx = (ui.left + ui.right) / 2;
      var cy = (ui.top + ui.bottom) / 2;
      var pw = Math.min(260, ui.right - ui.left - 24);
      var ph = 60 + bh * 2 + 10;
      var px = cx - pw / 2;
      var py = cy - ph / 2;
      popup = { x: px, y: py, w: pw, h: ph };
      var bw2 = Math.min(170, pw - 40);
      popupButtons = [
        { id: 'resume', x: Math.round(cx - bw2 / 2), y: Math.round(py + 44), w: Math.round(bw2), h: bh, label: T.btn.resume, primary: true, fontPx: 15 },
        { id: 'quit', x: Math.round(cx - bw2 / 2), y: Math.round(py + 44 + bh + 10), w: Math.round(bw2), h: bh, label: T.btn.quit, fontPx: 15 }
      ];
    }
  }

  function drawTargets(ctx) {
    for (var i = 0; i < session.targets.length; i++) {
      var t = session.targets[i];
      if (t.state === 'gone') continue;
      var isShot = t.state === 'shot';
      var flashNow = isShot && t.freeze > 0 && t.freeze % 2 === 0;
      if (t.kind === 'clay') {
        app.sprites.drawClay(ctx, t.x, t.y, t.scale, t.row.colors, flashNow);
        continue;
      }
      var frame = isShot ? 1 : Math.floor(t.frames / A.flapFrames) % 3;
      var dirId = isShot ? 'S' : t.dir.id;
      app.sprites.blit(ctx, app.sprites.duck(t.typeId, dirId, frame, flashNow), t.x, t.y);
    }
  }

  function drawDog(ctx) {
    if (!dog || dog.state === 'hidden') return;
    var pose;
    var yOff = 0;
    var x = dog.x;

    if (dog.state === 'walk') {
      if (session.phase !== 'groupIntro') return;
      var total = S.groupIntroFrames;
      x = -20 + (session.phaseFrame / total) * 120;
      pose = Math.floor(session.phaseFrame / A.dogWalkCycleFrames) % 2 ? 'walk2' : 'walk1';
    } else {
      var rise = Math.min(1, dog.frames / A.dogRiseFrames);
      yOff = (1 - rise) * 18;
      var cyc = Math.floor(dog.frames / A.dogPoseCycleFrames) % 2;
      if (dog.state === 'hold') pose = cyc ? 'hold2' : 'hold1';
      else pose = cyc ? 'laugh2' : 'laugh1';
    }

    app.sprites.blit(ctx, app.sprites.dog(pose, dog.state === 'hold' ? dog.duckType : null), x, field.grassTopY + 6 + yOff);
  }

  function drawEffects(ctx) {
    var i;
    for (i = 0; i < marks.length; i++) {
      var m = marks[i];
      ctx.fillStyle = m.hit ? C.hitMark : C.missMark;
      ctx.fillRect(Math.round(m.x) - 3, Math.round(m.y), 7, 1);
      ctx.fillRect(Math.round(m.x), Math.round(m.y) - 3, 1, 7);
    }
    for (i = 0; i < floats.length; i++) {
      var f = floats[i];
      var rise = (A.floatScoreFrames - f.frames) * A.floatScoreRise;
      font.drawCentered(ctx, f.text, f.x, f.y - 10 - rise, C.floatScore, 1);
    }
  }

  function drawBanner(ctx) {
    var y = 54;
    if (banner.text) font.drawCentered(ctx, banner.text, core.w / 2, y, C.uiHighlight, 2);
    if (banner.sub) font.drawCentered(ctx, banner.sub, core.w / 2, y + 20, C.uiText, 1);
  }

  return {
    enter: function () {
      session = app.newSession(params.mode, params.seed || newSeed());
      floats = [];
      marks = [];
      shake = 0;
      flash = 0;
      banner = null;
      dog = null;
      paused = false;
      overFrames = 0;
      lastHitType = null;
      lastLandX = core.w / 2;
      layout();
      drain();
      app.debugSession = session; // 调试/自测入口（不影响玩法）
    },

    onResize: layout,

    update: function () {
      if (paused) return;
      session.step();
      drain();

      if (shake > 0) shake--;
      if (flash > 0) flash--;
      if (banner && banner.frames < 90000 && --banner.frames <= 0) banner = null;

      var i;
      for (i = floats.length - 1; i >= 0; i--) {
        if (--floats[i].frames <= 0) floats.splice(i, 1);
      }
      for (i = marks.length - 1; i >= 0; i--) {
        if (--marks[i].frames <= 0) marks.splice(i, 1);
      }
      if (dog) dog.frames++;

      if (session.gameOver) {
        overFrames++;
        if (overFrames >= A.resultDelayFrames) {
          app.scenes.replace(app.go.result({ summary: session.summary() }));
        }
      }
    },

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);

      if (shake > 0) ctx.translate(((shake % 2) * 2 - 1) * A.shakeAmp, 0);
      if (flash > 0) {
        ctx.fillStyle = C.skyFlash;
        ctx.fillRect(-8, 0, core.w + 16, field.horizonY);
      }

      drawTargets(ctx);
      drawDog(ctx);
      app.drawFrontLayer(ctx);
      drawEffects(ctx);

      app.hud.draw(ctx, {
        round: session.round,
        shotsLeft: session.shotsLeft,
        shotsPerGroup: session.mode.shotsPerGroup,
        hits: session.hits,
        passLine: session.rules.passLine(session.round),
        targetsPerRound: S.targetsPerRound,
        score: session.score
      });

      if (banner) drawBanner(ctx);

      // ---- UI（CSS 像素）----
      app.applyUi(ctx);
      var now = app.platform.now();
      if (paused) {
        app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
        app.ui.panel(ctx, popup.x, popup.y, popup.w, popup.h);
        app.ui.label(ctx, T.pauseTitle, popup.x + popup.w / 2, popup.y + 24, 18, C.uiHighlight);
        popupButtons.forEach(function (b) {
          app.ui.button(ctx, b, now);
        });
      } else {
        buttons.forEach(function (b) {
          app.ui.button(ctx, b, now);
        });
      }
    },

    onTap: function (pt) {
      var now = app.platform.now();
      var i;

      if (paused) {
        for (i = 0; i < popupButtons.length; i++) {
          var pb = popupButtons[i];
          if (!app.ui.hit(pb, pt.x, pt.y)) continue;
          app.ui.press(pb, now);
          app.audio.play('ui');
          if (pb.id === 'resume') {
            paused = false;
            layout();
          } else {
            app.scenes.replace(app.go.title());
          }
          return;
        }
        return;
      }

      for (i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!app.ui.hit(b, pt.x, pt.y)) continue;
        app.ui.press(b, now);
        app.audio.play('ui');
        if (b.id === 'pause') {
          paused = true;
          layout();
        } else {
          app.audio.setMuted(!app.audio.isMuted());
          layout();
        }
        return;
      }

      if (session.gameOver) return;

      // 点击 → 核心区逻辑坐标；延展区与 HUD 面板上的点击不消耗子弹
      var c = app.vp.toCore(pt.x, pt.y);
      if (!app.vp.inCore(c.x, c.y) || c.y >= H.panelY) return;
      session.input(Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10);
    }
  };
}

module.exports = { createPlayScene: createPlayScene };
