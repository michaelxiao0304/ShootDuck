'use strict';

/**
 * 排行榜页：好友榜 / 全服榜 双 Tab。
 * - 好友榜（微信）：由开放数据域绘制到 sharedCanvas，主域只做 drawImage 与转发滚动；
 * - 好友榜（网页预览）：mock 数据，主域直接绘制；
 * - 全服榜：云函数返回 JSON，主域绘制。
 * 三态齐全：加载 / 空 / 失败（可重试），另有"未授权好友互动"引导。
 */
function createRankScene(app) {
  var T = app.tables.text;
  var L = app.tables.ui.layout;
  var C = app.tables.ui.colors;
  var R = app.tables.rank;
  var minTouch = app.tables.global.render.minUiTouchPx;

  var tab = 'friend';
  var state = 'loading'; // loading | ready | native | empty | error | needAuth
  var rows = [];
  var scroll = 0;
  var maxScroll = 0;
  var myRank = null;
  var myScore = 0;
  var friendSrc = null;
  var panel = null;
  var listRect = null;
  var tabs = [];
  var closeBtn = null;
  var actionBtn = null;
  var dragY = null;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function attachNative() {
    if (friendSrc && friendSrc.native && state === 'native') {
      friendSrc.attach(listRect, app.vp.dpr, myScore);
    }
  }

  function layout() {
    var ui = app.vp.ui;
    var w = Math.min(L.panelW, ui.right - ui.left - 16);
    var h = Math.min(L.panelH, ui.bottom - ui.top - 16);
    var x = (ui.left + ui.right) / 2 - w / 2;
    var y = (ui.top + ui.bottom) / 2 - h / 2;
    panel = { x: x, y: y, w: w, h: h };

    var th = Math.max(32, L.tabH);
    var tw = Math.min(112, (w - L.listPad * 2 - 6 - 70) / 2);
    tabs = [
      { id: 'friend', x: x + L.listPad, y: y + L.listPad, w: tw, h: th, label: T.btn.friendTab, fontPx: 14 },
      { id: 'global', x: x + L.listPad + tw + 6, y: y + L.listPad, w: tw, h: th, label: T.btn.globalTab, fontPx: 14 }
    ];
    closeBtn = { id: 'close', x: x + w - 66 - L.listPad, y: y + L.listPad, w: 66, h: th, label: T.btn.close, fontPx: 13 };

    var footerH = 22;
    listRect = {
      x: x + L.listPad,
      y: y + L.listPad + th + 6,
      w: w - L.listPad * 2,
      h: h - L.listPad * 2 - th - 6 - footerH
    };
    actionBtn = {
      id: 'action',
      x: x + w / 2 - 85,
      y: listRect.y + listRect.h / 2 + 4,
      w: 170,
      h: Math.max(minTouch, 40),
      label: T.btn.authorize,
      primary: true,
      fontPx: 14
    };

    maxScroll = Math.max(0, rows.length * L.rowH - listRect.h);
    scroll = clamp(scroll, 0, maxScroll);
    attachNative();
  }

  function showFriend() {
    tab = 'friend';
    state = 'loading';
    rows = [];
    scroll = 0;
    friendSrc = app.rank.friendSource();

    if (friendSrc.native) {
      // 好友互动授权放在"点开排行榜"时申请，不在启动时打扰
      app.platform.authorize(R.scope).then(function (ok) {
        if (tab !== 'friend') return;
        if (!ok) {
          state = 'needAuth';
          return;
        }
        state = 'native';
        attachNative();
      });
      return;
    }

    friendSrc
      .load()
      .then(function (list) {
        if (tab !== 'friend') return;
        rows = list || [];
        state = rows.length ? 'ready' : 'empty';
        layout();
      })
      .catch(function () {
        if (tab === 'friend') state = 'error';
      });
  }

  function showGlobal() {
    tab = 'global';
    state = 'loading';
    rows = [];
    scroll = 0;
    if (friendSrc && friendSrc.native) friendSrc.detach();

    app.rank
      .fetchGlobal(0, R.pageSize)
      .then(function (res) {
        if (tab !== 'global') return;
        rows = (res && res.list) || [];
        myRank = res && res.myRank ? res.myRank : null;
        myScore = (res && res.myScore) || 0;
        state = rows.length ? 'ready' : 'empty';
        layout();
      })
      .catch(function () {
        if (tab === 'global') state = 'error';
      });
  }

  function centerText(ctx, text, color) {
    app.ui.label(ctx, text, listRect.x + listRect.w / 2, listRect.y + listRect.h / 2 - 12, 14, color);
  }

  function drawRow(ctx, r, index, x, y, w, h) {
    app.ui.roundRect(ctx, x, y + 1, w, h - 2, 6);
    ctx.fillStyle = r.isSelf ? C.uiRowSelf : C.uiRow;
    ctx.fill();

    app.ui.label(ctx, String(index + 1), x + 18, y + h / 2, 13, C.uiHighlight, 'center');

    var av = R.avatarSize;
    var ax = x + 46;
    ctx.fillStyle = C.uiButton;
    ctx.beginPath();
    ctx.arc(ax, y + h / 2, av / 2, 0, Math.PI * 2);
    ctx.fill();
    app.ui.label(ctx, String(r.nickName || '?').charAt(0), ax, y + h / 2, 13, C.uiText, 'center');

    var nameX = ax + av / 2 + 8;
    var scoreW = 76;
    app.ui.label(ctx, String(r.nickName || ''), nameX, y + h / 2, 13, C.uiText, 'left', w - (nameX - x) - scoreW);
    app.ui.label(ctx, String(r.score), x + w - 10, y + h / 2, 14, C.uiHighlight, 'right');
  }

  function leave() {
    if (friendSrc && friendSrc.native) friendSrc.detach();
  }

  return {
    enter: function () {
      layout();
      app.audio.play('ui');
      showFriend();
    },
    exit: leave,
    onResize: layout,

    draw: function (ctx) {
      app.drawBackdrop(ctx);
      app.applyCore(ctx);
      app.drawFrontLayer(ctx);
      app.applyUi(ctx);

      app.ui.dim(ctx, app.vp.cssW, app.vp.cssH);
      app.ui.panel(ctx, panel.x, panel.y, panel.w, panel.h);

      var now = app.platform.now();
      tabs.forEach(function (t) {
        t.primary = t.id === tab;
        app.ui.button(ctx, t, now);
      });
      app.ui.button(ctx, closeBtn, now);

      ctx.save();
      ctx.beginPath();
      ctx.rect(listRect.x, listRect.y, listRect.w, listRect.h);
      ctx.clip();

      if (state === 'native') {
        friendSrc.draw(ctx, listRect, app.vp.dpr);
      } else if (state === 'ready') {
        for (var i = 0; i < rows.length; i++) {
          var y = listRect.y + i * L.rowH - scroll;
          if (y + L.rowH < listRect.y || y > listRect.y + listRect.h) continue;
          drawRow(ctx, rows[i], i, listRect.x, y, listRect.w, L.rowH);
        }
      } else if (state === 'loading') {
        centerText(ctx, T.rank.loading, C.uiSubText);
      } else if (state === 'empty') {
        centerText(ctx, tab === 'friend' ? T.rank.emptyFriend : T.rank.emptyGlobal, C.uiSubText);
      } else if (state === 'error') {
        centerText(ctx, T.rank.error, C.missMark);
      } else if (state === 'needAuth') {
        centerText(ctx, T.rank.needAuth, C.uiSubText);
      }
      ctx.restore();

      if (state === 'needAuth' || state === 'error') {
        actionBtn.label = state === 'needAuth' ? T.btn.authorize : T.btn.retryLoad;
        app.ui.button(ctx, actionBtn, now);
      }

      var footer =
        tab === 'friend'
          ? T.rank.friendDelay
          : myRank
            ? T.rank.myRank + ' ' + myRank + '   ' + myScore
            : T.rank.notRanked;
      app.ui.label(ctx, footer, panel.x + panel.w / 2, panel.y + panel.h - 12, 11, C.uiSubText);
    },

    onTap: function (pt) {
      var now = app.platform.now();
      var i;

      if (app.ui.hit(closeBtn, pt.x, pt.y)) {
        app.ui.press(closeBtn, now);
        app.audio.play('ui');
        leave();
        app.scenes.pop();
        return;
      }

      for (i = 0; i < tabs.length; i++) {
        var t = tabs[i];
        if (!app.ui.hit(t, pt.x, pt.y)) continue;
        app.ui.press(t, now);
        app.audio.play('ui');
        if (t.id !== tab) {
          if (t.id === 'friend') showFriend();
          else showGlobal();
        }
        return;
      }

      if ((state === 'needAuth' || state === 'error') && app.ui.hit(actionBtn, pt.x, pt.y)) {
        app.ui.press(actionBtn, now);
        app.audio.play('ui');
        if (tab === 'friend') showFriend();
        else showGlobal();
        return;
      }

      dragY = pt.y;
    },

    onMove: function (pt) {
      if (dragY === null) return;
      var dy = pt.y - dragY;
      dragY = pt.y;
      if (state === 'native') {
        friendSrc.scroll(dy);
        return;
      }
      if (state !== 'ready') return;
      scroll = clamp(scroll - dy, 0, maxScroll);
    },

    onEnd: function () {
      dragY = null;
    }
  };
}

module.exports = { createRankScene: createRankScene };
