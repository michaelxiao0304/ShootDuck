'use strict';

/**
 * 场景管理：栈式结构（push / pop / replace），同一时刻只有栈顶场景接收输入与更新。
 * 切换时带一次短促淡入（只改透明度）。
 */
function createSceneManager(app) {
  var stack = [];
  var fadeMs = app.tables.ui.anim.sceneFadeMs;
  var fadeStart = 0;

  function top() {
    return stack[stack.length - 1] || null;
  }

  function apply(scene, params) {
    stack.push(scene);
    if (scene.enter) scene.enter(params);
    fadeStart = app.platform.now();
  }

  function removeTop() {
    var s = top();
    if (!s) return;
    if (s.exit) s.exit();
    stack.pop();
  }

  return {
    top: top,

    replace: function (scene, params) {
      removeTop();
      apply(scene, params);
    },

    push: function (scene, params) {
      apply(scene, params);
    },

    pop: function () {
      if (stack.length > 1) removeTop();
    },

    update: function () {
      var s = top();
      if (s && s.update) s.update();
    },

    draw: function (ctx) {
      var s = top();
      if (!s) return;
      s.draw(ctx);
      if (fadeMs > 0) {
        var k = 1 - (app.platform.now() - fadeStart) / fadeMs;
        if (k > 0) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = 'rgba(0,0,0,' + (k > 1 ? 1 : k).toFixed(3) + ')';
          ctx.fillRect(0, 0, app.vp.W, app.vp.H);
        }
      }
    },

    tap: function (pt) {
      var s = top();
      if (s && s.onTap) s.onTap(pt);
    },
    move: function (pt) {
      var s = top();
      if (s && s.onMove) s.onMove(pt);
    },
    end: function (pt) {
      var s = top();
      if (s && s.onEnd) s.onEnd(pt);
    },

    /** 视口变化后通知栈顶场景重排按钮 */
    notifyResize: function () {
      for (var i = 0; i < stack.length; i++) {
        if (stack[i].onResize) stack[i].onResize();
      }
    }
  };
}

module.exports = { createSceneManager: createSceneManager };
