'use strict';

/** 极简事件总线：框架层内部解耦用（场景、音频、埋点）。 */
function createBus() {
  var map = {};

  return {
    on: function (name, fn) {
      (map[name] = map[name] || []).push(fn);
    },
    off: function (name, fn) {
      var list = map[name];
      if (!list) return;
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] === fn) list.splice(i, 1);
      }
    },
    emit: function (name, payload) {
      var list = map[name];
      if (!list) return;
      for (var i = 0; i < list.length; i++) list[i](payload);
    }
  };
}

module.exports = { createBus: createBus };
